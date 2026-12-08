import { describe, expect, it } from "vitest";
import { NavNodeData, StoragePlaceData } from "../typing";
import {
  addRoom,
  addShelf,
  addSlot,
  addTargetBeacon,
  beaconPosition,
  beaconsToPayload,
  checkShelfRect,
  createBlankDraft,
  draftFromFloorplan,
  draftToFloorplan,
  FloorplanDraft,
  lineCells,
  NO_ROOM,
  outlineCells,
  paintRoomCells,
  paintTiles,
  rectCells,
  rectFromCorners,
  removeRoom,
  renameShelf,
  resizeDraft,
  slotIndex,
  structureIssues,
  updateShelfGeometry,
  validateBeacons,
  validateFloorplan,
  ValidationContext,
} from "./floorplanDraft";

const place = (code: string, roomNumber = "R1"): StoragePlaceData => ({
  code,
  roomNumber,
  warehouseNumber: "W1",
  nodeCode: null,
});

const ctxOf = (places: StoragePlaceData[] = [place("A-01")], rooms = ["R1", "R2"]): ValidationContext => ({
  roomNumbers: new Set(rooms),
  places: new Map(places.map((p) => [p.code, p])),
});

/** 8×6 building, room R1 marked on the whole floor. */
function roomDraft(): FloorplanDraft {
  const added = addRoom(createBlankDraft(8, 6), "R1");
  if (!added.ok) throw new Error(added.error);
  return paintRoomCells(added.draft, rectCells({ x: 1, y: 1, width: 6, height: 4 }), added.key);
}

/** roomDraft + shelf S1 (2×1 at 2,2) with A-01 at (2,2). */
function shelfDraft(): FloorplanDraft {
  const shelf = addShelf(roomDraft(), { x: 2, y: 2, width: 2, height: 1 });
  if (!shelf.ok) throw new Error(shelf.error);
  const slot = addSlot(shelf.draft, shelf.code, { storagePlaceCode: "a-01", x: 2, y: 2, level: 0 });
  if (!slot.ok) throw new Error(slot.error);
  return slot.draft;
}

describe("geometry helpers", () => {
  it("builds rectangles, outlines and continuous lines", () => {
    const r = rectFromCorners({ x: 3, y: 4 }, { x: 1, y: 2 });
    expect(r).toEqual({ x: 1, y: 2, width: 3, height: 3 });
    expect(rectCells(r)).toHaveLength(9);
    expect(outlineCells(r)).toHaveLength(8);
    expect(lineCells({ x: 0, y: 0 }, { x: 3, y: 1 })).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 1 },
      { x: 3, y: 1 },
    ]);
  });
});

describe("createBlankDraft", () => {
  it("creates a structurally valid building with an entrance door", () => {
    const d = createBlankDraft(6, 4);
    expect(d.tiles).toEqual(["WWWWWW", "WFFFFW", "WFFFFW", "WWWDWW"]);
    expect(d.entrance).toEqual({ x: 3, y: 3 });
    expect(d.roomCells.every((row) => row === "......")).toBe(true);
    expect(structureIssues(d)).toEqual([]);
    expect(validateFloorplan(d, ctxOf([]))).toEqual([]);
  });

  it("clamps the size to 1–500", () => {
    const d = createBlankDraft(0, 9999);
    expect(d.width).toBe(1);
    expect(d.height).toBe(500);
  });
});

describe("conversion", () => {
  it("round-trips a floorplan document", () => {
    const d = shelfDraft();
    const fp = draftToFloorplan(d, 7);
    expect(fp.version).toBe(7);
    expect(draftFromFloorplan({ ...fp, shelves: fp.shelves.map((s) => ({ ...s, roomNumber: "R1" })) })).toEqual(d);
  });
});

describe("painting", () => {
  it("returns the same draft when nothing changes", () => {
    const d = createBlankDraft(6, 4);
    expect(paintTiles(d, [{ x: 1, y: 1 }], "F")).toBe(d);
    expect(paintRoomCells(d, [{ x: 0, y: 0 }], "A")).toBe(d); // walls cannot be room cells
  });

  it("clears room marking when floor is repainted and protects shelf cells", () => {
    const d = shelfDraft();
    const corridor = paintTiles(d, [{ x: 5, y: 3 }, { x: 2, y: 2 }], "C");
    expect(corridor.tiles[3][5]).toBe("C");
    expect(corridor.roomCells[3][5]).toBe(NO_ROOM);
    expect(corridor.tiles[2][2]).toBe("F"); // under shelf S1
  });

  it("resizes at the right/bottom edge and drops an entrance outside", () => {
    const d = createBlankDraft(6, 4);
    const smaller = resizeDraft(d, 4, 3);
    expect(smaller.tiles).toEqual(["WWWW", "WFFF", "WFFF"]);
    expect(smaller.entrance).toBeNull();
    expect(resizeDraft(d, 7, 4).tiles[0]).toBe("WWWWWW.");
  });
});

describe("rooms", () => {
  it("adds unique rooms and removes them with their shelves", () => {
    const d = shelfDraft();
    expect(addRoom(d, "R1")).toEqual({ ok: false, error: "Кімната R1 вже є на плані." });
    const removed = removeRoom(d, d.rooms[0].key);
    expect(removed.rooms).toEqual([]);
    expect(removed.shelves).toEqual([]);
    expect(removed.roomCells.every((row) => !row.includes(d.rooms[0].key))).toBe(true);
  });
});

