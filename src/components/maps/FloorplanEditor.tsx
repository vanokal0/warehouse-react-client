import { MouseEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HttpError } from "../../api/http";
import {
  fetchBeacons,
  fetchFloorplan,
  fetchRoomStoragePlaces,
  saveFloorplan,
} from "../../api/warehouseMap";
import { FloorTile, GridCellData, RoomData, StoragePlaceData } from "../../typing";
import {
  addRoutingBeacon,
  addShelf,
  beaconPosition,
  beaconsToPayload,
  cellKey,
  checkShelfRect,
  createBlankDraft,
  draftFromFloorplan,
  draftToFloorplan,
  FloorplanDraft,
  inBounds,
  isFreeCell,
  IssueTarget,
  lineCells,
  NO_ROOM,
  outlineCells,
  paintRoomCells,
  paintTiles,
  rectCells,
  rectFromCorners,
  removeBeacon as dropBeacon,
  removeShelf as dropShelf,
  roomKeyAt,
  roomNumberOfKey,
  setEntrance,
  shelfAt,
  shelfOccupancy,
  slotIndex,
  tileAt,
  TILE_LABELS,
  updateBeacon,
  updateShelfGeometry,
  validateBeacons,
  validateFloorplan,
} from "../../utils/floorplanDraft";
import TextButton from "../buttons/TextButton";
import FloorplanBeaconsPanel from "./FloorplanBeaconsPanel";
import FloorplanCanvas, { CanvasPoint, CanvasPreview, PointerPhase } from "./FloorplanCanvas";
import {
  EditorApi,
  EditorMessage,
  errorText,
  FloorplanSelection,
  onBeacons,
  onDraft,
  ROOM_COLORS,
  Snapshot,
} from "./floorplanEditorTypes";
import FloorplanInspector from "./FloorplanInspector";
import FloorplanIssuesPanel from "./FloorplanIssuesPanel";
import FloorplanRoomsPanel from "./FloorplanRoomsPanel";
import FloorplanShelvesPanel from "./FloorplanShelvesPanel";
import FloorplanStructurePanel from "./FloorplanStructurePanel";
import { useSnapshotHistory } from "./useSnapshotHistory";
import styles from "./FloorplanEditor.module.css";

type Mode = "structure" | "rooms" | "shelves" | "beacons";
type Tool =
  | "select"
  | "brush"
  | "rect"
  | "outline"
  | "entrance"
  | "room-brush"
  | "room-rect"
  | "room-erase"
  | "shelf"
  | "routing";

const MODES: { mode: Mode; label: string }[] = [
  { mode: "structure", label: "Будівля" },
  { mode: "rooms", label: "Кімнати" },
  { mode: "shelves", label: "Стелажі та місця" },
  { mode: "beacons", label: "Маяки" },
];

const TOOLS: Record<Mode, { tool: Tool; label: string; hint: string }[]> = {
  structure: [
    { tool: "select", label: "Вибір", hint: "Клацніть клітинку, щоб переглянути її властивості." },
    { tool: "brush", label: "Пензель", hint: "Затисніть кнопку миші та малюйте обраним типом клітинки." },
    { tool: "rect", label: "Прямокутник", hint: "Протягніть прямокутник, щоб заповнити його обраним типом." },
    { tool: "outline", label: "Рамка", hint: "Протягніть прямокутник, щоб обвести його обраним типом (напр. стінами)." },
    { tool: "entrance", label: "Вхід", hint: "Клацніть прохідну клітинку поза стелажами, щоб зробити її входом." },
  ],
  rooms: [
    { tool: "select", label: "Вибір", hint: "Клацніть кімнату на плані, щоб її обрати." },
    { tool: "room-brush", label: "Пензель кімнати", hint: "Малюйте по підлозі (F), щоб розмітити активну кімнату." },
    { tool: "room-rect", label: "Прямокутник кімнати", hint: "Протягніть прямокутник — підлога в ньому стане активною кімнатою." },
    { tool: "room-erase", label: "Гумка розмітки", hint: "Малюйте, щоб зняти розмітку кімнати з клітинок." },
  ],
  shelves: [
    { tool: "select", label: "Вибір / переміщення", hint: "Клацніть комірку стелажа, щоб обрати її; перетягніть стелаж, щоб перемістити." },
    { tool: "shelf", label: "Намалювати стелаж", hint: "Протягніть прямокутник по підлозі однієї кімнати." },
  ],
  beacons: [
    { tool: "select", label: "Вибір / переміщення", hint: "Клацніть маяк, щоб обрати його; ROUTING-маяки можна перетягувати." },
    { tool: "routing", label: "Додати ROUTING", hint: "Клацніть прохідну клітинку поза стелажами, щоб поставити маяк." },
  ],
};

