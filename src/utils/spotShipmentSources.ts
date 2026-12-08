import { SpotTaskData } from "../typing";

/** Stock batch at a mapped storage place, usable as a SpotPointer SHIPMENT source. */
export type SpotShipmentSource = {
  placementNumber: string;
  placedQuantity: number;
  /** Placed minus quantity of SHIPMENT tasks (open, or completed with a shipment) from this batch. */
  available: number;
  roomNumber: string;
  storagePlaceCode: string;
  targetNodeCode: string;
};

/**
 * Only stock placed through SpotPointer has a storage place (legacy placements have none and their DTO does not
 * expose it), so candidates are COMPLETED PLACEMENT tasks of the order line whose place is linked to a TARGET node.
 * The backend stays authoritative (it re-checks the mapping and on-hand stock and answers 409 otherwise).
 */
export function spotShipmentSources(lineTasks: SpotTaskData[]): SpotShipmentSource[] {
  const reserved = new Map<string, number>();
  lineTasks
    .filter(
      (t) =>
        t.type === "SHIPMENT" &&
        t.sourcePlacementNumber &&
        (t.status !== "COMPLETED" || t.shipmentNumber)
    )
    .forEach((t) =>
      reserved.set(t.sourcePlacementNumber!, (reserved.get(t.sourcePlacementNumber!) ?? 0) + t.quantity)
    );

  return lineTasks
    .filter(
      (t) =>
        t.type === "PLACEMENT" &&
        t.status === "COMPLETED" &&
        t.placementNumber &&
        t.storagePlaceCode &&
        t.targetNodeCode &&
        t.roomNumber
    )
    .map((t) => ({
      placementNumber: t.placementNumber!,
      placedQuantity: t.quantity,
      available: Math.max(t.quantity - (reserved.get(t.placementNumber!) ?? 0), 0),
      roomNumber: t.roomNumber!,
      storagePlaceCode: t.storagePlaceCode!,
      targetNodeCode: t.targetNodeCode!,
    }));
}

