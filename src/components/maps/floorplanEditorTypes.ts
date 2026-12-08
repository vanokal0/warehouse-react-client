import { GridCellData, NavNodeData, RoomData, StoragePlaceData } from "../../typing";
import { FloorplanDraft, SlotRef } from "../../utils/floorplanDraft";

/** One undoable state of the editor: floorplan + beacon configuration. */
export type Snapshot = { draft: FloorplanDraft; beacons: NavNodeData[] };

export type EditFn = (update: (snapshot: Snapshot) => Snapshot) => void;

export type FloorplanSelection =
  | { kind: "shelf"; code: string; cell?: GridCellData }
  | { kind: "beacon"; code: string }
  | { kind: "room"; key: string }
  | { kind: "cell"; x: number; y: number }
  | { kind: "entrance" }
  | null;

export type EditorMessage = { kind: "error" | "success" | "info" | "warning"; text: string };

/** What side panels need from the editor. */
export type EditorApi = {
  warehouseNumber: string;
  snapshot: Snapshot;
  edit: EditFn;
  selection: FloorplanSelection;
  select: (selection: FloorplanSelection) => void;
  notify: (message: EditorMessage) => void;
  /** WMS rooms of the warehouse. */
  wmsRooms: RoomData[];
  /** Active storage places of the warehouse by code. */
  places: Map<string, StoragePlaceData>;
  /** Storage places positioned on shelves of the current draft. */
  slots: Map<string, SlotRef>;
  /** Problems by beacon code. */
  beaconProblems: Map<string, string[]>;
  /** Codes of beacons that already exist on the server (identity is kept, code is read-only). */
  savedBeaconCodes: Set<string>;
  roomColor: (key: string) => string;
  activeRoomKey: string | null;
  activateRoom: (key: string) => void;
  removeShelf: (code: string) => void;
  removeBeacon: (code: string) => void;
  onPlaceCreated: (place: StoragePlaceData) => void;
};

export const ROOM_COLORS = [
  "#5b8def",
  "#3fae8c",
  "#e2a33b",
  "#b06ad0",
  "#e0605d",
  "#2fa7c4",
  "#8d9b3a",
  "#d76fa0",
  "#7a7fe0",
  "#c9814b",
];

export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "Невідома помилка.";

/** Snapshot updaters that keep the snapshot identity when nothing changed (no empty undo steps). */
export const onDraft =
  (fn: (draft: FloorplanDraft) => FloorplanDraft) =>
  (s: Snapshot): Snapshot => {
    const draft = fn(s.draft);
    return draft === s.draft ? s : { ...s, draft };
  };

export const onBeacons =
  (fn: (beacons: NavNodeData[]) => NavNodeData[]) =>
  (s: Snapshot): Snapshot => {
    const beacons = fn(s.beacons);
    return beacons === s.beacons ? s : { ...s, beacons };
  };



