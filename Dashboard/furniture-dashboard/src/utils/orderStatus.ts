// Orders carry the shipment stage as their status, so each dashboard bucket covers several.
export const PENDING_STATUSES = ["pending", "order_placed", "order_confirmed"];
export const PROCESSING_STATUSES = ["processing", "packaging", "ready_to_ship"];
export const DISPATCHED_STATUSES = ["dispatched", "shipped", "in_transit", "out_for_delivery"];
