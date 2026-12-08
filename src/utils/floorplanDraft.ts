import {
  FloorplanData,
  FloorplanRoomData,
  FloorplanShelfData,
  FloorTile,
  GridCellData,
  NavNodeData,
  NavNodeType,
  ShelfSlotData,
  StoragePlaceData,
} from "../typing";

/*
 * Pure editing + validation logic of the SpotPointer grid floorplan (MAP-1 contract).
 * Validation mirrors the backend rules (FloorplanGrid / FloorplanService) so problems are shown before saving;
 * the backend stays authoritative.
 */

export const MAX_GRID_DIMENSION = 500;
export const MAX_SHELF_LEVEL = 99;
export const MAX_BEACON_CODE_LENGTH = 32;
export const MAX_BEACON_ID_LENGTH = 64;
export const SHELF_CODE_PATTERN = /^[A-Z0-9][A-Z0-9._-]{0,31}$/;
export const ROOM_KEYS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
export const NO_ROOM = ".";

export const TILE_LABELS: Record<FloorTile, string> = {
  ".": "Порожньо (поза будівлею)",
  F: "Підлога кімнати",
  C: "Коридор",
  W: "Зовнішня стіна",
  I: "Внутрішня стіна",
  D: "Двері / прохід",
};

const WALKABLE = new Set<string>(["F", "C", "D"]);

export type DraftShelf = Omit<FloorplanShelfData, "roomNumber">;

export type FloorplanDraft = {
  width: number;
  height: number;
  tiles: string[];
  roomCells: string[];
  rooms: FloorplanRoomData[];
  entrance: GridCellData | null;
  shelves: DraftShelf[];
};

export type Rect = { x: number; y: number; width: number; height: number };

type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

export const normalizeCode = (value: string) => value.trim().toUpperCase();
export const cellKey = (x: number, y: number) => `${x},${y}`;
export const isWalkableTile = (tile: string) => WALKABLE.has(tile);

export function clampDimension(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(MAX_GRID_DIMENSION, Math.max(1, Math.round(value)));
}

// ---- cell access ----

export const inBounds = (d: FloorplanDraft, x: number, y: number) =>
  x >= 0 && y >= 0 && x < d.width && y < d.height;

export const tileAt = (d: FloorplanDraft, x: number, y: number): FloorTile =>
  inBounds(d, x, y) ? (d.tiles[y][x] as FloorTile) : ".";

export const roomKeyAt = (d: FloorplanDraft, x: number, y: number): string =>
  inBounds(d, x, y) ? d.roomCells[y][x] : NO_ROOM;

// ---- geometry ----

export function rectFromCorners(a: GridCellData, b: GridCellData): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.abs(a.x - b.x) + 1, height: Math.abs(a.y - b.y) + 1 };
}

export function rectCells(r: Rect): GridCellData[] {
  const cells: GridCellData[] = [];
  for (let y = r.y; y < r.y + r.height; y++) {
    for (let x = r.x; x < r.x + r.width; x++) cells.push({ x, y });
  }
  return cells;
}

export function outlineCells(r: Rect): GridCellData[] {
  return rectCells(r).filter(
    ({ x, y }) => x === r.x || y === r.y || x === r.x + r.width - 1 || y === r.y + r.height - 1
  );
}

/** Bresenham line between two cells (inclusive), used to keep brush strokes continuous. */
export function lineCells(a: GridCellData, b: GridCellData): GridCellData[] {
  const cells: GridCellData[] = [];
  let { x, y } = a;
  const dx = Math.abs(b.x - x);
  const dy = -Math.abs(b.y - y);
  const sx = x < b.x ? 1 : -1;
  const sy = y < b.y ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    cells.push({ x, y });
    if (x === b.x && y === b.y) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
  return cells;
}

export const rectContains = (r: Rect, x: number, y: number) =>
  x >= r.x && y >= r.y && x < r.x + r.width && y < r.y + r.height;

// ---- conversion ----

