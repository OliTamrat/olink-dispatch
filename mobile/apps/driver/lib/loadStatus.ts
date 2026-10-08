import { colors } from './theme'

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
  dispatched:  { label: 'Dispatched',   color: colors.accent, description: 'Load assigned — head to pickup' },
  at_pickup:   { label: 'At pickup',    color: colors.warning, description: 'You are at the pickup location' },
  picked_up:   { label: 'Picked up',    color: colors.accent, description: 'Cargo loaded — begin delivery' },
  in_transit:  { label: 'In transit',   color: colors.accent, description: 'Driving to delivery location' },
  at_delivery: { label: 'At delivery',  color: colors.warning, description: 'You are at the delivery location' },
  delivered:   { label: 'Delivered',    color: colors.success, description: 'Load delivered successfully' },
}

/**
 * Maps current load status → button label + driver_status value for the API.
 * The API expects: "at_pickup" | "loaded" | "at_delivery" | "empty"
 */
export const STATUS_ACTION: Record<string, { label: string; driverStatus: string; color: string }> = {
  dispatched:  { label: 'Arrived at pickup',   driverStatus: 'at_pickup',    color: colors.accent },
  at_pickup:   { label: 'Loaded, start trip',  driverStatus: 'loaded',       color: colors.accent },
  picked_up:   { label: 'Arrived at delivery', driverStatus: 'at_delivery',  color: colors.accent },
  in_transit:  { label: 'Arrived at delivery', driverStatus: 'at_delivery',  color: colors.accent },
  at_delivery: { label: 'Complete delivery',   driverStatus: 'empty',        color: colors.accent },
}

export function isActiveStatus(status: string): boolean {
  return !['delivered', 'cancelled'].includes(status)
}

export function getPipelineIndex(status: string): number {
  return PIPELINE.indexOf(status as LoadStatus)
}
