//DTO
export interface EmployeeData {
  id: number;
  firstName: string;
  lastName: string;
  warehouseNumber: string;
  fullName: string;
  position: string;
}

export type ParkingLotData = {
  number: string;
  warehouseNumber: string;
  dockNumber: string;
  type: string;
};

export type LoadingDockData = {
  number: string;
  parkingLots: ParkingLotData[];
};

export type RoomData = {
  number: string;
  warehouseNumber: string;
  availableSpace: number;
  humidity: number;
  temperature: string;
  type: string;
};

export type WarehouseData = {
  id: number;
  number: string;
  address: string;
  employees: EmployeeData[];
  rooms: RoomData[];
  loadingDocks: LoadingDockData[];
  location: Location;
};

export type Location = {
  lat: number;
  lng: number;
};

export type SupplierData = {
  companyName: string;
  emailAddress: string;
};

export type ProductData = {
  id: number;
  concreteProductName: string;
  productName: string;
  type: string;
  value: number;
  weight: number;
  manufacturer: string;
};

export type OrderProductData = {
  orderNumber: string;
  concreteProduct: ProductData;
  quantity: number;
};

export type OrderData = {
  number: string;
  products: OrderProductData[];
  cost: number;
  orderDateTime: string;
  estimatedArrivalDate: string;
  estimatedShipmentDate: string;
  paymentType: string;
  orderStatus: string;
  supplier: string;
};

export type ProductPlacementData = {
  number: string;
  orderNumber: string;
  product: string;
  quantity: number;
  placementDateTime: string;
  roomNumber: string;
  lotNumber: string;
  lotBookingNumber: string;
  employee: string;
};

export type ProductShipmentData = {
  number: string;
  orderNumber: string;
  product: string;
  quantity: number;
  shipmentDateTime: string;
  roomNumber: string;
  lotNumber: string;
  lotBookingNumber: string;
  employee: string;
};

export type LotBookingData = {
  number: string;
  lotNumber: string;
  supplierName: string;
  bookingDateTime: string;
  startDateTime: string;
  endDateTime: string;
};

export type ModalEntityType =
  | WarehouseData
  | EmployeeData
  | RoomData
  | ParkingLotData
  | ProductShipmentData
  | ProductPlacementData
  | LotBookingData;

export type ConcreteProductDTO = {
  id: number;
  concreteProductName: string;
  productName: string;
  type: string;
  value: number;
  weight: number;
  manufacturer: string;
};

export type OrderProductDTO = {
  concreteProduct: ConcreteProductDTO;
  quantity: number;
  orderNumber: string;
};

export type OrderDTO = {
  number: string;
  products: OrderProductDTO[];
  cost: number;
  orderDateTime: string; // ISO string
  estimatedArrivalDate: string; // yyyy-MM-dd
  estimatedShipmentDate: string; // yyyy-MM-dd
  paymentType: string;
  orderStatus: string;
  supplier: string;
};

// SpotPointer floorplan beacons (nav nodes of the floorplan map)
export type NavNodeType = "TARGET" | "ROUTING";

export type NavNodeData = {
  code: string;
  type: NavNodeType;
  x: number;
  y: number;
  beaconId: string | null;
  storagePlaceCode: string | null;
};

export type StoragePlaceData = {
  code: string;
  roomNumber: string;
  warehouseNumber: string;
  /** Code of the TARGET beacon linked to the place (read-only), `null` when none. */
  nodeCode: string | null;
};

// SpotPointer grid floorplan (MAP-1 contract). Cell (x, y): x = column, y = row, origin top-left.
/** `.` void/outside, `F` room floor, `C` corridor, `W` exterior wall, `I` interior wall, `D` door. */
export type FloorTile = "." | "F" | "C" | "W" | "I" | "D";

export type GridCellData = { x: number; y: number };

export type FloorplanRoomData = { key: string; roomNumber: string };

export type ShelfSlotData = {
  storagePlaceCode: string;
  x: number;
  y: number;
  level: number;
};

export type FloorplanShelfData = {
  code: string;
  /** Read-only, derived by the backend from the room cells under the shelf. */
  roomNumber?: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
  storagePlaces: ShelfSlotData[];
};

export type FloorplanData = {
  warehouseNumber?: string;
  /** Optimistic lock of the map (shared with the beacon configuration); `null` only when creating the map. */
  version: number | null;
  width: number;
  height: number;
  /** `height` rows of `width` tile symbols. */
  tiles: string[];
  /** Same shape as `tiles`: `.` or a room key declared in `rooms`. */
  roomCells: string[];
  rooms: FloorplanRoomData[];
  entrance: GridCellData | null;
  shelves: FloorplanShelfData[];
  /** Write-only: when sent, replaces the beacon set in the same save. */
  beacons?: NavNodeData[];
};

export type BeaconConfigData = {
  warehouseNumber?: string;
  version: number;
  beacons: NavNodeData[];
};

// SpotPointer tasks (BE-3 / BE-4A contract)
export type SpotTaskType = "PLACEMENT" | "SHIPMENT";
export type SpotTaskStatus = "PENDING" | "IN_PROGRESS" | "COMPLETED";

export type SpotTaskData = {
  taskNumber: string;
  type: SpotTaskType;
  status: SpotTaskStatus;
  warehouseNumber: string;
  orderNumber: string;
  product: string;
  quantity: number;
  orderedQuantity: number;
  roomNumber: string | null;
  storagePlaceCode: string | null;
  targetNodeCode: string | null;
  sourcePlacementNumber: string | null;
  lotBookingNumber: string | null;
  lotNumber: string | null;
  assignedEmployeeId: number | null;
  assignedEmployeeName: string | null;
  /** BE-5 guest delegation: executing guest (no employee assigned) and the responsible employee. */
  guestName?: string | null;
  guestDelegatedByEmployeeId?: number | null;
  guestAccessExpiresAt?: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  placementNumber: string | null;
  shipmentNumber: string | null;
  version: number;
};

/** PLACEMENT create body: room/place are chosen by the operator on completion (BE-4A). */
export type SpotPlacementTaskCreate = {
  type: "PLACEMENT";
  warehouseNumber: string;
  lotBookingNumber: string;
  orderNumber: string;
  product: string;
  quantity: number;
  /** Omitted for guest tasks: BE-5 delegates only tasks without an assigned employee. */
  assignedEmployeeId?: number;
};

/** BE-5 `POST /spot-tasks/{n}/guest-access` response. Returned once; the token must stay in memory only. */
export type SpotGuestAccess = {
  taskNumber: string;
  guestName: string;
  delegatedByEmployeeId: number;
  accessToken: string;
  expiresAt: string;
  /** `/guest/spot-tasks/{n}#token={accessToken}` */
  guestPath: string;
};

/**
 * SHIPMENT create body (BE-4B): booking required; source = explicit placement batch at a mapped place.
 * Optional warehouse/room/place must match the source stock (backend answers 400 otherwise).
 */
export type SpotShipmentTaskCreate = {
  type: "SHIPMENT";
  warehouseNumber: string;
  lotBookingNumber: string;
  orderNumber: string;
  product: string;
  quantity: number;
  sourcePlacementNumber: string;
  roomNumber: string;
  storagePlaceCode: string;
  assignedEmployeeId?: number;
};

export type ActionLogData = {
  id: string;
  initiatorFullName: number;
  timestamp: string;
  cancelled: boolean;

  operationType: string;

  entityName: string;
  entityType: string;

  prevAttributes: Map<string, string>;
  newAttributes: Map<string, string>;
};