/** Valid starting plan: exterior walls around room floor, a door in the bottom wall as entrance. */
export function createBlankDraft(width: number, height: number): FloorplanDraft {
  const w = clampDimension(width);
  const h = clampDimension(height);
  const tiles: string[] = [];
  for (let y = 0; y < h; y++) {
    let row = "";
    for (let x = 0; x < w; x++) {
      const border = x === 0 || y === 0 || x === w - 1 || y === h - 1;
      row += w < 3 || h < 3 ? "." : border ? "W" : "F";
    }
    tiles.push(row);
  }
  let entrance: GridCellData | null = null;
  if (w >= 3 && h >= 3) {
    const doorX = Math.floor(w / 2);
    tiles[h - 1] = replaceAt(tiles[h - 1], doorX, "D");
    entrance = { x: doorX, y: h - 1 };
  }
  return {
    width: w,
    height: h,
    tiles,
    roomCells: Array.from({ length: h }, () => NO_ROOM.repeat(w)),
    rooms: [],
    entrance,
    shelves: [],
  };
}

export function draftFromFloorplan(fp: FloorplanData): FloorplanDraft {
  return {
    width: fp.width,
    height: fp.height,
    tiles: [...fp.tiles],
    roomCells: fp.roomCells ? [...fp.roomCells] : Array.from({ length: fp.height }, () => NO_ROOM.repeat(fp.width)),
    rooms: (fp.rooms ?? []).map((r) => ({ key: r.key, roomNumber: r.roomNumber })),
    entrance: fp.entrance ? { x: fp.entrance.x, y: fp.entrance.y } : null,
    shelves: (fp.shelves ?? []).map((s) => ({
      code: s.code,
      x: s.x,
      y: s.y,
      width: s.width,
      height: s.height,
      storagePlaces: (s.storagePlaces ?? []).map((p) => ({
        storagePlaceCode: p.storagePlaceCode,
        x: p.x,
        y: p.y,
        level: p.level ?? 0,
      })),
    })),
  };
}

export function draftToFloorplan(d: FloorplanDraft, version: number | null): FloorplanData {
  return {
    version,
    width: d.width,
    height: d.height,
    tiles: d.tiles,
    roomCells: d.roomCells,
    rooms: d.rooms,
    entrance: d.entrance,
    shelves: d.shelves.map((s) => ({ ...s, storagePlaces: s.storagePlaces.map((p) => ({ ...p })) })),
  };
}


// ---- shelves lookup ----

export function shelfOccupancy(d: FloorplanDraft): Map<string, string> {
  const occupied = new Map<string, string>();
  d.shelves.forEach((s) => rectCells(s).forEach(({ x, y }) => occupied.set(cellKey(x, y), s.code)));
  return occupied;
}

export const shelfAt = (d: FloorplanDraft, x: number, y: number) =>
  d.shelves.find((s) => rectContains(s, x, y));

export const isFreeCell = (d: FloorplanDraft, occupied: Map<string, string>, x: number, y: number) =>
  inBounds(d, x, y) && isWalkableTile(tileAt(d, x, y)) && !occupied.has(cellKey(x, y));

export const shelfRoomKey = (d: FloorplanDraft, shelf: Rect) => roomKeyAt(d, shelf.x, shelf.y);

export function roomNumberOfKey(d: FloorplanDraft, key: string): string | null {
  return d.rooms.find((r) => r.key === key)?.roomNumber ?? null;
}

// ---- painting ----

function replaceAt(row: string, x: number, ch: string) {
  return row.slice(0, x) + ch + row.slice(x + 1);
}

function writeCells(
  rows: string[],
  cells: GridCellData[],
  ch: (x: number, y: number) => string | null
): string[] {
  const byRow = new Map<number, string[]>();
  let changed = false;
  for (const { x, y } of cells) {
    const value = ch(x, y);
    if (value === null) continue;
    let chars = byRow.get(y);
    if (!chars) {
      chars = rows[y].split("");
      byRow.set(y, chars);
    }
    if (chars[x] !== value) {
      chars[x] = value;
      changed = true;
    }
  }
  if (!changed) return rows;
  const next = [...rows];
  byRow.forEach((chars, y) => (next[y] = chars.join("")));
  return next;
}

