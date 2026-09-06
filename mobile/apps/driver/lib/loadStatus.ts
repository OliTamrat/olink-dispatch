/**
 * Load status constants — single source of truth.
 * Maps backend load statuses to UI labels, colors, and driver actions.
 */

export const PIPELINE = ['dispatched', 'at_pickup', 'picked_up', 'in_transit', 'at_delivery', 'delivered'] as const
export type LoadStatus = typeof PIPELINE[number]

/**
 * Short label per pipeline stage, for the dots on Home.
 *
 * Keyed off the stage rather than written as a positional list: the labels were
 * a hand-written row of five under six dots, so `in_transit` had none and every
 * label after the second sat under the wrong dot. Keying them means a stage
 * cannot be added without a label.
 *
 * i18n keys are `pipeline.<stage>`; these are the English fallbacks.
 */
export const PIPELINE_LABEL: Record<LoadStatus, string> = {
  dispatched:  'Dispatch',
  at_pickup:   'Pickup',
  picked_up:   'Loaded',
  in_transit:  'Transit',
  at_delivery: 'Delivery',
  delivered:   'Done',
}

export const STATUS_META: Record<string, { label: string; color: string; description: string }> = {
  dispatched:  { label: 'Dispatched',   color: '#7c3aed', description: 'Load assigned — head to pickup' },
  at_pickup:   { label: 'At Pickup',    color: '#F59E0B', description: 'You are at the pickup location' },
  picked_up:   { label: 'Picked Up',    color: '#3B82F6', description: 'Cargo loaded — begin delivery' },
  in_transit:  { label: 'In Transit',   color: '#3B82F6', description: 'Driving to delivery location' },
  at_delivery: { label: 'At Delivery',  color: '#10B981', description: 'You are at the delivery location' },
  delivered:   { label: 'Delivered',    color: '#10B981', description: 'Load delivered successfully' },
}

/**
 * Maps current load status → button label + driver_status value for the API.
 * The API expects: "at_pickup" | "loaded" | "at_delivery" | "empty"
 */
export const STATUS_ACTION: Record<string, { label: string; driverStatus: string; color: string }> = {
  dispatched:  { label: 'Arrived at Pickup',   driverStatus: 'at_pickup',    color: '#7c3aed' },
  at_pickup:   { label: 'Loaded — Start Trip', driverStatus: 'loaded',       color: '#F59E0B' },
  picked_up:   { label: 'Arrived at Delivery', driverStatus: 'at_delivery',  color: '#3B82F6' },
  in_transit:  { label: 'Arrived at Delivery', driverStatus: 'at_delivery',  color: '#3B82F6' },
  at_delivery: { label: 'Complete Delivery',   driverStatus: 'empty',        color: '#10B981' },
}

export function isActiveStatus(status: string): boolean {
  return !['delivered', 'cancelled'].includes(status)
}

export function getPipelineIndex(status: string): number {
  return PIPELINE.indexOf(status as LoadStatus)
}
