import { BeaconConfigData, FloorplanData, NavNodeData, StoragePlaceData } from "../typing";
import { HttpError, jsonInit, requestProblemJson as request } from "./http";

/*
 * Warehouse map API. The grid floorplan is the only map model: a warehouse either has a floorplan (+ beacon
 * configuration) or no map at all (404 on every read; the map is created by the first `PUT /floorplan`).
 */

const enc = encodeURIComponent;

async function orNullOn404<T>(promise: Promise<T>): Promise<T | null> {
  try {
    return await promise;
  } catch (error) {
    if (error instanceof HttpError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

/** Floorplan document; `null` when the warehouse has no map yet (404). */
export function fetchFloorplan(warehouseNumber: string): Promise<FloorplanData | null> {
  return orNullOn404(request<FloorplanData>(`/warehouses/${enc(warehouseNumber)}/floorplan`));
}

/**
 * Creates or fully replaces the floorplan. `version` must equal the current map version; it is `null` when
 * creating the map (a stale `null` against an existing map is rejected with 409). When `beacons` is given it
 * atomically replaces the beacon set in the same save.
 */
export function saveFloorplan(
  warehouseNumber: string,
  floorplan: FloorplanData,
  beacons?: NavNodeData[]
): Promise<FloorplanData> {
  const payload: FloorplanData = {
    version: floorplan.version,
    width: floorplan.width,
    height: floorplan.height,
    tiles: floorplan.tiles,
    roomCells: floorplan.roomCells,
    rooms: floorplan.rooms,
    entrance: floorplan.entrance,
    shelves: floorplan.shelves.map((shelf) => ({
      code: shelf.code,
      x: shelf.x,
      y: shelf.y,
      width: shelf.width,
      height: shelf.height,
      storagePlaces: shelf.storagePlaces,
    })),
  };
  if (beacons) {
    payload.beacons = beacons;
  }
  return request<FloorplanData>(
    `/warehouses/${enc(warehouseNumber)}/floorplan`,
    jsonInit("PUT", payload)
  );
}

/** Beacon configuration of the floorplan; `null` when the warehouse has no map (404). */
export function fetchBeacons(warehouseNumber: string): Promise<BeaconConfigData | null> {
  return orNullOn404(request<BeaconConfigData>(`/warehouses/${enc(warehouseNumber)}/beacons`));
}

/** Replaces the beacon set (upsert by code, missing beacons are deleted). */
export function saveBeacons(
  warehouseNumber: string,
  version: number,
  beacons: NavNodeData[]
): Promise<BeaconConfigData> {
  return request<BeaconConfigData>(
    `/warehouses/${enc(warehouseNumber)}/beacons`,
    jsonInit("PUT", { version, beacons })
  );
}

export function fetchRoomStoragePlaces(roomNumber: string): Promise<StoragePlaceData[]> {
  return request<StoragePlaceData[]>(`/rooms/${enc(roomNumber)}/storage-places`);
}

export function createStoragePlace(
  roomNumber: string,
  code: string
): Promise<StoragePlaceData> {
  return request<StoragePlaceData>(
    `/rooms/${enc(roomNumber)}/storage-places`,
    jsonInit("POST", { code })
  );
}

