import { describe, expect, it } from "vitest";
import { spotShipmentSources } from "./spotShipmentSources";
import { SpotTaskData } from "../typing";

const task = (overrides: Partial<SpotTaskData>): SpotTaskData => ({
  taskNumber: "ST-1",
  type: "PLACEMENT",
  status: "COMPLETED",
  warehouseNumber: "W1",
  orderNumber: "ORD-1",
  product: "Cola",
  quantity: 5,
  orderedQuantity: 10,
  roomNumber: "R1",
  storagePlaceCode: "A-01",
  targetNodeCode: "T1",
  sourcePlacementNumber: null,
  lotBookingNumber: "LB1",
  lotNumber: "L1",
  assignedEmployeeId: 1,
  assignedEmployeeName: "John Doe",
  createdAt: "2026-12-04T10:00:00Z",
  startedAt: null,
  completedAt: null,
  placementNumber: "PL-1",
  shipmentNumber: null,
  version: 2,
  ...overrides,
});

describe("spotShipmentSources", () => {
  it("lists only completed placements at a mapped place and subtracts shipment tasks from the batch", () => {
    const sources = spotShipmentSources([
      task({}),
      task({ taskNumber: "ST-2", status: "IN_PROGRESS", placementNumber: null, storagePlaceCode: null }),
      task({ taskNumber: "ST-3", placementNumber: "PL-3", targetNodeCode: null }),
      task({ taskNumber: "ST-4", type: "SHIPMENT", status: "PENDING", quantity: 1, sourcePlacementNumber: "PL-1", placementNumber: null }),
      task({ taskNumber: "ST-5", type: "SHIPMENT", quantity: 2, sourcePlacementNumber: "PL-1", placementNumber: null, shipmentNumber: "SH-5" }),
      // completed shipment whose legacy shipment was deleted no longer consumes the batch
      task({ taskNumber: "ST-6", type: "SHIPMENT", quantity: 4, sourcePlacementNumber: "PL-1", placementNumber: null }),
    ]);

    expect(sources).toEqual([
      {
        placementNumber: "PL-1",
        placedQuantity: 5,
        available: 2,
        roomNumber: "R1",
        storagePlaceCode: "A-01",
        targetNodeCode: "T1",
      },
    ]);
  });
});