/**
 * Paints tiles. Cells under shelves are protected (shelves stand on room floor); painting anything other
 * than room floor (F) clears the room marking of the cell.
 */
export function paintTiles(d: FloorplanDraft, cells: GridCellData[], tile: FloorTile): FloorplanDraft {
  const occupied = shelfOccupancy(d);
  const target = cells.filter((c) => inBounds(d, c.x, c.y) && !occupied.has(cellKey(c.x, c.y)));
  const tiles = writeCells(d.tiles, target, () => tile);
  const roomCells = tile === "F" ? d.roomCells : writeCells(d.roomCells, target, () => NO_ROOM);
  return tiles === d.tiles && roomCells === d.roomCells ? d : { ...d, tiles, roomCells };
}

/** Marks (or clears with ".") room cells; only room floor (F) outside shelves can be marked. */
export function paintRoomCells(d: FloorplanDraft, cells: GridCellData[], key: string): FloorplanDraft {
  const occupied = shelfOccupancy(d);
  const roomCells = writeCells(
    d.roomCells,
    cells.filter((c) => inBounds(d, c.x, c.y) && !occupied.has(cellKey(c.x, c.y))),
    (x, y) => (key === NO_ROOM || tileAt(d, x, y) === "F" ? key : null)
  );
  return roomCells === d.roomCells ? d : { ...d, roomCells };
}

export function setEntrance(d: FloorplanDraft, cell: GridCellData): FloorplanDraft {
  if (d.entrance && d.entrance.x === cell.x && d.entrance.y === cell.y) return d;
  return { ...d, entrance: { x: cell.x, y: cell.y } };
}

/** Crops or extends (with void) at the right/bottom edges. Elements outside are kept and reported. */
export function resizeDraft(d: FloorplanDraft, width: number, height: number): FloorplanDraft {
  const w = clampDimension(width);
  const h = clampDimension(height);
  if (w === d.width && h === d.height) return d;
  // "." is both the void tile and the "no room" marker.
  const fit = (rows: string[]) =>
    Array.from({ length: h }, (_, y) => {
      const row = rows[y] ?? "";
      return row.length >= w ? row.slice(0, w) : row + NO_ROOM.repeat(w - row.length);
    });
  const entrance = d.entrance && d.entrance.x < w && d.entrance.y < h ? d.entrance : null;
  return { ...d, width: w, height: h, tiles: fit(d.tiles), roomCells: fit(d.roomCells), entrance };
}

// ---- rooms ----

export function nextRoomKey(d: FloorplanDraft): string | null {
  const used = new Set(d.rooms.map((r) => r.key));
  return [...ROOM_KEYS].find((k) => !used.has(k)) ?? null;
}

export function addRoom(d: FloorplanDraft, roomNumber: string): Result<{ draft: FloorplanDraft; key: string }> {
  if (d.rooms.some((r) => r.roomNumber === roomNumber)) {
    return { ok: false, error: `Кімната ${roomNumber} вже є на плані.` };
  }
  const key = nextRoomKey(d);
  if (!key) return { ok: false, error: `На плані може бути не більше ${ROOM_KEYS.length} кімнат.` };
  return { ok: true, key, draft: { ...d, rooms: [...d.rooms, { key, roomNumber }] } };
}

export function reassignRoom(d: FloorplanDraft, key: string, roomNumber: string): Result<{ draft: FloorplanDraft }> {
  if (d.rooms.some((r) => r.roomNumber === roomNumber && r.key !== key)) {
    return { ok: false, error: `Кімната ${roomNumber} вже є на плані.` };
  }
  return {
    ok: true,
    draft: { ...d, rooms: d.rooms.map((r) => (r.key === key ? { ...r, roomNumber } : r)) },
  };
}

/** Removes the room, its cell marking and the shelves standing in it. */
export function removeRoom(d: FloorplanDraft, key: string): FloorplanDraft {
  const shelves = d.shelves.filter((s) => shelfRoomKey(d, s) !== key);
  return {
    ...d,
    rooms: d.rooms.filter((r) => r.key !== key),
    roomCells: d.roomCells.map((row) => row.split(key).join(NO_ROOM)),
    shelves,
  };
}