const PALETTE: { tile: FloorTile; label: string; color: string }[] = [
  { tile: "F", label: "Підлога", color: "#fbf8f2" },
  { tile: "C", label: "Коридор", color: "#e2e8f1" },
  { tile: "W", label: "Зовн. стіна", color: "#343c6a" },
  { tile: "I", label: "Внутр. стіна", color: "#7d879c" },
  { tile: "D", label: "Двері", color: "#e9c27d" },
  { tile: ".", label: "Гумка", color: "#eef2f7" },
];

const PAINT_TOOLS = new Set<Tool>(["brush", "rect", "outline"]);
const DEFAULT_SIZE = { width: 20, height: 20 };
const ZOOM_STEPS = [8, 12, 16, 20, 24, 32, 40, 48];
const DEFAULT_ZOOM = 3;
const BASE_CELL = 20;
const BEACON_HIT_RADIUS = 0.45;
const MAX_ISSUE_CELLS = 2000;

type Interaction =
  | { kind: "paint"; last: GridCellData; apply: (d: FloorplanDraft, cells: GridCellData[]) => FloorplanDraft }
  | { kind: "rect"; tool: Tool; roomKey: string | null; start: GridCellData; current: GridCellData }
  | { kind: "move-shelf"; code: string; start: GridCellData; dx: number; dy: number; width: number; height: number; last: GridCellData }
  | { kind: "move-beacon"; code: string; start: GridCellData };

type RectDrag = { tool: Tool; start: GridCellData; current: GridCellData };

type Loaded = {
  /** The warehouse has no map yet: the editor starts a blank floorplan that the first save creates. */
  isNew: boolean;
  version: number | null;
  snapshot: Snapshot;
  places: Map<string, StoragePlaceData>;
};

async function loadEditor(warehouseNumber: string, rooms: RoomData[]): Promise<Loaded> {
  const [floorplan, placeLists] = await Promise.all([
    fetchFloorplan(warehouseNumber),
    Promise.all(rooms.map((room) => fetchRoomStoragePlaces(room.number))),
  ]);
  const places = new Map(placeLists.flat().map((place) => [place.code, place]));

  if (!floorplan) {
    return {
      isNew: true,
      version: null,
      places,
      snapshot: { draft: createBlankDraft(DEFAULT_SIZE.width, DEFAULT_SIZE.height), beacons: [] },
    };
  }

  const config = await fetchBeacons(warehouseNumber);
  if (!config) {
    // Never fall back to an empty set: saving it would delete the stored beacons.
    throw new Error("Не вдалося отримати конфігурацію маяків для наявного плану. Спробуйте ще раз.");
  }
  return {
    isNew: false,
    version: config.version,
    places,
    snapshot: { draft: draftFromFloorplan(floorplan), beacons: config.beacons },
  };
}

const isTyping = (target: EventTarget | null) => {
  const el = target as HTMLElement | null;
  return !!el && (["INPUT", "SELECT", "TEXTAREA"].includes(el.tagName) || el.isContentEditable);
};

type Props = {
  warehouseNumber: string;
  /** WMS rooms of the warehouse. */
  rooms: RoomData[];
  /** Notified whenever the editor gets or loses unsaved changes. */
  onDirtyChange?: (dirty: boolean) => void;
};

