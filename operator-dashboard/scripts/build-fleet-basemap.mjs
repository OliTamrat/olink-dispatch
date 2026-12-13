/**
 * Builds the Fleet map's own basemap and interstate network:
 *   public/fleet-map/basemap.json   states, neighbours, interstates, US highways, cities, labels
 *   public/fleet-map/interstates.json   the interstate network as a graph, for drawing load routes
 * Run it by hand when the data changes; the output is committed, so the site build needs none of this.
 *
 * Sources, all free to use with no key and no tile terms:
 *  - States: us-atlas v3 states-10m.json (ISC licence, Mike Bostock), from the US Census Bureau
 *    cartographic boundary files, 2017 (public domain).
 *  - Canada and Mexico outlines: Natural Earth 50m admin 0 countries (public domain).
 *  - Interstates and US highways: Natural Earth 10m roads (public domain).
 *  - Cities: Natural Earth 10m populated places (public domain).
 *
 * Usage, from a scratch folder with us-atlas@3, topojson-client@3 and d3-geo@3 installed and
 * ne_10m_roads.geojson, ne_10m_populated_places_simple.geojson and ne_50m_admin_0_countries.geojson
 * downloaded from the natural-earth-vector repository:
 *   node operator-dashboard/scripts/build-fleet-basemap.mjs <scratch-dir> operator-dashboard/public/fleet-map
 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const [scratch, outDir] = process.argv.slice(2)
if (!scratch || !outDir) { console.error('usage: build-fleet-basemap.mjs <scratch-dir> <out-dir>'); process.exit(1) }
const req = createRequire(path.join(path.resolve(scratch), 'x.js'))
const { feature } = req('topojson-client')
const { geoCentroid, geoArea } = req('d3-geo')
const read = (f) => JSON.parse(fs.readFileSync(path.join(scratch, f)))
const us = read('node_modules/us-atlas/states-10m.json')
const roads = read('ne_10m_roads.geojson')
const places = read('ne_10m_populated_places_simple.geojson')
const countries = read('ne_50m_admin_0_countries.geojson')

const r3 = (v) => Math.round(v * 1000) / 1000
const rc = (c) => [r3(c[0]), r3(c[1])]

/* Douglas-Peucker in degrees */
function simplify(p, tol) {
  if (p.length < 3) return p
  const keep = new Uint8Array(p.length); keep[0] = keep[p.length - 1] = 1
  const st = [[0, p.length - 1]]
  while (st.length) {
    const [i, j] = st.pop(); let md = 0, mi = -1
    const [ax, ay] = p[i], [bx, by] = p[j], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-12
    for (let m = i + 1; m < j; m++) { const d = Math.abs(dy * (p[m][0] - ax) - dx * (p[m][1] - ay)) / L; if (d > md) { md = d; mi = m } }
    if (md > tol) { keep[mi] = 1; st.push([i, mi], [mi, j]) }
  }
  return p.filter((_, i) => keep[i])
}
/* A ring starts and ends on the same point, which gives Douglas-Peucker a zero-length
   baseline and drops everything; split it at the point farthest from the start first. */
function simpRing(ring, tol) {
  let k = 0, md = -1
  for (let i = 1; i < ring.length - 1; i++) { const d = Math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]); if (d > md) { md = d; k = i } }
  if (k === 0) return null
  const s = [...simplify(ring.slice(0, k + 1), tol), ...simplify(ring.slice(k), tol).slice(1)].map(rc)
  return s.length >= 4 ? s : null
}
/* minSpan (degrees) drops islands too small to see at the zooms a dispatcher uses */
const span = (r) => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (const [x, y] of r) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, y); d = Math.max(d, y) } return Math.max(b - a, d - c) }
function simpGeom(g, tol, minSpan = 0) {
  const polys = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).filter((p) => span(p[0]) >= minSpan)
  const out = polys.map((poly) => poly.map((r) => simpRing(r, tol)).filter(Boolean)).filter((p) => p.length)
  return { type: 'MultiPolygon', coordinates: out }
}