export function roomCellCounts(d: FloorplanDraft): Map<string, number> {
  const counts = new Map<string, number>();
  d.roomCells.forEach((row) => {
    for (const ch of row) if (ch !== NO_ROOM) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  });
  return counts;
}

export function shelvesInRoom(d: FloorplanDraft, key: string): DraftShelf[] {
  return d.shelves.filter((s) => shelfRoomKey(d, s) === key);
}

// ---- shelves ----

export function nextShelfCode(d: FloorplanDraft): string {
  const codes = new Set(d.shelves.map((s) => s.code));
  let i = 1;
  while (codes.has(`S${i}`)) i++;
  return `S${i}`;
}

/** Why a shelf footprint is not allowed (null when it is). */
export function checkShelfRect(d: FloorplanDraft, r: Rect, ignoreCode?: string): string | null {
  if (r.width < 1 || r.height < 1 || r.x < 0 || r.y < 0 || r.x + r.width > d.width || r.y + r.height > d.height) {
    return "Стелаж має бути в межах плану.";
  }
  const key = roomKeyAt(d, r.x, r.y);
  for (const { x, y } of rectCells(r)) {
    if (key === NO_ROOM || tileAt(d, x, y) !== "F" || roomKeyAt(d, x, y) !== key) {
      return "Стелаж має стояти на підлозі однієї розміченої кімнати.";
    }
  }
  const other = d.shelves.find(
    (s) =>
      s.code !== ignoreCode &&
      s.x < r.x + r.width &&
      r.x < s.x + s.width &&
      s.y < r.y + r.height &&
      r.y < s.y + s.height
  );
  return other ? `Стелаж перекриває стелаж ${other.code}.` : null;
}

export function addShelf(d: FloorplanDraft, r: Rect): Result<{ draft: FloorplanDraft; code: string }> {
  const error = checkShelfRect(d, r);
  if (error) return { ok: false, error };
  const code = nextShelfCode(d);
  return {
    ok: true,
    code,
    draft: { ...d, shelves: [...d.shelves, { code, ...r, storagePlaces: [] }] },
  };
}

const mapShelf = (d: FloorplanDraft, code: string, fn: (s: DraftShelf) => DraftShelf): FloorplanDraft => ({
  ...d,
  shelves: d.shelves.map((s) => (s.code === code ? fn(s) : s)),
});

/** Moving keeps the storage places on the same shelf cells; resizing keeps absolute positions. */
export function updateShelfGeometry(d: FloorplanDraft, code: string, r: Rect): FloorplanDraft {
  return mapShelf(d, code, (s) => {
    const dx = r.x - s.x;
    const dy = r.y - s.y;
    return {
      ...s,
      ...r,
      storagePlaces: s.storagePlaces.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })),
    };
  });
}

export function renameShelf(d: FloorplanDraft, code: string, raw: string): Result<{ draft: FloorplanDraft; code: string }> {
  const next = normalizeCode(raw);
  if (!SHELF_CODE_PATTERN.test(next)) {
    return { ok: false, error: "Код стелажа: 1–32 символи (латинські літери, цифри, «.», «_», «-»)." };
  }
  if (next !== code && d.shelves.some((s) => s.code === next)) {
    return { ok: false, error: `Стелаж ${next} вже існує.` };
  }
  return { ok: true, code: next, draft: mapShelf(d, code, (s) => ({ ...s, code: next })) };
}

export function removeShelf(d: FloorplanDraft, code: string): FloorplanDraft {
  return { ...d, shelves: d.shelves.filter((s) => s.code !== code) };
}

// ---- storage places on shelves ----

export type SlotRef = { shelf: DraftShelf; slot: ShelfSlotData };

export function slotIndex(d: FloorplanDraft): Map<string, SlotRef> {
  const index = new Map<string, SlotRef>();
  d.shelves.forEach((shelf) =>
    shelf.storagePlaces.forEach((slot) => {
      if (!index.has(slot.storagePlaceCode)) index.set(slot.storagePlaceCode, { shelf, slot });
    })
  );
  return index;
}