/** SpotPointer grid floorplan editor (MAP-1): building, rooms, shelves with storage places and beacons. */
export default function FloorplanEditor({ warehouseNumber, rooms, onDirtyChange }: Props) {
  const { present, canUndo, canRedo, reset, edit, editLive, endStroke, undo, redo } = useSnapshotHistory();

  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [isNew, setIsNew] = useState(false);
  const [version, setVersion] = useState<number | null>(null);
  const [places, setPlaces] = useState<Map<string, StoragePlaceData>>(() => new Map());
  const [savedSnapshot, setSavedSnapshot] = useState<Snapshot | null>(null);
  const [savedBeaconCodes, setSavedBeaconCodes] = useState<Set<string>>(() => new Set());
  const [saving, setSaving] = useState(false);

  const [mode, setMode] = useState<Mode>("structure");
  const [tool, setTool] = useState<Tool>("select");
  const [tile, setTile] = useState<FloorTile>("F");
  const [activeRoomKey, setActiveRoomKey] = useState<string | null>(null);
  const [selection, setSelection] = useState<FloorplanSelection>(null);
  const [message, setMessage] = useState<EditorMessage | null>(null);
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [showGrid, setShowGrid] = useState(true);
  const [hover, setHover] = useState<GridCellData | null>(null);
  const [rectDrag, setRectDrag] = useState<RectDrag | null>(null);
  const [dragging, setDragging] = useState(false);

  const interactionRef = useRef<Interaction | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // ---- loading ----

  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    loadEditor(warehouseNumber, rooms).then(
      (loaded) => {
        if (cancelled) return;
        setIsNew(loaded.isNew);
        setVersion(loaded.version);
        setPlaces(loaded.places);
        setSavedSnapshot(loaded.snapshot);
        setSavedBeaconCodes(new Set(loaded.snapshot.beacons.map((b) => b.code)));
        reset(loaded.snapshot);
        setSelection(null);
        setStatus("ready");
      },
      (error) => {
        if (cancelled) return;
        setLoadError(errorText(error));
        setStatus("error");
      }
    );
    return () => {
      cancelled = true;
    };
  }, [warehouseNumber, rooms, reset, reloadKey]);

  // ---- derived state ----

  const draft = present?.draft ?? null;
  const beacons = useMemo(() => present?.beacons ?? [], [present]);
  const cellSize = ZOOM_STEPS[zoom];

  const ctx = useMemo(() => ({ roomNumbers: new Set(rooms.map((r) => r.number)), places }), [rooms, places]);
  const slots = useMemo(() => (draft ? slotIndex(draft) : new Map()), [draft]);
  const occupied = useMemo(() => (draft ? shelfOccupancy(draft) : new Map<string, string>()), [draft]);
  const issues = useMemo(() => (draft ? validateFloorplan(draft, ctx) : []), [draft, ctx]);
  const beaconProblems = useMemo(() => {
    const problems = new Map<string, string[]>();
    if (!draft) return problems;
    validateBeacons(beacons, draft, ctx).forEach((list, i) => {
      if (list.length) problems.set(beacons[i].code, [...(problems.get(beacons[i].code) ?? []), ...list]);
    });
    return problems;
  }, [beacons, draft, ctx]);
  const problemBeacons = useMemo(() => new Set(beaconProblems.keys()), [beaconProblems]);

  const issueCells = useMemo(() => {
    const cells = new Map<string, GridCellData>();
    const add = (x: number, y: number) => cells.set(cellKey(x, y), { x, y });
    for (const { target } of issues) {
      if (!target) continue;
      if (target.kind === "cell") add(target.x, target.y);
      else if (target.kind === "shelf" && target.x !== undefined && target.y !== undefined) add(target.x, target.y);
      else if (target.kind === "entrance" && draft?.entrance) add(draft.entrance.x, draft.entrance.y);
      if (cells.size >= MAX_ISSUE_CELLS) break;
    }
    return [...cells.values()];
  }, [issues, draft]);

  const roomColors = useMemo(
    () => new Map((draft?.rooms ?? []).map((r, i) => [r.key, ROOM_COLORS[i % ROOM_COLORS.length]])),
    [draft?.rooms]
  );
  const roomColor = useCallback((key: string) => roomColors.get(key) ?? "#999", [roomColors]);

  const activeKey = draft?.rooms.some((r) => r.key === activeRoomKey) ? activeRoomKey : null;
  const blockingCount = issues.length + beaconProblems.size;
  const dirty = !!present && present !== savedSnapshot;
  const canSave = (dirty || isNew) && !saving && blockingCount === 0 && status === "ready";

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // ---- editor actions ----

  const notify = useCallback((next: EditorMessage) => setMessage(next), []);

  const scrollToCell = (x: number, y: number) => {
    const el = scrollRef.current;
    el?.scrollTo?.({
      left: x * cellSize - el.clientWidth / 2,
      top: y * cellSize - el.clientHeight / 2,
      behavior: "smooth",
    });
  };

  const cancelInteraction = () => {
    if (interactionRef.current && interactionRef.current.kind !== "rect") endStroke();
    interactionRef.current = null;
    setRectDrag(null);
    setDragging(false);
  };

  const changeMode = (next: Mode) => {
    cancelInteraction();
    setMode(next);
    setTool("select");
  };

  const activateRoom = (key: string) => {
    setActiveRoomKey(key);
    setMode("rooms");
    setTool("room-brush");
    setSelection({ kind: "room", key });
  };

  const removeShelf = (code: string) => {
    const shelf = present?.draft.shelves.find((s) => s.code === code);
    if (!present || !shelf) return;
    const placeCodes = new Set(shelf.storagePlaces.map((p) => p.storagePlaceCode));
    const affected = present.beacons
      .filter((b) => b.type === "TARGET" && b.storagePlaceCode && placeCodes.has(b.storagePlaceCode))
      .map((b) => b.code);
    edit(onDraft((d) => dropShelf(d, code)));
    setSelection(null);
    notify(
      affected.length
        ? {
            kind: "warning",
            text: `Стелаж ${code} видалено. TARGET-маяки ${affected.join(", ")} тепер потребують рішення.`,
          }
        : { kind: "info", text: `Стелаж ${code} видалено.` }
    );
  };

  const removeBeacon = (code: string) => {
    edit(onBeacons((list) => dropBeacon(list, code)));
    setSelection((current) => (current?.kind === "beacon" && current.code === code ? null : current));
  };

  const showIssue = (target: IssueTarget) => {
    if (!draft) return;
    cancelInteraction();
    setTool("select");
    switch (target.kind) {
      case "cell":
        setSelection({ kind: "cell", x: target.x, y: target.y });
        scrollToCell(target.x, target.y);
        break;
      case "room": {
        setMode("rooms");
        setSelection({ kind: "room", key: target.key });
        const y = draft.roomCells.findIndex((row) => row.includes(target.key));
        if (y >= 0) scrollToCell(draft.roomCells[y].indexOf(target.key), y);
        break;
      }
      case "shelf": {
        const shelf = draft.shelves.find((s) => s.code === target.code);
        const cell = target.x !== undefined && target.y !== undefined ? { x: target.x, y: target.y } : shelf && { x: shelf.x, y: shelf.y };
        setMode("shelves");
        setSelection({ kind: "shelf", code: target.code, cell });
        if (cell) scrollToCell(cell.x, cell.y);
        break;
      }
      case "entrance":
        setMode("structure");
        setSelection({ kind: "entrance" });
        if (draft.entrance) scrollToCell(draft.entrance.x, draft.entrance.y);
        break;
      case "beacon": {
        setMode("beacons");
        setSelection({ kind: "beacon", code: target.code });
        const beacon = beacons.find((b) => b.code === target.code);
        if (beacon) {
          const pos = beaconPosition(beacon, slots);
          scrollToCell(pos.x, pos.y);
        }
        break;
      }
    }
  };

  const handleSave = async () => {
    if (!present || !canSave) return;
    setSaving(true);
    try {
      const payload = beaconsToPayload(present.beacons, present.draft);
      const saved = await saveFloorplan(warehouseNumber, draftToFloorplan(present.draft, version), payload);
      // The save succeeded; a failed re-read only loses the server-derived TARGET positions, not the save.
      const config = await fetchBeacons(warehouseNumber).catch(() => null);
      const snapshot: Snapshot = { draft: draftFromFloorplan(saved), beacons: config?.beacons ?? payload };
      const nextVersion = config?.version ?? saved.version;
      setVersion(nextVersion);
      setIsNew(false);
      setSavedSnapshot(snapshot);
      setSavedBeaconCodes(new Set(snapshot.beacons.map((b) => b.code)));
      reset(snapshot);
      notify({ kind: "success", text: `План складу збережено${nextVersion !== null ? ` (версія ${nextVersion})` : ""}.` });
    } catch (error) {
      const stale = error instanceof HttpError && error.status === 409;
      notify({
        kind: "error",
        text: stale
          ? `${errorText(error)} Ймовірно, план змінено в іншому вікні — перезавантажте редактор.`
          : errorText(error),
      });
    } finally {
      setSaving(false);
    }
  };

  const discard = () => {
    if (!savedSnapshot || !window.confirm("Відкинути всі незбережені зміни?")) return;
    cancelInteraction();
    reset(savedSnapshot);
    setSelection(null);
    notify({ kind: "info", text: "Незбережені зміни відкинуто." });
  };

  // ---- keyboard ----

  const handleKey = (e: KeyboardEvent) => {
    if (isTyping(e.target) || status !== "ready") return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (mod && key === "z") {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    } else if (mod && key === "y") {
      e.preventDefault();
      redo();
    } else if (e.key === "Delete") {
      if (selection?.kind === "shelf") removeShelf(selection.code);
      else if (selection?.kind === "beacon") removeBeacon(selection.code);
    } else if (e.key === "Escape") {
      cancelInteraction();
      setSelection(null);
    }
  };
  const keyRef = useRef(handleKey);
  useEffect(() => {
    keyRef.current = handleKey;
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  // ---- canvas pointer ----

  const begin = (interaction: Interaction) => {
    interactionRef.current = interaction;
    setDragging(interaction.kind === "move-shelf" || interaction.kind === "move-beacon");
    if (interaction.kind === "rect") {
      setRectDrag({ tool: interaction.tool, start: interaction.start, current: interaction.current });
    }
  };

  const hitBeacon = (point: CanvasPoint) => {
    let best: { code: string; type: string; dist: number } | null = null;
    for (const b of beacons) {
      const pos = beaconPosition(b, slots);
      const dist = Math.hypot(pos.x - point.x, pos.y - point.y);
      if (dist <= BEACON_HIT_RADIUS && (!best || dist < best.dist)) best = { code: b.code, type: b.type, dist };
    }
    return best;
  };

  const selectAt = (d: FloorplanDraft, cell: GridCellData, point: CanvasPoint) => {
    if (mode === "beacons") {
      const hit = hitBeacon(point);
      if (hit) {
        setSelection({ kind: "beacon", code: hit.code });
        if (hit.type === "ROUTING") begin({ kind: "move-beacon", code: hit.code, start: cell });
        return;
      }
    }
    const shelf = shelfAt(d, cell.x, cell.y);
    if (shelf && (mode === "shelves" || mode === "beacons")) {
      setSelection({ kind: "shelf", code: shelf.code, cell });
      if (mode === "shelves") {
        begin({
          kind: "move-shelf",
          code: shelf.code,
          start: cell,
          dx: cell.x - shelf.x,
          dy: cell.y - shelf.y,
          width: shelf.width,
          height: shelf.height,
          last: cell,
        });
      }
      return;
    }
    if (mode === "rooms") {
      const key = roomKeyAt(d, cell.x, cell.y);
      if (key !== NO_ROOM && d.rooms.some((r) => r.key === key)) {
        setSelection({ kind: "room", key });
        return;
      }
    }
    if (d.entrance && d.entrance.x === cell.x && d.entrance.y === cell.y) {
      setSelection({ kind: "entrance" });
      return;
    }
    setSelection({ kind: "cell", x: cell.x, y: cell.y });
  };

  const startAt = (d: FloorplanDraft, cell: GridCellData, point: CanvasPoint) => {
    switch (tool) {
      case "select":
        selectAt(d, cell, point);
        return;
      case "brush": {
        const paint = tile;
        const apply = (dd: FloorplanDraft, cells: GridCellData[]) => paintTiles(dd, cells, paint);
        begin({ kind: "paint", last: cell, apply });
        editLive(onDraft((dd) => apply(dd, [cell])));
        return;
      }
      case "room-brush":
      case "room-erase": {
        const key = tool === "room-erase" ? NO_ROOM : activeKey;
        if (!key) {
          notify({ kind: "warning", text: "Спочатку додайте або оберіть кімнату для розмітки." });
          return;
        }
        const apply = (dd: FloorplanDraft, cells: GridCellData[]) => paintRoomCells(dd, cells, key);
        begin({ kind: "paint", last: cell, apply });
        editLive(onDraft((dd) => apply(dd, [cell])));
        return;
      }
      case "room-rect":
        if (!activeKey) {
          notify({ kind: "warning", text: "Спочатку додайте або оберіть кімнату для розмітки." });
          return;
        }
        begin({ kind: "rect", tool, roomKey: activeKey, start: cell, current: cell });
        return;
      case "rect":
      case "outline":
      case "shelf":
        begin({ kind: "rect", tool, roomKey: null, start: cell, current: cell });
        return;
      case "entrance":
        if (!isFreeCell(d, occupied, cell.x, cell.y)) {
          notify({ kind: "error", text: "Вхід має бути на прохідній клітинці (підлога, коридор, двері) поза стелажами." });
          return;
        }
        edit(onDraft((dd) => setEntrance(dd, cell)));
        setSelection({ kind: "entrance" });
        return;
      case "routing": {
        if (!isFreeCell(d, occupied, cell.x, cell.y)) {
          notify({ kind: "error", text: "ROUTING-маяк має стояти на прохідній клітинці поза стелажами." });
          return;
        }
        const result = addRoutingBeacon(beacons, cell.x + 0.5, cell.y + 0.5);
        edit(onBeacons(() => result.beacons));
        setSelection({ kind: "beacon", code: result.code });
        return;
      }
    }
  };

  const continueAt = (interaction: Interaction, cell: GridCellData) => {
    switch (interaction.kind) {
      case "paint": {
        const cells = lineCells(interaction.last, cell);
        interaction.last = cell;
        editLive(onDraft((dd) => interaction.apply(dd, cells)));
        return;
      }
      case "rect":
        if (interaction.current.x === cell.x && interaction.current.y === cell.y) return;
        interaction.current = cell;
        setRectDrag({ tool: interaction.tool, start: interaction.start, current: cell });
        return;
      case "move-shelf": {
        if (interaction.last.x === cell.x && interaction.last.y === cell.y) return;
        interaction.last = cell;
        const { code } = interaction;
        const r = { x: cell.x - interaction.dx, y: cell.y - interaction.dy, width: interaction.width, height: interaction.height };
        editLive((s) => {
          const shelf = s.draft.shelves.find((x) => x.code === code);
          if (!shelf || (shelf.x === r.x && shelf.y === r.y) || checkShelfRect(s.draft, r, code)) return s;
          return { ...s, draft: updateShelfGeometry(s.draft, code, r) };
        });
        return;
      }
      case "move-beacon": {
        if (interaction.start.x === cell.x && interaction.start.y === cell.y) return;
        const { code } = interaction;
        const x = cell.x + 0.5;
        const y = cell.y + 0.5;
        editLive((s) => {
          const beacon = s.beacons.find((b) => b.code === code);
          if (!beacon || (beacon.x === x && beacon.y === y)) return s;
          if (!isFreeCell(s.draft, shelfOccupancy(s.draft), cell.x, cell.y)) return s;
          return { ...s, beacons: updateBeacon(s.beacons, code, { x, y }) };
        });
        return;
      }
    }
  };

  const finish = (commitRect: boolean) => {
    const interaction = interactionRef.current;
    interactionRef.current = null;
    setRectDrag(null);
    setDragging(false);
    if (!interaction) return;
    if (interaction.kind !== "rect") {
      endStroke();
      if (interaction.kind === "move-shelf") {
        setSelection({ kind: "shelf", code: interaction.code, cell: interaction.last });
      }
      return;
    }
    if (!commitRect || !present) return;
    const r = rectFromCorners(interaction.start, interaction.current);
    switch (interaction.tool) {
      case "rect":
        edit(onDraft((d) => paintTiles(d, rectCells(r), tile)));
        return;
      case "outline":
        edit(onDraft((d) => paintTiles(d, outlineCells(r), tile)));
        return;
      case "room-rect": {
        const key = interaction.roomKey!;
        edit(onDraft((d) => paintRoomCells(d, rectCells(r), key)));
        return;
      }
      case "shelf": {
        const result = addShelf(present.draft, r);
        if (!result.ok) {
          notify({ kind: "error", text: result.error });
          return;
        }
        edit(onDraft(() => result.draft));
        setSelection({ kind: "shelf", code: result.code, cell: { x: r.x, y: r.y } });
        notify({ kind: "info", text: `Стелаж ${result.code} додано. Клацніть його комірку, щоб розмістити місце зберігання.` });
        return;
      }
    }
  };

  const handlePointer = (phase: PointerPhase, point: CanvasPoint, event: MouseEvent<SVGSVGElement>) => {
    if (!draft) return;
    const cell = { x: Math.floor(point.x), y: Math.floor(point.y) };
    const inside = inBounds(draft, cell.x, cell.y);

    if (phase === "leave") {
      setHover(null);
      finish(false);
      return;
    }
    if (phase === "up") {
      finish(true);
      return;
    }
    if (phase === "move") {
      setHover((prev) =>
        !inside ? null : prev && prev.x === cell.x && prev.y === cell.y ? prev : cell
      );
      if (inside && interactionRef.current) continueAt(interactionRef.current, cell);
      return;
    }
    if (event.button !== 0 || !inside) return;
    startAt(draft, cell, point);
  };

  // ---- render ----

  if (status === "loading" || (status === "ready" && !present)) {
    return (
      <div className={styles.editor}>
        <section className={styles.card}>
          <p className={styles.muted}>Завантаження плану складу…</p>
        </section>
      </div>
    );
  }

  if (status === "error" || !present || !draft) {
    return (
      <div className={styles.editor}>
        <div className={`${styles.message} ${styles.error}`} role="alert">
          <span>Не вдалося завантажити план складу: {loadError}</span>
          <TextButton textValue="Спробувати ще" isSmall isSecondary onClick={() => setReloadKey((k) => k + 1)} />
        </div>
      </div>
    );
  }

  const api: EditorApi = {
    warehouseNumber,
    snapshot: present,
    edit,
    selection,
    select: setSelection,
    notify,
    wmsRooms: rooms,
    places,
    slots,
    beaconProblems,
    savedBeaconCodes,
    roomColor,
    activeRoomKey: activeKey,
    activateRoom,
    removeShelf,
    removeBeacon,
    onPlaceCreated: (place) => setPlaces((prev) => new Map(prev).set(place.code, place)),
  };

  const preview: CanvasPreview = (() => {
    if (rectDrag) {
      const rect = rectFromCorners(rectDrag.start, rectDrag.current);
      if (rectDrag.tool === "shelf") return { kind: "rect", rect, valid: !checkShelfRect(draft, rect) };
      if (rectDrag.tool === "outline") return { kind: "cells", cells: outlineCells(rect), valid: true };
      return { kind: "rect", rect, valid: true };
    }
    if (!hover || dragging || tool === "select") return null;
    if (tool === "routing") {
      return { kind: "beacon", x: hover.x + 0.5, y: hover.y + 0.5, valid: isFreeCell(draft, occupied, hover.x, hover.y) };
    }
    if (tool === "entrance") {
      return { kind: "cells", cells: [hover], valid: isFreeCell(draft, occupied, hover.x, hover.y) };
    }
    return { kind: "cells", cells: [hover], valid: true };
  })();

  const toolHint = TOOLS[mode].find((t) => t.tool === tool)?.hint ?? "";
  const hoverText = (() => {
    if (!hover) return toolHint;
    const parts = [`(${hover.x}, ${hover.y})`, TILE_LABELS[tileAt(draft, hover.x, hover.y)]];
    const room = roomNumberOfKey(draft, roomKeyAt(draft, hover.x, hover.y));
    if (room) parts.push(`кімната ${room}`);
    const shelf = shelfAt(draft, hover.x, hover.y);
    if (shelf) parts.push(`стелаж ${shelf.code}`);
    if (draft.entrance?.x === hover.x && draft.entrance?.y === hover.y) parts.push("вхід");
    return parts.join(" · ");
  })();
  const activeRoomNumber = activeKey ? roomNumberOfKey(draft, activeKey) : null;

  const modePanel = (() => {
    switch (mode) {
      case "structure":
        return <FloorplanStructurePanel key={`${draft.width}x${draft.height}`} api={api} />;
      case "rooms":
        return <FloorplanRoomsPanel api={api} />;
      case "shelves":
        return <FloorplanShelvesPanel api={api} />;
      case "beacons":
        return <FloorplanBeaconsPanel api={api} />;
    }
  })();

  return (
    <div className={styles.editor}>
      <section className={`${styles.card} ${styles.header}`} aria-label="Редактор плану складу">
        <h3>План складу {warehouseNumber}</h3>
        <div className={styles.segmented} role="group" aria-label="Режим редагування">
          {MODES.map((m) => (
            <button
              key={m.mode}
              type="button"
              className={`${styles.segment} ${mode === m.mode ? styles.active : ""}`}
              aria-pressed={mode === m.mode}
              onClick={() => changeMode(m.mode)}
            >
              {m.label}
            </button>
          ))}
        </div>
        <span className={styles.status}>
          {version !== null ? `Версія ${version}` : "Ще не збережено"}
          {dirty && <span className={styles.dirty}> · Є незбережені зміни</span>}
        </span>
        <div className={styles.actions}>
          {blockingCount > 0 ? (
            <button
              type="button"
              className={styles["issue-chip"]}
              onClick={() => document.getElementById("floorplan-issues")?.scrollIntoView?.({ behavior: "smooth" })}
            >
              Проблем: {blockingCount}
            </button>
          ) : (
            <span className={styles["ok-chip"]}>Без проблем</span>
          )}
          <button
            type="button"
            className={styles["icon-button"]}
            aria-label="Скасувати дію"
            title="Скасувати (Ctrl+Z)"
            disabled={!canUndo}
            onClick={undo}
          >
            ↶
          </button>
          <button
            type="button"
            className={styles["icon-button"]}
            aria-label="Повторити дію"
            title="Повторити (Ctrl+Y)"
            disabled={!canRedo}
            onClick={redo}
          >
            ↷
          </button>
          <TextButton
            textValue="Відкинути зміни"
            isSmall
            isSecondary
            disabled={!dirty || saving}
            onClick={discard}
          />
          <TextButton
            textValue={saving ? "Збереження…" : "Зберегти план"}
            isSmall
            disabled={!canSave}
            title={blockingCount > 0 ? "Виправте проблеми плану перед збереженням." : undefined}
            onClick={handleSave}
          />
        </div>
      </section>

      {isNew && (
        <div className={`${styles.message} ${styles.info}`}>
          План складу ще не створено. Почніть із режиму «Будівля»: задайте розмір сітки та намалюйте стіни, підлогу
          й двері, потім розмітьте кімнати, стелажі та маяки.
        </div>
      )}
      {message && (
        <div
          className={`${styles.message} ${styles[message.kind]}`}
          role={message.kind === "error" ? "alert" : "status"}
        >
          <span>{message.text}</span>
          <button type="button" className={styles["message-close"]} aria-label="Закрити повідомлення" onClick={() => setMessage(null)}>
            ×
          </button>
        </div>
      )}

      <div className={styles.workspace}>
        <section className={styles.card} aria-label="Полотно плану">
          <div className={styles.toolbar}>
            <div className={styles.segmented} role="group" aria-label="Інструменти">
              {TOOLS[mode].map((t) => (
                <button
                  key={t.tool}
                  type="button"
                  className={`${styles.segment} ${tool === t.tool ? styles.active : ""}`}
                  aria-pressed={tool === t.tool}
                  title={t.hint}
                  onClick={() => {
                    cancelInteraction();
                    setTool(t.tool);
                  }}
                >
                  {t.label}
                </button>
              ))}
            </div>
            {mode === "structure" && PAINT_TOOLS.has(tool) && (
              <div className={styles.segmented} role="group" aria-label="Тип клітинки">
                {PALETTE.map((p) => (
                  <button
                    key={p.tile}
                    type="button"
                    className={`${styles.segment} ${tile === p.tile ? styles.active : ""}`}
                    aria-pressed={tile === p.tile}
                    title={TILE_LABELS[p.tile]}
                    onClick={() => setTile(p.tile)}
                  >
                    <i className={styles.swatch} style={{ background: p.color }} />
                    {p.label}
                  </button>
                ))}
              </div>
            )}
            {mode === "rooms" && (
              <span className={styles.hint}>
                {activeRoomNumber ? (
                  <>
                    Розмічається кімната{" "}
                    <i className={styles.swatch} style={{ background: roomColor(activeKey!), display: "inline-block" }} />{" "}
                    <strong>{activeRoomNumber}</strong>
                  </>
                ) : (
                  "Додайте або оберіть кімнату для розмітки."
                )}
              </span>
            )}
            <div className={styles.zoom}>
              <label className={styles.check}>
                <input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} />
                Сітка
              </label>
              <button
                type="button"
                className={styles["icon-button"]}
                aria-label="Зменшити масштаб"
                disabled={zoom === 0}
                onClick={() => setZoom((z) => Math.max(0, z - 1))}
              >
                −
              </button>
              <span>{Math.round((cellSize / BASE_CELL) * 100)}%</span>
              <button
                type="button"
                className={styles["icon-button"]}
                aria-label="Збільшити масштаб"
                disabled={zoom === ZOOM_STEPS.length - 1}
                onClick={() => setZoom((z) => Math.min(ZOOM_STEPS.length - 1, z + 1))}
              >
                +
              </button>
            </div>
          </div>
          <FloorplanCanvas
            draft={draft}
            beacons={beacons}
            slots={slots}
            problemBeacons={problemBeacons}
            issueCells={issueCells}
            selection={selection}
            preview={preview}
            activeRoomKey={activeKey}
            cellSize={cellSize}
            showGrid={showGrid}
            cursor={tool === "select" ? (dragging ? "grabbing" : "default") : "crosshair"}
            scrollRef={scrollRef}
            onPointer={handlePointer}
          />
          <p className={styles["status-line"]}>{hoverText}</p>
        </section>

        <div className={styles.panel}>
          {modePanel}
          <FloorplanInspector api={api} />
          <FloorplanIssuesPanel
            issues={issues}
            beaconProblemCount={beaconProblems.size}
            onShow={showIssue}
            onShowBeacons={() => changeMode("beacons")}
          />
        </div>
      </div>
    </div>
  );
}

