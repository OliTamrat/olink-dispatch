import api from './api';

/**
 * Truck routing for the load detail screen.
 *
 * This used to call Trimble directly with a key read from `app.config.ts`.
 * A key shipped inside the bundle is not a secret — anyone who extracts the
 * IPA has it, and Trimble bills per request, so a leaked key spends the
 * carrier's quota. Routing now runs on the backend behind the operator's JWT
 * and the key stays in Secret Manager.
 */

export interface TrimbleRoute {
  totalMiles: number;
  totalTime: string;
  totalTimeMinutes: number;
  fuelCost: number;
  tollCost: number;
  ratePerMile: number | null;
  stops: { lat: number; lng: number; city: string; state: string }[];
}

export async function getTruckRoute(
  origin: string,
  destination: string,
  loadRate?: number | null,
): Promise<TrimbleRoute | null> {
  if (!origin || !destination) return null;

  try {
    const { data } = await api.get<{ route: TrimbleRoute | null }>('/operator/route', {
      params: {
        origin,
        destination,
        ...(loadRate ? { load_rate: loadRate } : {}),
      },
    });
    return data.route ?? null;
  } catch {
    // Routing is supplementary — the screen renders without it.
    return null;
  }
}
