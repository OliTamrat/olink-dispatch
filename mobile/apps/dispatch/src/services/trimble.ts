import { config } from '../constants/config';

const ROUTE_BASE = 'https://pcmiler.alk.com/apis/rest/v1.0/Service.svc';
const GEOCODE_BASE = 'https://singlesearch.alk.com/NA/api';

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
  const key = config.TRIMBLE_API_KEY;
  if (!key) return null;

  try {
    const [originCoords, destCoords] = await Promise.all([
      geocode(origin, key),
      geocode(destination, key),
    ]);

    if (!originCoords || !destCoords) return null;

    const stops = `${originCoords.lng},${originCoords.lat};${destCoords.lng},${destCoords.lat}`;
    const routeUrl = `${ROUTE_BASE}/route/routeReports?stops=${encodeURIComponent(stops)}&reports=Mileage&vehicleType=Truck&routeType=Practical&authToken=${key}`;

    const resp = await fetch(routeUrl);
    if (!resp.ok) return null;

    const data = await resp.json();

    // Response is an array of reports — get the Mileage report
    const report = Array.isArray(data) ? data[0] : data;
    const lines = report?.ReportLines;
    if (!lines || lines.length < 2) return null;

    // Last line has the totals
    const lastLine = lines[lines.length - 1];
    const totalMiles = parseFloat(lastLine?.TMiles || '0');
    const totalTime = lastLine?.THours || '0:00';
    const tollCost = parseFloat(lastLine?.TTolls || '0');
    const costMile = parseFloat(lastLine?.TCostMile || '0');

    const timeParts = totalTime.split(':');
    const totalTimeMinutes = (parseInt(timeParts[0] || '0') * 60) + parseInt(timeParts[1] || '0');

    return {
      totalMiles: Math.round(totalMiles * 10) / 10,
      totalTime,
      totalTimeMinutes,
      fuelCost: Math.round(costMile * 100) / 100,
      tollCost: Math.round(tollCost * 100) / 100,
      ratePerMile: loadRate && totalMiles > 0 ? Math.round((loadRate / totalMiles) * 100) / 100 : null,
      stops: [
        { lat: originCoords.lat, lng: originCoords.lng, city: originCoords.city, state: originCoords.state },
        { lat: destCoords.lat, lng: destCoords.lng, city: destCoords.city, state: destCoords.state },
      ],
    };
  } catch {
    return null;
  }
}

interface GeocodeResult {
  lat: number;
  lng: number;
  city: string;
  state: string;
}

async function geocode(address: string, key: string): Promise<GeocodeResult | null> {
  try {
    const url = `${GEOCODE_BASE}/search?query=${encodeURIComponent(address)}&authToken=${key}&maxResults=1`;
    const resp = await fetch(url);
    if (!resp.ok) return null;

    const data = await resp.json();
    const loc = data?.Locations?.[0];
    if (!loc?.Coords) return null;

    return {
      lat: parseFloat(loc.Coords.Lat),
      lng: parseFloat(loc.Coords.Lon),
      city: loc.Address?.City || '',
      state: loc.Address?.State || '',
    };
  } catch {
    return null;
  }
}
