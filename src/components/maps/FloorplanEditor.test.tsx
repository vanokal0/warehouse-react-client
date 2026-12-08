import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import FloorplanEditor from "./FloorplanEditor";
import { BeaconConfigData, FloorplanData, NavNodeData, StoragePlaceData } from "../../typing";
import { makeRoom } from "../../test/fixtures";

const API = "http://test.local/api";
const FLOORPLAN = `${API}/warehouses/W1/floorplan`;
const BEACONS = `${API}/warehouses/W1/beacons`;
const PLACES = `${API}/rooms/R1/storage-places`;

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const notFound = () => jsonResponse({ status: 404, detail: "Not found" }, 404);

const PLACE: StoragePlaceData = { code: "A-01", roomNumber: "R1", warehouseNumber: "W1", nodeCode: null };

/** 8×6 building, room R1 on the whole floor, shelf S1 with A-01 at (2,2). */
const FLOORPLAN_DOC: FloorplanData = {
  warehouseNumber: "W1",
  version: 4,
  width: 8,
  height: 6,
  tiles: ["WWWWWWWW", "WFFFFFFW", "WFFFFFFW", "WFFFFFFW", "WFFFFFFW", "WWWWDWWW"],
  roomCells: ["........", ".AAAAAA.", ".AAAAAA.", ".AAAAAA.", ".AAAAAA.", "........"],
  rooms: [{ key: "A", roomNumber: "R1" }],
  entrance: { x: 4, y: 5 },
  shelves: [
    {
      code: "S1",
      roomNumber: "R1",
      x: 2,
      y: 2,
      width: 2,
      height: 1,
      storagePlaces: [{ storagePlaceCode: "A-01", x: 2, y: 2, level: 0 }],
    },
  ],
};

const target: NavNodeData = { code: "T1", type: "TARGET", x: 2.5, y: 2.5, beaconId: null, storagePlaceCode: "A-01" };
const wallBeacon: NavNodeData = { code: "R9", type: "ROUTING", x: 0.5, y: 0.5, beaconId: null, storagePlaceCode: null };

type Handler = (url: string, init?: RequestInit) => Response | undefined;

const stubFetch = (handler: Handler) => {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const response = handler(url, init);
    if (!response) throw new Error(`Unexpected request ${init?.method ?? "GET"} ${url}`);
    return response;
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

const puts = (fetchMock: ReturnType<typeof stubFetch>) =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method === "PUT")
    .map(([url, init]) => ({ url, body: JSON.parse(init!.body as string) }));

