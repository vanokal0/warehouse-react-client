import {
  SpotGuestAccess,
  SpotPlacementTaskCreate,
  SpotShipmentTaskCreate,
  SpotTaskData,
  SpotTaskStatus,
  SpotTaskType,
} from "../typing";
import { jsonInit, requestJson, requestProblemJson as request } from "./http";

const enc = encodeURIComponent;

export type SpotTaskFilter = {
  warehouseNumber?: string;
  status?: SpotTaskStatus;
  type?: SpotTaskType;
  employeeId?: number;
};

export function listSpotTasks(filter: SpotTaskFilter): Promise<SpotTaskData[]> {
  const params = new URLSearchParams();
  Object.entries(filter).forEach(([key, value]) => {
    if (value !== undefined && value !== null) params.set(key, String(value));
  });
  return request<SpotTaskData[]>(`/spot-tasks?${params.toString()}`);
}

export function fetchSpotTask(taskNumber: string): Promise<SpotTaskData> {
  return request<SpotTaskData>(`/spot-tasks/${enc(taskNumber)}`);
}

export function createSpotTask(
  body: SpotPlacementTaskCreate | SpotShipmentTaskCreate
): Promise<SpotTaskData> {
  return request<SpotTaskData>("/spot-tasks", jsonInit("POST", body));
}

/** Idempotent for the same employee on their IN_PROGRESS task. */
export function startSpotTask(taskNumber: string, employeeId: number): Promise<SpotTaskData> {
  return request<SpotTaskData>(
    `/spot-tasks/${enc(taskNumber)}/start`,
    jsonInit("POST", { employeeId })
  );
}

/**
 * Delegates (or re-issues) guest access. The response carries the plaintext token once: keep it in component memory
 * only — never log it or persist it.
 */
export function delegateSpotTaskToGuest(
  taskNumber: string,
  body: { employeeId: number; guestName: string; ttlMinutes?: number }
): Promise<SpotGuestAccess> {
  return request<SpotGuestAccess>(
    `/spot-tasks/${enc(taskNumber)}/guest-access`,
    { ...jsonInit("POST", body), cache: "no-store" }
  );
}

/** Withdraws a PENDING guest delegation; the task returns to the employee pool. */
export function revokeSpotTaskGuestAccess(taskNumber: string, employeeId: number): Promise<SpotTaskData> {
  return request<SpotTaskData>(
    `/spot-tasks/${enc(taskNumber)}/guest-access?employeeId=${employeeId}`,
    { method: "DELETE" }
  );
}

/** Legacy endpoint used by the placement/shipment forms: booking numbers of a warehouse. */
export function fetchWarehouseBookingNumbers(warehouseNumber: string): Promise<string[]> {
  return requestJson<string[]>(
    `/lot-bookings/warehouse?warehouseNumber=${enc(warehouseNumber)}`
  );
}

