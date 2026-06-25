const WARP_BASE = 'https://www.wearewarp.com/api/v1';

export interface WarpQuote {
  quote_id: string;
  lane_id: string;
  mode: string;
  price_usd: number;
  transit_days: number;
  pickup_date: string;
  delivery_date: string;
  vehicle: string;
  booking_url: string;
  dispatch_phone: string;
  included: string[];
  expires_at: string;
  origin_zip: string;
  dest_zip: string;
  quote_tier: string;
  pricing: string;
  stackable: boolean;
  hazmat: boolean;
}

interface WarpResponse {
  quote_id: string;
  lane_id: string;
  mode: string;
  price_usd: number;
  transit_days: number;
  pickup_date: string;
  delivery_date: string;
  expires_at: string;
  service: {
    vehicle: string;
    dispatch: string;
    included_at_no_charge: string[];
  };
  booking_url: string;
}

function parseQuote(data: WarpResponse & { quote_tier?: string; assumptions?: { stackable?: boolean; hazmat?: boolean } }, originZip: string, destZip: string): WarpQuote {
  return {
    quote_id: data.quote_id,
    lane_id: data.lane_id || '',
    mode: data.mode,
    price_usd: data.price_usd,
    transit_days: data.transit_days,
    pickup_date: data.pickup_date,
    delivery_date: data.delivery_date,
    vehicle: data.service?.vehicle || '53\' dry van',
    booking_url: data.booking_url,
    dispatch_phone: data.service?.dispatch || '',
    included: data.service?.included_at_no_charge || [],
    expires_at: data.expires_at || '',
    origin_zip: originZip,
    dest_zip: destZip,
    quote_tier: data.quote_tier || 'firm',
    pricing: (data.service as unknown as Record<string, string>)?.pricing || 'all_inclusive',
    stackable: data.assumptions?.stackable ?? false,
    hazmat: data.assumptions?.hazmat ?? false,
  };
}

export async function getFTLQuote(originZip: string, destZip: string | undefined, pickupDate: string): Promise<WarpQuote | null> {
  if (!destZip) return null;
  try {
    const resp = await fetch(`${WARP_BASE}/ftl/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ origin_zip: originZip, destination_zip: destZip, pickup_date: pickupDate }),
    });
    if (!resp.ok) return null;
    const data = await resp.json() as WarpResponse;
    return parseQuote(data, originZip, destZip);
  } catch {
    return null;
  }
}

export async function getMultiModeQuotes(originZip: string, destZip: string | undefined, pickupDate: string): Promise<WarpQuote[]> {
  if (!destZip) return [];
  const modes = ['ftl', 'box-truck'] as const;
  const results: WarpQuote[] = [];

  await Promise.all(
    modes.map(async (mode) => {
      try {
        const body: Record<string, string | number> = { origin_zip: originZip, pickup_date: pickupDate };
        if (destZip) body.destination_zip = destZip;
        if (mode === 'box-truck') {
          body.pallets = 10;
          body.weight_lbs_per_pallet = 1000;
        }
        const resp = await fetch(`${WARP_BASE}/${mode}/quote`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        if (!resp.ok) return;
        const data = await resp.json() as WarpResponse;
        results.push(parseQuote(data, originZip, destZip || ''));
      } catch {}
    })
  );

  return results.sort((a, b) => a.price_usd - b.price_usd);
}

export async function getMultiDestQuotes(originZip: string, destZips: string[], pickupDate: string): Promise<WarpQuote[]> {
  const results: WarpQuote[] = [];

  await Promise.all(
    destZips.map(async (dz) => {
      try {
        const resp = await fetch(`${WARP_BASE}/ftl/quote`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ origin_zip: originZip, destination_zip: dz, pickup_date: pickupDate }),
        });
        if (!resp.ok) return;
        const data = await resp.json() as WarpResponse;
        results.push(parseQuote(data, originZip, dz));
      } catch {}
    })
  );

  return results.sort((a, b) => b.price_usd - a.price_usd);
}
