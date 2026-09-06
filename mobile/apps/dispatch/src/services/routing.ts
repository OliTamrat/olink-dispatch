import api from './api';

/**
 * Truck routing for the load detail screen.
 *
 * This used to call Trimble directly with a key read from `app.config.ts`.
 * A key shipped inside the bundle is not a secret — anyone who extracts the
 * IPA has it, so routing now runs on the backend behind the operator's JWT
 * and the key stays in Secret Manager.
 *
 * The Trimble key request was declined, so the backend serves this from
 * OpenRouteService's `driving-hgv` profile instead. ORS measures distance and
 * time but does not price fuel or tolls, so those arrive as null and the
 * screen shows an em dash — never a fabricated $0.
 */

export interface TruckRoute {
  totalMiles: number;
  totalTime: string;
  totalTimeMinutes: number;
  /** null when the provider does not price fuel. Never render as 0. */
  fuelCost: number | null;
  /** null when the provider does not price tolls. Never render as 0. */
  tollCost: number | null;
  ratePerMile: number | null;
  stops: { lat: number; lng: number; city: string; state: string }[];
  provider: string;
  restrictionsApplied: boolean;
}

export interface RouteResult {
  route: TruckRoute | null;
  provider: string | null;
  /** Why there is no route, when there isn't one. */
  reason: string | null;
}

export async function getTruckRoute(
  origin: string,
  destination: string,
  loadRate?: number | null,
): Promise<RouteResult> {
  if (!origin || !destination) {
    return { route: null, provider: null, reason: 'Load is missing a pickup or delivery address.' };
  }

  try {
    const { data } = await api.get<RouteResult>('/operator/route', {
      params: {
        origin,
        destination,
        ...(loadRate ? { load_rate: loadRate } : {}),
      },
    });
    return {
      route: data.route ?? null,
      provider: data.provider ?? null,
      reason: data.reason ?? null,
    };
  } catch {
    // Routing is supplementary — the screen renders without it.
    return { route: null, provider: null, reason: 'Could not reach the routing service.' };
  }
}