export function nextFreeLevel(shelf: DraftShelf, x: number, y: number): number {
  const used = new Set(shelf.storagePlaces.filter((p) => p.x === x && p.y === y).map((p) => p.level));
  let level = 0;
  while (used.has(level)) level++;
  return level;
}

export function addSlot(d: FloorplanDraft, shelfCode: string, slot: ShelfSlotData): Result<{ draft: FloorplanDraft }> {
  const shelf = d.shelves.find((s) => s.code === shelfCode);
  if (!shelf) return { ok: false, error: `Стелаж ${shelfCode} не знайдено.` };
  const placeCode = normalizeCode(slot.storagePlaceCode);
  const existing = slotIndex(d).get(placeCode);
  if (existing) {
    return { ok: false, error: `Місце ${placeCode} вже розміщене на стелажі ${existing.shelf.code}.` };
  }
  if (!rectContains(shelf, slot.x, slot.y)) {
    return { ok: false, error: `Комірка (${slot.x}, ${slot.y}) не належить стелажу ${shelfCode}.` };
  }
  if (!Number.isInteger(slot.level) || slot.level < 0 || slot.level > MAX_SHELF_LEVEL) {
    return { ok: false, error: `Рівень має бути цілим числом від 0 до ${MAX_SHELF_LEVEL}.` };
  }
  if (shelf.storagePlaces.some((p) => p.x === slot.x && p.y === slot.y && p.level === slot.level)) {
    return { ok: false, error: `Комірка (${slot.x}, ${slot.y}) рівень ${slot.level} вже зайнята.` };
  }
  return {
    ok: true,
    draft: mapShelf(d, shelfCode, (s) => ({
      ...s,
      storagePlaces: [...s.storagePlaces, { ...slot, storagePlaceCode: placeCode }],
    })),
  };
}

export function removeSlot(d: FloorplanDraft, shelfCode: string, placeCode: string): FloorplanDraft {
  return mapShelf(d, shelfCode, (s) => ({
    ...s,
    storagePlaces: s.storagePlaces.filter((p) => p.storagePlaceCode !== placeCode),
  }));
}

export function updateSlotLevel(d: FloorplanDraft, shelfCode: string, placeCode: string, level: number): FloorplanDraft {
  return mapShelf(d, shelfCode, (s) => ({
    ...s,
    storagePlaces: s.storagePlaces.map((p) => (p.storagePlaceCode === placeCode ? { ...p, level } : p)),
  }));
}

// ---- beacons ----

export function nextBeaconCode(beacons: NavNodeData[], type: NavNodeType): string {
  const prefix = type === "TARGET" ? "T" : "R";
  const codes = new Set(beacons.map((b) => b.code));
  let i = 1;
  while (codes.has(`${prefix}${i}`)) i++;
  return `${prefix}${i}`;
}

export function addRoutingBeacon(beacons: NavNodeData[], x: number, y: number) {
  const code = nextBeaconCode(beacons, "ROUTING");
  const beacon: NavNodeData = { code, type: "ROUTING", x, y, beaconId: null, storagePlaceCode: null };
  return { beacons: [...beacons, beacon], code };
}

export function addTargetBeacon(beacons: NavNodeData[], placeCode: string, at: { x: number; y: number }) {
  const code = nextBeaconCode(beacons, "TARGET");
  const beacon: NavNodeData = { code, type: "TARGET", x: at.x, y: at.y, beaconId: null, storagePlaceCode: placeCode };
  return { beacons: [...beacons, beacon], code };
}

export const updateBeacon = (beacons: NavNodeData[], code: string, patch: Partial<NavNodeData>) =>
  beacons.map((b) => (b.code === code ? { ...b, ...patch } : b));

export const removeBeacon = (beacons: NavNodeData[], code: string) => beacons.filter((b) => b.code !== code);

