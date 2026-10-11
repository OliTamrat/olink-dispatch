import { colors } from './theme'
import i18n from './i18n'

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

const META: Record<string, { label: string; color: string; description: string }> = {
  dispatched:  { label: 'Dispatched',   color: colors.info, description: 'Load assigned — head to pickup' },
  at_pickup:   { label: 'At pickup',    color: colors.warning, description: 'You are at the pickup location' },
  picked_up:   { label: 'Picked up',    color: colors.info, description: 'Cargo loaded — begin delivery' },
  in_transit:  { label: 'In transit',   color: colors.info, description: 'Driving to delivery location' },
  at_delivery: { label: 'At delivery',  color: colors.warning, description: 'You are at the delivery location' },
  delivered:   { label: 'Delivered',    color: colors.success, description: 'Load delivered successfully' },
}

/**
 * Label + description per status, translated when read (keys `status.<s>` and
 * `statusDesc.<s>`; the English above is the fallback). Getters, so a screen
 * that re-renders on a language change picks up the new words.
 */
export const STATUS_META: Record<string, { label: string; color: string; description: string }> = Object.fromEntries(
  Object.entries(META).map(([k, m]) => [k, {
    color: m.color,
    get label() { return i18n.t(`status.${k}`, m.label) },
    get description() { return i18n.t(`statusDesc.${k}`, m.description) },
  }]),
)

/**
 * Maps current load status → button label + driver_status value for the API.
 * The API expects: "at_pickup" | "loaded" | "at_delivery" | "empty"
 */
const ACTION: Record<string, { label: string; driverStatus: string; color: string }> = {
  dispatched:  { label: 'Arrived at pickup',   driverStatus: 'at_pickup',    color: colors.accent },
  at_pickup:   { label: 'Loaded, start trip',  driverStatus: 'loaded',       color: colors.accent },
  picked_up:   { label: 'Arrived at delivery', driverStatus: 'at_delivery',  color: colors.accent },
  in_transit:  { label: 'Arrived at delivery', driverStatus: 'at_delivery',  color: colors.accent },
  at_delivery: { label: 'Complete delivery',   driverStatus: 'empty',        color: colors.accent },
}

/** Translated when read, key `statusAction.<s>`. */
export const STATUS_ACTION: Record<string, { label: string; driverStatus: string; color: string }> = Object.fromEntries(
  Object.entries(ACTION).map(([k, a]) => [k, {
    driverStatus: a.driverStatus,
    color: a.color,
    get label() { return i18n.t(`statusAction.${k}`, a.label) },
  }]),
)

export function isActiveStatus(status: string): boolean {
  return !['delivered', 'cancelled'].includes(status)
}

export function getPipelineIndex(status: string): number {
  return PIPELINE.indexOf(status as LoadStatus)
}