const renderEditor = () => render(<FloorplanEditor warehouseNumber="W1" rooms={[makeRoom({ number: "R1", warehouseNumber: "W1" })]} />);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("FloorplanEditor", () => {
  it("starts a blank plan when the warehouse has no map and saves it with an empty beacon set", async () => {
    let saved: FloorplanData | null = null;
    const fetchMock = stubFetch((url, init) => {
      if (url === FLOORPLAN && init?.method === "PUT") {
        saved = { ...JSON.parse(init.body as string), version: 0 };
        return jsonResponse(saved);
      }
      if (url === FLOORPLAN) return notFound();
      if (url === PLACES) return jsonResponse([PLACE]);
      if (url === BEACONS) return jsonResponse({ version: 0, beacons: [] } satisfies BeaconConfigData);
    });

    renderEditor();

    expect(await screen.findByText(/План складу ще не створено/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("Ще не збережено")).toBeInTheDocument();
    expect(screen.getByText("Без проблем")).toBeInTheDocument();
    // A missing floorplan means "no map": the beacon configuration is not read and no other map endpoint is used.
    expect(fetchMock.mock.calls.map(([url]) => url).sort()).toEqual([FLOORPLAN, PLACES].sort());

    await userEvent.click(screen.getByRole("button", { name: "Зберегти план" }));

    expect(await screen.findByText("План складу збережено (версія 0).")).toBeInTheDocument();
    const [put] = puts(fetchMock);
    expect(put.url).toBe(FLOORPLAN);
    expect(put.body).toMatchObject({ version: null, width: 20, height: 20, rooms: [], shelves: [], beacons: [] });
    expect(screen.getByText("Версія 0")).toBeInTheDocument();
    expect(screen.queryByText(/План складу ще не створено/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Зберегти план" })).toBeDisabled();
  });

  it("does not open an existing floorplan without its beacon configuration (no silent empty beacon set)", async () => {
    let beaconsAvailable = false;
    const fetchMock = stubFetch((url) => {
      if (url === FLOORPLAN) return jsonResponse(FLOORPLAN_DOC);
      if (url === BEACONS) return beaconsAvailable ? jsonResponse({ version: 4, beacons: [target] }) : notFound();
      if (url === PLACES) return jsonResponse([PLACE]);
    });

    renderEditor();

    expect(await screen.findByRole("alert")).toHaveTextContent("Не вдалося отримати конфігурацію маяків");
    expect(screen.queryByRole("button", { name: "Зберегти план" })).not.toBeInTheDocument();
    expect(puts(fetchMock)).toEqual([]);

    beaconsAvailable = true;
    await userEvent.click(screen.getByRole("button", { name: "Спробувати ще" }));
    expect(await screen.findByText("Версія 4")).toBeInTheDocument();
    expect(screen.getByText("T1")).toBeInTheDocument(); // beacon label on the canvas
  });

  it("loads a floorplan with beacons, blocks saving on problems and saves after they are resolved", async () => {
    const fetchMock = stubFetch((url, init) => {
      if (url === FLOORPLAN && init?.method === "PUT") return jsonResponse({ ...FLOORPLAN_DOC, version: 5 });
      if (url === FLOORPLAN) return jsonResponse(FLOORPLAN_DOC);
      if (url === BEACONS) {
        const beacons = fetchMock.mock.calls.some(([, i]) => i?.method === "PUT") ? [target] : [target, wallBeacon];
        return jsonResponse({ version: puts(fetchMock).length ? 5 : 4, beacons });
      }
      if (url === PLACES) return jsonResponse([PLACE]);
    });

    renderEditor();

    expect(await screen.findByText("Версія 4")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Проблем: 1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Зберегти план" })).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: "Маяки" }));
    await userEvent.click(screen.getByRole("button", { name: "Видалити маяк R9" }));

    expect(screen.getByText("Без проблем")).toBeInTheDocument();
    expect(screen.getByText(/Є незбережені зміни/)).toBeInTheDocument();

    // Undo restores the beacon, redo removes it again.
    await userEvent.click(screen.getByRole("button", { name: "Скасувати дію" }));
    expect(screen.getByRole("button", { name: "Маяк R9" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Повторити дію" }));
    expect(screen.queryByRole("button", { name: "Маяк R9" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Зберегти план" }));

    expect(await screen.findByText("План складу збережено (версія 5).")).toBeInTheDocument();
    const [put] = puts(fetchMock);
    expect(put.body.version).toBe(4);
    expect(put.body.beacons).toEqual([target]);
    expect(put.body.shelves[0]).not.toHaveProperty("roomNumber");
    expect(screen.queryByText(/Є незбережені зміни/)).not.toBeInTheDocument();
  });

  it("shows the backend detail when the save conflicts", async () => {
    stubFetch((url, init) => {
      if (url === FLOORPLAN && init?.method === "PUT") {
        return jsonResponse({ status: 409, detail: "Map version is stale." }, 409);
      }
      if (url === FLOORPLAN) return jsonResponse(FLOORPLAN_DOC);
      if (url === BEACONS) return jsonResponse({ version: 4, beacons: [target] });
      if (url === PLACES) return jsonResponse([PLACE]);
    });

    renderEditor();
    await screen.findByText("Версія 4");

    // Make a change so that saving becomes possible.
    await userEvent.click(screen.getByRole("button", { name: "Кімнати" }));
    await userEvent.click(screen.getByRole("button", { name: "Гумка розмітки" }));
    const svg = screen.getByRole("img", { name: "План складу" });
    vi.spyOn(svg, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 160, height: 120 } as DOMRect);
    fireEvent.mouseDown(svg, { clientX: 110, clientY: 90, button: 0 }); // cell (5, 4)
    fireEvent.mouseUp(svg, { clientX: 110, clientY: 90 });
    expect(screen.getByText(/Є незбережені зміни/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Зберегти план" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Map version is stale.");
  });

  it("places ROUTING beacons on walkable cells only", async () => {
    stubFetch((url) => {
      if (url === FLOORPLAN) return jsonResponse(FLOORPLAN_DOC);
      if (url === BEACONS) return jsonResponse({ version: 4, beacons: [target] });
      if (url === PLACES) return jsonResponse([PLACE]);
    });

    renderEditor();
    await screen.findByText("Версія 4");
    await userEvent.click(screen.getByRole("button", { name: "Маяки" }));
    await userEvent.click(screen.getByRole("button", { name: "Додати ROUTING" }));

    const svg = screen.getByRole("img", { name: "План складу" });
    vi.spyOn(svg, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 160, height: 120 } as DOMRect);
    const clickCell = (x: number, y: number) => {
      fireEvent.mouseDown(svg, { clientX: x * 20 + 10, clientY: y * 20 + 10, button: 0 });
      fireEvent.mouseUp(svg, { clientX: x * 20 + 10, clientY: y * 20 + 10 });
    };

    clickCell(0, 0); // wall
    expect(screen.getByRole("alert")).toHaveTextContent("ROUTING-маяк має стояти на прохідній клітинці");
    clickCell(2, 2); // shelf
    expect(screen.queryByRole("button", { name: "Маяк R1" })).not.toBeInTheDocument();

    clickCell(5, 3);
    expect(screen.getByRole("button", { name: "Маяк R1" })).toBeInTheDocument();
    expect(screen.getByText("(5.5; 3.5)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Зберегти план" })).toBeEnabled();
  });

  it("shows a retry when loading fails", async () => {
    let fail = true;
    stubFetch((url) => {
      if (fail) return jsonResponse({ status: 500, detail: "Boom" }, 500);
      if (url === FLOORPLAN) return jsonResponse(FLOORPLAN_DOC);
      if (url === BEACONS) return jsonResponse({ version: 4, beacons: [] });
      if (url === PLACES) return jsonResponse([PLACE]);
    });

    renderEditor();
    expect(await screen.findByRole("alert")).toHaveTextContent("Boom");

    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Спробувати ще" }));
    await waitFor(() => expect(screen.getByText("Версія 4")).toBeInTheDocument());
  });
});