/** TARGET beacons sit at the centre of their storage place cell (derived, like the backend does). */
export function beaconPosition(beacon: NavNodeData, slots: Map<string, SlotRef>) {
  if (beacon.type === "TARGET" && beacon.storagePlaceCode) {
    const ref = slots.get(beacon.storagePlaceCode);
    if (ref) return { x: ref.slot.x + 0.5, y: ref.slot.y + 0.5, derived: true };
  }
  return { x: beacon.x, y: beacon.y, derived: false };
}

// ---- validation ----

export type IssueTarget =
  | { kind: "cell"; x: number; y: number }
  | { kind: "room"; key: string }
  | { kind: "shelf"; code: string; x?: number; y?: number }
  | { kind: "entrance" }
  | { kind: "beacon"; code: string };

export type Issue = { message: string; target?: IssueTarget };

export type ValidationContext = {
  /** WMS room numbers of the warehouse that may be assigned. */
  roomNumbers: Set<string>;
  /** Active storage places of the warehouse by code. */
  places: Map<string, StoragePlaceData>;
};

const isOutside = (d: FloorplanDraft, x: number, y: number) => tileAt(d, x, y) === ".";
const touchesOutside = (d: FloorplanDraft, x: number, y: number) =>
  isOutside(d, x - 1, y) || isOutside(d, x + 1, y) || isOutside(d, x, y - 1) || isOutside(d, x, y + 1);
const isPassable = (d: FloorplanDraft, x: number, y: number) =>
  isOutside(d, x, y) || isWalkableTile(tileAt(d, x, y));
const isBlocking = (d: FloorplanDraft, x: number, y: number) =>
  inBounds(d, x, y) && ["W", "I", "D"].includes(tileAt(d, x, y));

function isPassage(d: FloorplanDraft, x: number, y: number, dx: number, dy: number) {
  const [ax, ay, bx, by] = [x - dx, y - dy, x + dx, y + dy];
  const [lx, ly, rx, ry] = [x - dy, y - dx, x + dy, y + dx];
  const endsPassable =
    isPassable(d, ax, ay) && isPassable(d, bx, by) && !(isOutside(d, ax, ay) && isOutside(d, bx, by));
  return endsPassable && isBlocking(d, lx, ly) && isBlocking(d, rx, ry);
}

/** Structural tile rules (same as backend FloorplanGrid.validateStructure). */
export function structureIssues(d: FloorplanDraft): Issue[] {
  const issues: Issue[] = [];
  for (let y = 0; y < d.height; y++) {
    for (let x = 0; x < d.width; x++) {
      const tile = tileAt(d, x, y);
      const target: IssueTarget = { kind: "cell", x, y };
      if (tile === "W" && !touchesOutside(d, x, y)) {
        issues.push({ target, message: `Зовнішня стіна (${x}, ${y}) не межує із зовнішнім простором — використайте внутрішню стіну.` });
      } else if (tile === "I" && touchesOutside(d, x, y)) {
        issues.push({ target, message: `Внутрішня стіна (${x}, ${y}) межує із зовнішнім простором — використайте зовнішню стіну.` });
      } else if ((tile === "F" || tile === "C") && touchesOutside(d, x, y)) {
        issues.push({ target, message: `${TILE_LABELS[tile]} (${x}, ${y}) межує із зовнішнім простором — обведіть будівлю стінами або дверима.` });
      } else if (tile === "D" && !isPassage(d, x, y, 1, 0) && !isPassage(d, x, y, 0, 1)) {
        issues.push({ target, message: `Двері (${x}, ${y}) мають стояти між стінами та зʼєднувати прохідні клітинки з обох боків.` });
      }
    }
  }
  return issues;
}