describe("shelves and slots", () => {
  it("requires shelves on the floor of one room without overlaps", () => {
    const d = shelfDraft();
    expect(checkShelfRect(d, { x: 0, y: 0, width: 2, height: 2 })).toMatch(/підлозі однієї/);
    expect(checkShelfRect(d, { x: 3, y: 2, width: 2, height: 1 })).toMatch(/перекриває стелаж S1/);
    expect(checkShelfRect(d, { x: 2, y: 2, width: 2, height: 1 }, "S1")).toBeNull();
    expect(addShelf(d, { x: 5, y: 1, width: 1, height: 2 })).toMatchObject({ ok: true, code: "S2" });
  });

  it("normalizes and validates shelf codes", () => {
    const d = shelfDraft();
    expect(renameShelf(d, "S1", " rack-1 ")).toMatchObject({ ok: true, code: "RACK-1" });
    expect(renameShelf(d, "S1", "bad code").ok).toBe(false);
  });

  it("assigns storage places to free shelf cells and levels", () => {
    const d = shelfDraft();
    expect(slotIndex(d).get("A-01")?.shelf.code).toBe("S1");
    expect(addSlot(d, "S1", { storagePlaceCode: "A-01", x: 3, y: 2, level: 0 }).ok).toBe(false);
    expect(addSlot(d, "S1", { storagePlaceCode: "A-02", x: 2, y: 2, level: 0 }).ok).toBe(false);
    expect(addSlot(d, "S1", { storagePlaceCode: "A-02", x: 2, y: 2, level: 1 }).ok).toBe(true);
    expect(addSlot(d, "S1", { storagePlaceCode: "A-02", x: 4, y: 2, level: 0 }).ok).toBe(false);
  });

  it("moves storage places together with the shelf", () => {
    const moved = updateShelfGeometry(shelfDraft(), "S1", { x: 3, y: 3, width: 2, height: 1 });
    expect(moved.shelves[0].storagePlaces[0]).toMatchObject({ x: 3, y: 3 });
  });
});

describe("validateFloorplan", () => {
  it("accepts a complete plan", () => {
    expect(validateFloorplan(shelfDraft(), ctxOf())).toEqual([]);
  });

  it("reports structure, room, entrance and storage place problems", () => {
    const d = shelfDraft();
    const broken: FloorplanDraft = {
      ...paintTiles(d, [{ x: 0, y: 2 }], "F"),
      rooms: [...d.rooms, { key: "Z", roomNumber: "R9" }],
      entrance: null,
    };
    const messages = validateFloorplan(broken, ctxOf([place("A-01", "R2")])).map((i) => i.message);
    expect(messages).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/межує із зовнішнім простором/),
        "Кімнату R9 не знайдено серед активних кімнат складу.",
        "Кімната R9 не має жодної розміченої клітинки.",
        "Не вказано вхід до складу.",
        "Місце A-01 належить кімнаті R2, а стелаж S1 стоїть у кімнаті R1.",
      ])
    );
  });

  it("requires an accessible side for storage places", () => {
    const d = shelfDraft();
    // Surround the slot cell (2,2) by another shelf and walls.
    const blocked = paintTiles(d, [{ x: 2, y: 1 }, { x: 2, y: 3 }, { x: 1, y: 2 }], "I");
    const messages = validateFloorplan(blocked, ctxOf()).map((i) => i.message);
    expect(messages.some((m) => m.includes("Місце A-01 (2, 2) недоступне"))).toBe(true);
  });
});

describe("beacons", () => {
  const routing = (code: string, x: number, y: number, beaconId: string | null = null): NavNodeData => ({
    code,
    type: "ROUTING",
    x,
    y,
    beaconId,
    storagePlaceCode: null,
  });

  it("derives TARGET positions from their storage place slot", () => {
    const d = shelfDraft();
    const { beacons, code } = addTargetBeacon([], "A-01", { x: 0, y: 0 });
    expect(code).toBe("T1");
    expect(beaconPosition(beacons[0], slotIndex(d))).toEqual({ x: 2.5, y: 2.5, derived: true });
    expect(beaconsToPayload(beacons, d)[0]).toMatchObject({ x: 2.5, y: 2.5, storagePlaceCode: "A-01" });
  });

  it("validates codes, ids, positions and place links", () => {
    const d = shelfDraft();
    const beacons: NavNodeData[] = [
      routing("R1", 1.5, 1.5, "B1"),
      routing("R2", 0.5, 0.5, "B1"), // on a wall, duplicate id
      routing("R3", 2.5, 2.5), // under a shelf
      { code: "T1", type: "TARGET", x: 0, y: 0, beaconId: null, storagePlaceCode: "A-01" },
      { code: "T2", type: "TARGET", x: 0, y: 0, beaconId: null, storagePlaceCode: null },
      { code: "T3", type: "TARGET", x: 0, y: 0, beaconId: null, storagePlaceCode: "A-01" },
    ];
    const problems = validateBeacons(beacons, d, ctxOf());
    expect(problems[0]).toEqual(["Beacon ID B1 використовують кілька маяків."]);
    expect(problems[1]).toContain("ROUTING-маяк має стояти на прохідній клітинці поза стелажами.");
    expect(problems[2]).toEqual(["ROUTING-маяк має стояти на прохідній клітинці поза стелажами."]);
    expect(problems[3]).toEqual(["Місце A-01 привʼязане до кількох TARGET-маяків."]);
    expect(problems[4]).toEqual(["TARGET-маяк не привʼязаний до місця зберігання."]);
  });

  it("accepts a valid beacon set", () => {
    const d = shelfDraft();
    const { beacons } = addTargetBeacon([routing("R1", 1.5, 1.5)], "A-01", { x: 2.5, y: 2.5 });
    expect(validateBeacons(beacons, d, ctxOf()).every((p) => p.length === 0)).toBe(true);
  });
});

