/**
 * Load status pipeline — driver-facing.
 *
 * The backend tracks canonical Load.status values. A driver can only advance a
 * load through the stages they physically reach; each tap is sent to
 * POST /driver/load/status as a `driver_status` and mapped server-side:
 *
 *   driver_status  →  canonical Load.status
 *   at_pickup      →  at_pickup
 *   loaded         →  picked_up
 *   at_delivery    →  at_delivery
 *   empty          →  (no-op — operator marks the load delivered)
 *
 * in_transit is reached via GPS/operator, not a driver tap, so it has no
 * button — from picked_up or in_transit the next driver action is at_delivery.
 */

/** Canonical active stages, in order — used to render the progress pipeline. */
export const STATUS_ORDER = [
  'dispatched',
  'at_pickup',
  'picked_up',
  'in_transit',
  'at_delivery',
  'delivered',
] as const

export interface DriverAction {
  /** Button label shown to the driver. */
  label: string
  /** Value posted to /driver/load/status. */
  driverStatus: 'at_pickup' | 'loaded' | 'at_delivery' | 'empty'
  /**
   * Canonical status to optimistically reflect in the UI, or null when the tap
   * doesn't move Load.status (e.g. "empty" — the operator closes the load).
   */
  resultingStatus: string | null
}

/**
 * The next action a driver can take given the load's current canonical status,
 * or null when there's nothing for the driver to do (pre-dispatch or terminal).
 */
export function nextDriverAction(status: string): DriverAction | null {
  switch (status) {
    case 'dispatched':
    case 'booked':
      return { label: 'Arrived at Pickup', driverStatus: 'at_pickup', resultingStatus: 'at_pickup' }
    case 'at_pickup':
      return { label: 'Picked Up / Loaded', driverStatus: 'loaded', resultingStatus: 'picked_up' }
    case 'picked_up':
    case 'in_transit':
      return { label: 'Arrived at Delivery', driverStatus: 'at_delivery', resultingStatus: 'at_delivery' }
    case 'at_delivery':
      return { label: 'Mark Unloaded (Empty)', driverStatus: 'empty', resultingStatus: null }
    default:
      return null
  }
}