export function validateFloorplan(d: FloorplanDraft, ctx: ValidationContext): Issue[] {
  const issues: Issue[] = [...structureIssues(d)];

  // rooms
  const keys = new Set<string>();
  const roomNumbers = new Set<string>();
  d.rooms.forEach((room) => {
    if (!ctx.roomNumbers.has(room.roomNumber)) {
      issues.push({ target: { kind: "room", key: room.key }, message: `Кімнату ${room.roomNumber} не знайдено серед активних кімнат складу.` });
    }
    if (roomNumbers.has(room.roomNumber)) {
      issues.push({ target: { kind: "room", key: room.key }, message: `Кімната ${room.roomNumber} розмічена двічі.` });
    }
    roomNumbers.add(room.roomNumber);
    keys.add(room.key);
  });
  const counts = roomCellCounts(d);
  for (let y = 0; y < d.height; y++) {
    for (let x = 0; x < d.width; x++) {
      const key = roomKeyAt(d, x, y);
      if (key === NO_ROOM) continue;
      if (!keys.has(key)) {
        issues.push({ target: { kind: "cell", x, y }, message: `Клітинка (${x}, ${y}) розмічена неіснуючою кімнатою.` });
      } else if (tileAt(d, x, y) !== "F") {
        issues.push({ target: { kind: "cell", x, y }, message: `Клітинка кімнати (${x}, ${y}) має бути підлогою.` });
      }
    }
  }
  d.rooms.forEach((room) => {
    if (!counts.get(room.key)) {
      issues.push({ target: { kind: "room", key: room.key }, message: `Кімната ${room.roomNumber} не має жодної розміченої клітинки.` });
    }
  });

  // shelves
  const codes = new Set<string>();
  const valid: DraftShelf[] = [];
  d.shelves.forEach((shelf) => {
    const target: IssueTarget = { kind: "shelf", code: shelf.code };
    if (!SHELF_CODE_PATTERN.test(shelf.code)) {
      issues.push({ target, message: `Код стелажа «${shelf.code}» некоректний.` });
    }
    if (codes.has(shelf.code)) {
      issues.push({ target, message: `Код стелажа ${shelf.code} повторюється.` });
    }
    codes.add(shelf.code);
    const error = checkShelfRect({ ...d, shelves: valid }, shelf);
    if (error) {
      issues.push({ target, message: `Стелаж ${shelf.code}: ${error}` });
    } else {
      valid.push(shelf);
    }
  });

  const occupied = shelfOccupancy(d);
  if (!d.entrance) {
    issues.push({ message: "Не вказано вхід до складу." });
  } else if (!isFreeCell(d, occupied, d.entrance.x, d.entrance.y)) {
    issues.push({ target: { kind: "entrance" }, message: "Вхід має бути на прохідній клітинці (підлога, коридор, двері) поза стелажами." });
  }

  // storage places
  const positioned = new Set<string>();
  d.shelves.forEach((shelf) => {
    const positions = new Set<string>();
    const shelfRoom = roomNumberOfKey(d, shelfRoomKey(d, shelf));
    shelf.storagePlaces.forEach((slot) => {
      const code = slot.storagePlaceCode;
      const target: IssueTarget = { kind: "shelf", code: shelf.code, x: slot.x, y: slot.y };
      const place = ctx.places.get(code);
      if (!place) {
        issues.push({ target, message: `Місце ${code} (стелаж ${shelf.code}) не знайдено серед активних місць складу.` });
      } else if (shelfRoom && place.roomNumber !== shelfRoom) {
        issues.push({ target, message: `Місце ${code} належить кімнаті ${place.roomNumber}, а стелаж ${shelf.code} стоїть у кімнаті ${shelfRoom}.` });
      }
      if (positioned.has(code)) {
        issues.push({ target, message: `Місце ${code} розміщене більше одного разу.` });
      }
      positioned.add(code);
      if (!rectContains(shelf, slot.x, slot.y)) {
        issues.push({ target, message: `Місце ${code} знаходиться поза стелажем ${shelf.code}.` });
        return;
      }
      if (!Number.isInteger(slot.level) || slot.level < 0 || slot.level > MAX_SHELF_LEVEL) {
        issues.push({ target, message: `Рівень місця ${code} має бути від 0 до ${MAX_SHELF_LEVEL}.` });
      }
      const position = `${slot.x}:${slot.y}:${slot.level}`;
      if (positions.has(position)) {
        issues.push({ target, message: `На стелажі ${shelf.code} комірка (${slot.x}, ${slot.y}) рівень ${slot.level} зайнята кількома місцями.` });
      }
      positions.add(position);
      const { x, y } = slot;
      const accessible =
        isFreeCell(d, occupied, x - 1, y) || isFreeCell(d, occupied, x + 1, y) ||
        isFreeCell(d, occupied, x, y - 1) || isFreeCell(d, occupied, x, y + 1);
      if (!accessible) {
        issues.push({ target, message: `Місце ${code} (${x}, ${y}) недоступне: поруч немає вільної прохідної клітинки.` });
      }
    });
  });
  return issues;
}