/* ---- states, with a label point on each state's largest piece ---- */
const ABBR = { '01': 'AL', '02': 'AK', '04': 'AZ', '05': 'AR', '06': 'CA', '08': 'CO', '09': 'CT', '10': 'DE', '11': 'DC', '12': 'FL', '13': 'GA', '15': 'HI', '16': 'ID', '17': 'IL', '18': 'IN', '19': 'IA', '20': 'KS', '21': 'KY', '22': 'LA', '23': 'ME', '24': 'MD', '25': 'MA', '26': 'MI', '27': 'MN', '28': 'MS', '29': 'MO', '30': 'MT', '31': 'NE', '32': 'NV', '33': 'NH', '34': 'NJ', '35': 'NM', '36': 'NY', '37': 'NC', '38': 'ND', '39': 'OH', '40': 'OK', '41': 'OR', '42': 'PA', '44': 'RI', '45': 'SC', '46': 'SD', '47': 'TN', '48': 'TX', '49': 'UT', '50': 'VT', '51': 'VA', '53': 'WA', '54': 'WV', '55': 'WI', '56': 'WY', '60': 'AS', '66': 'GU', '69': 'MP', '72': 'PR', '78': 'VI' }
/* centroids that land badly (a curved state, a bay) are set by hand */
const LABEL_AT = { FL: [-81.6, 28.3], MI: [-84.7, 43.4], LA: [-92.4, 31.0], MD: [-76.8, 39.45], KY: [-85.3, 37.55], VA: [-78.6, 37.6], ID: [-114.6, 44.0], OK: [-97.5, 35.5], TX: [-99.3, 31.3], MN: [-94.4, 46.0], NY: [-75.4, 42.9], MA: [-71.9, 42.35], CA: [-119.6, 36.9], NJ: [-74.55, 40.1], HI: [-155.5, 19.7], AK: [-152, 64] }
const stateFeatures = feature(us, us.objects.states).features
const states = [], stateLabels = []
for (const f of stateFeatures) {
  const a = ABBR[String(f.id).padStart(2, '0')]
  if (!a || ['AS', 'GU', 'MP', 'VI'].includes(a)) continue
  const geometry = simpGeom(f.geometry, a === 'AK' ? 0.04 : 0.008, a === 'AK' ? 0.5 : 0.02)
  states.push({ type: 'Feature', properties: { a }, geometry })
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates
  const big = polys.map((p) => ({ type: 'Polygon', coordinates: p })).sort((x, y) => geoArea(y) - geoArea(x))[0]
  const at = LABEL_AT[a] ?? geoCentroid(big)
  stateLabels.push([r3(at[0]), r3(at[1]), f.properties.name, a])
}

/* ---- Canada and Mexico, faint, so a truck near the border is not in the sea ---- */
const neighbours = countries.features
  .filter((f) => ['CAN', 'MEX'].includes(f.properties.ADM0_A3))
  .map((f) => ({ type: 'Feature', properties: { a: f.properties.ADM0_A3 }, geometry: simpGeom(f.geometry, 0.07, 1) }))

/* ---- roads ---- */
const usRoads = roads.features.filter((f) => f.properties.sov_a3 === 'USA' && f.properties.type !== 'Ferry Route')
const linesOf = (g) => (g.type === 'LineString' ? [g.coordinates] : g.coordinates)
const ints = usRoads.filter((f) => f.properties.level === 'Interstate')
const byName = new Map()
for (const f of ints) for (const l of linesOf(f.geometry)) {
  const n = f.properties.name || ''
  if (!byName.has(n)) byName.set(n, [])
  byName.get(n).push(l)
}
const interstates = [...byName].map(([n, ls]) => ({
  type: 'Feature', properties: { n },
  geometry: { type: 'MultiLineString', coordinates: ls.map((l) => simplify(l, 0.003).map(rc)).filter((l) => l.length > 1) },
}))
const highways = usRoads
  .filter((f) => f.properties.level === 'Federal' && f.properties.type === 'Major Highway')
  .map((f) => ({ type: 'Feature', properties: { n: f.properties.name || '' }, geometry: { type: 'MultiLineString', coordinates: linesOf(f.geometry).map((l) => simplify(l, 0.004).map(rc)).filter((l) => l.length > 1) } }))