/** Problems per beacon (same order as `beacons`). Mirrors backend beacon validation. */
export function validateBeacons(beacons: NavNodeData[], d: FloorplanDraft, ctx: ValidationContext): string[][] {
  const occupied = shelfOccupancy(d);
  const slots = slotIndex(d);
  const codes = new Map<string, number>();
  const beaconIds = new Map<string, number>();
  const places = new Map<string, number>();
  beacons.forEach((b) => {
    codes.set(b.code.trim(), (codes.get(b.code.trim()) ?? 0) + 1);
    const id = b.beaconId?.trim();
    if (id) beaconIds.set(id, (beaconIds.get(id) ?? 0) + 1);
    if (b.type === "TARGET" && b.storagePlaceCode) {
      places.set(b.storagePlaceCode, (places.get(b.storagePlaceCode) ?? 0) + 1);
    }
  });

  return beacons.map((b) => {
    const problems: string[] = [];
    const code = b.code.trim();
    if (!code || code.length > MAX_BEACON_CODE_LENGTH) {
      problems.push(`Код маяка має містити 1–${MAX_BEACON_CODE_LENGTH} символи.`);
    } else if ((codes.get(code) ?? 0) > 1) {
      problems.push(`Код ${code} використовують кілька маяків.`);
    }
    const id = b.beaconId?.trim();
    if (id && id.length > MAX_BEACON_ID_LENGTH) {
      problems.push(`Beacon ID має містити не більше ${MAX_BEACON_ID_LENGTH} символів.`);
    } else if (id && (beaconIds.get(id) ?? 0) > 1) {
      problems.push(`Beacon ID ${id} використовують кілька маяків.`);
    }
    if (b.type === "ROUTING") {
      if (b.storagePlaceCode) problems.push("ROUTING-маяк не може бути привʼязаний до місця зберігання.");
      const inside = Number.isFinite(b.x) && Number.isFinite(b.y) && b.x >= 0 && b.y >= 0 && b.x < d.width && b.y < d.height;
      if (!inside) {
        problems.push(`Розташування (${b.x}, ${b.y}) поза межами плану.`);
      } else if (!isFreeCell(d, occupied, Math.floor(b.x), Math.floor(b.y))) {
        problems.push("ROUTING-маяк має стояти на прохідній клітинці поза стелажами.");
      }
    } else if (b.type === "TARGET") {
      const placeCode = b.storagePlaceCode;
      if (!placeCode) {
        problems.push("TARGET-маяк не привʼязаний до місця зберігання.");
      } else if (!ctx.places.has(placeCode)) {
        problems.push(`Місце ${placeCode} не знайдено серед активних місць складу.`);
      } else {
        if ((places.get(placeCode) ?? 0) > 1) problems.push(`Місце ${placeCode} привʼязане до кількох TARGET-маяків.`);
        if (!slots.has(placeCode)) problems.push(`Місце ${placeCode} не розміщене на жодному стелажі плану.`);
      }
    } else {
      problems.push("Тип маяка має бути TARGET або ROUTING.");
    }
    return problems;
  });
}

/** Beacon payload: trimmed codes/ids; TARGET coordinates follow the storage place cell (as the backend derives). */
export function beaconsToPayload(beacons: NavNodeData[], d: FloorplanDraft): NavNodeData[] {
  const slots = slotIndex(d);
  return beacons.map((b) => {
    const position = beaconPosition(b, slots);
    return {
      code: b.code.trim(),
      type: b.type,
      x: position.x,
      y: position.y,
      beaconId: b.beaconId?.trim() || null,
      storagePlaceCode: b.type === "TARGET" ? b.storagePlaceCode : null,
    };
  });
}