const hav = (a, b) => {
  const R = 6371, r = Math.PI / 180, dLa = (b[1] - a[1]) * r, dLo = (b[0] - a[0]) * r
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLo / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

/* interstate shield points: one along each interstate every 280 km of its length */
const shields = []
for (const [n, ls] of byName) {
  if (!/^\d+$/.test(n)) continue
  let run = 140
  for (const l of [...ls].sort((x, y) => y.length - x.length)) {
    for (let i = 1; i < l.length; i++) {
      run += hav(l[i - 1], l[i])
      if (run >= 280) { shields.push([r3(l[i][0]), r3(l[i][1]), n]); run = 0 }
    }
  }
}

/* ---- cities: 50,000 people and up, and every state capital ---- */
const cities = places.features
  .filter((f) => f.properties.adm0_a3 === 'USA' && (f.properties.pop_max >= 50000 || f.properties.adm1cap === 1 || f.properties.featurecla === 'Admin-1 capital'))
  .map((f) => [r3(f.properties.longitude), r3(f.properties.latitude), f.properties.name.replace(/\s+/g, ' '), f.properties.pop_max])
  .sort((a, b) => b[3] - a[3])
/* Rank 1 shows from the widest zoom, 5 only close in. A city counts its metro population,
   so suburbs (Mesa, Fort Worth, Oakland) would sit on top of the main city's name: a city
   is pushed down a rank while a bigger one of that rank or higher is too close. */
const NEAR_KM = [0, 140, 70, 35, 18, 0]
const kmApart = (a, b) => { const r = Math.PI / 180, x = (b[0] - a[0]) * r * Math.cos(((a[1] + b[1]) / 2) * r), y = (b[1] - a[1]) * r; return 6371 * Math.hypot(x, y) }
const placed = []
for (const c of cities) {
  let rank = c[3] >= 1_000_000 ? 1 : c[3] >= 300_000 ? 2 : c[3] >= 120_000 ? 3 : 4
  while (rank < 5 && placed.some((o) => o[3] <= rank && kmApart(o, c) < NEAR_KM[rank])) rank++
  c[3] = rank; placed.push(c)
}

const basemap = {
  source: 'US Census Bureau (states, 2017) via us-atlas; Natural Earth (roads, cities, Canada, Mexico). Public domain.',
  states: { type: 'FeatureCollection', features: states },
  neighbours: { type: 'FeatureCollection', features: neighbours },
  interstates: { type: 'FeatureCollection', features: interstates },
  highways: { type: 'FeatureCollection', features: highways },
  stateLabels, shields, cities,
}

/* ---- interstate graph for load routes ---- */
const gl = []
for (const [n, ls] of byName) for (const l of ls) gl.push({ l: simplify(l, 0.0015), n })
const key = (c) => `${Math.round(c[0] * 200)},${Math.round(c[1] * 200)}` // about 500 m grid
const nodes = new Map()
const node = (c) => { const k = key(c); if (!nodes.has(k)) nodes.set(k, { c, e: new Map(), names: new Set() }); return k }
const link = (a, b, w, n) => { const A = nodes.get(a), B = nodes.get(b); if (!A.e.has(b) || A.e.get(b)[0] > w) { A.e.set(b, [w, n]); B.e.set(a, [w, n]) } }
for (const { l, n } of gl) for (let i = 1; i < l.length; i++) {
  const a = node(l[i - 1]), b = node(l[i]); nodes.get(a).names.add(n); nodes.get(b).names.add(n)
  if (a !== b) link(a, b, hav(l[i - 1], l[i]), n)
}
/* spatial grid, 0.25 degree cells */
const cell = (c) => `${Math.floor(c[0] * 4)},${Math.floor(c[1] * 4)}`
const grid = new Map()
for (const [k, n] of nodes) { const g = cell(n.c); if (!grid.has(g)) grid.set(g, []); grid.get(g).push(k) }
function around(c, km) {
  const r = Math.ceil(km / 25) + 1, cx = Math.floor(c[0] * 4), cy = Math.floor(c[1] * 4), out = []
  for (let x = cx - r; x <= cx + r; x++) for (let y = cy - r; y <= cy + r; y++) for (const k of grid.get(`${x},${y}`) ?? []) out.push(k)
  return out
}
function near(start, lim) {
  const seen = new Map([[start, 0]]), q = [start]
  while (q.length) { const u = q.shift(); for (const [v, [w]] of nodes.get(u).e) { const d = seen.get(u) + w; if (d <= lim && d < (seen.get(v) ?? Infinity)) { seen.set(v, d); q.push(v) } } }
  return seen
}
/* small gaps at interchanges: join a dangling end to the nearest vertex within 3 km */
for (const [k, n] of nodes) {
  if (n.e.size !== 1) continue
  let best = null, bd = 3
  for (const k2 of around(n.c, 3)) { if (k2 === k || n.e.has(k2)) continue; const d = hav(n.c, nodes.get(k2).c); if (d < bd) { bd = d; best = k2 } }
  if (best) link(k, best, bd, null)
}
/* longer breaks where two interstates share a road: the same interstate within 20 km, else any within 8 km */
for (const [k, n] of nodes) {
  if (n.e.size !== 1) continue
  const [nm] = [...n.e.values()][0].slice(1), skip = near(k, 40)
  let best = null, bd = 20
  for (const k2 of around(n.c, 20)) { if (skip.has(k2) || !nodes.get(k2).names.has(nm)) continue; const d = hav(n.c, nodes.get(k2).c); if (d < bd) { bd = d; best = k2 } }
  if (!best) { bd = 8; for (const k2 of around(n.c, 8)) { if (skip.has(k2)) continue; const d = hav(n.c, nodes.get(k2).c); if (d < bd) { bd = d; best = k2 } } }
  if (best) link(k, best, bd, nm)
}
const idx = new Map([...nodes.keys()].map((k, i) => [k, i]))
const names = [...byName.keys()]
const nameIdx = new Map(names.map((n, i) => [n, i]))
const nOut = [], eOut = []
for (const [k, n] of nodes) nOut.push(r3(n.c[0]), r3(n.c[1]))
for (const [k, n] of nodes) for (const [k2, [w, nm]] of n.e) {
  const a = idx.get(k), b = idx.get(k2)
  if (a < b) eOut.push(a, b, Math.round(w * 100), nm == null ? -1 : nameIdx.get(nm))
}
const graph = { source: 'Natural Earth 10m roads, interstates (public domain).', names, nodes: nOut, edges: eOut }

fs.mkdirSync(outDir, { recursive: true })
const w = (f, o) => { const s = JSON.stringify(o); fs.writeFileSync(path.join(outDir, f), s); console.log('wrote', f, (s.length / 1024).toFixed(0), 'KB') }
w('basemap.json', basemap)
w('interstates.json', graph)
console.log(`${states.length} states, ${cities.length} cities, ${shields.length} shields, ${nodes.size} graph nodes, ${eOut.length / 4} edges`)
