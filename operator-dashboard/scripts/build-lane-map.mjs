/**
 * Builds src/app/lane-map-data.ts, the geography behind the landing page's
 * "Live lanes" map. Run it by hand when the lanes or the crop change; the
 * output is committed so the site build needs none of these packages.
 *
 * Sources (both free to use):
 *  - State and coastline shapes: us-atlas v3 states-albers-10m.json (ISC licence,
 *    Mike Bostock), derived from the US Census Bureau cartographic boundary
 *    files, 2017 (public domain). Projection: geoAlbersUsa().scale(1300).translate([487.5, 305]).
 *  - Highways: Natural Earth 10m roads, ne_10m_roads (public domain), the
 *    "Interstate" features only. Each lane is the shortest path over that
 *    interstate network between the two cities, so it follows the real roads.
 *
 * Usage, from a scratch folder with us-atlas@3, topojson-client@3 and d3-geo@3
 * installed and ne_10m_roads.geojson downloaded:
 *   node operator-dashboard/scripts/build-lane-map.mjs <scratch-dir> <out-file>
 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const [scratch, out] = process.argv.slice(2)
if (!scratch || !out) { console.error('usage: build-lane-map.mjs <scratch-dir> <out-file>'); process.exit(1) }
const req = createRequire(path.join(path.resolve(scratch), 'x.js'))
const { feature, mesh } = req('topojson-client')
const { geoAlbersUsa, geoIdentity, geoPath } = req('d3-geo')
const us = JSON.parse(fs.readFileSync(path.join(scratch, 'node_modules/us-atlas/states-albers-10m.json')))
const roads = JSON.parse(fs.readFileSync(path.join(scratch, 'ne_10m_roads.geojson')))

/* city centres, [longitude, latitude] */
const CITY = {
  CHI: [-87.6298, 41.8781], GRR: [-85.6681, 42.9634], CLE: [-81.6944, 41.4993], IND: [-86.1581, 39.7684],
  STL: [-90.1994, 38.627], KC: [-94.5786, 39.0997], OMA: [-95.9345, 41.2565], DSM: [-93.625, 41.5868],
  MEM: [-90.049, 35.1495], NSH: [-86.7816, 36.1627], ATL: [-84.388, 33.749], DAL: [-96.797, 32.7767],
}
/* sample loads on the road (a to b) and the offer waiting on the dispatcher */
const LANES = [['ATL', 'CHI'], ['KC', 'STL'], ['DAL', 'MEM'], ['GRR', 'CHI'], ['NSH', 'ATL'], ['IND', 'CLE']]

/* ---- crop: the cities' box, padded, at the card's 800 x 460 shape ---- */
const base = geoAlbersUsa().scale(1300).translate([487.5, 305])
const pts = Object.values(CITY).map((c) => base(c))
let [x0, y0, x1, y1] = [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))]
const pw = (x1 - x0) * 0.2, ph = (y1 - y0) * 0.16
x0 -= pw; x1 += pw; y0 -= ph; y1 += ph
const W = 800, H = 460
const want = W / H
if ((x1 - x0) / (y1 - y0) < want) { const d = ((y1 - y0) * want - (x1 - x0)) / 2; x0 -= d; x1 += d } else { const d = ((x1 - x0) / want - (y1 - y0)) / 2; y0 -= d; y1 += d }
const k = W / (x1 - x0)
const ext = [[-20, -20], [W + 20, H + 20]]
const flat = geoPath(geoIdentity().scale(k).translate([-x0 * k, -y0 * k]).clipExtent(ext)).digits(1)
const proj = geoAlbersUsa().scale(1300 * k).translate([(487.5 - x0) * k, (305 - y0) * k])

const land = flat(feature(us, us.objects.nation))
const borders = flat(mesh(us, us.objects.states, (a, b) => a !== b))

/* ---- interstate graph ---- */
const ints = roads.features.filter((f) => f.properties.sov_a3 === 'USA' && f.properties.level === 'Interstate' && f.properties.type !== 'Ferry Route')
const lines = []
for (const f of ints) {
  const g = f.geometry
  for (const l of g.type === 'LineString' ? [g.coordinates] : g.coordinates) lines.push({ l, name: f.properties.name })
}
const key = (c) => `${Math.round(c[0] * 200)},${Math.round(c[1] * 200)}` // about 500 m grid
const nodes = new Map() // key -> {c, e: [[key, w, name, coords]]}
const node = (c) => { const kk = key(c); if (!nodes.has(kk)) nodes.set(kk, { c, e: [] }); return kk }
const hav = (a, b) => {
  const R = 6371, r = Math.PI / 180, dLa = (b[1] - a[1]) * r, dLo = (b[0] - a[0]) * r
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLo / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}
for (const { l, name } of lines) {
  for (let i = 1; i < l.length; i++) {
    const a = node(l[i - 1]), b = node(l[i])
    if (a === b) continue
    const w = hav(l[i - 1], l[i])
    nodes.get(a).e.push([b, w, name]); nodes.get(b).e.push([a, w, name])
  }
}
/* join dangling ends to the nearest vertex within 3 km, where the data has small gaps at interchanges */
const all = [...nodes.entries()]
for (const [kk, n] of all) {
  if (n.e.length !== 1) continue
  let best = null, bd = 3
  for (const [k2, m] of all) { if (k2 === kk || n.e.some((e) => e[0] === k2)) continue; const d = hav(n.c, m.c); if (d < bd) { bd = d; best = k2 } }
  if (best) { n.e.push([best, bd, null]); nodes.get(best).e.push([kk, bd, null]) }
}
/* the data also breaks a few routes where two interstates run together (I-65 leaving Nashville, for one):
   join an end that is still dangling to the nearest point within 20 km that carries the same interstate,
   then to any interstate within 8 km */
for (const { l, name } of lines) for (const c of l) (nodes.get(key(c)).names ??= new Set()).add(name)
function near(start, lim) {
  const seen = new Map([[start, 0]]), q = [start]
  while (q.length) { const u = q.shift(); for (const [v, w] of nodes.get(u).e) { const dd = seen.get(u) + w; if (dd <= lim && dd < (seen.get(v) ?? Infinity)) { seen.set(v, dd); q.push(v) } } }
  return new Set(seen.keys())
}
for (const [kk, n] of all) {
  if (n.e.length !== 1) continue
  const nm = n.e[0][2], skip = near(kk, 40) // anything already within 40 km by road is its own stretch, not the gap
  let best = null, bd = 20
  for (const [k2, m] of all) { if (skip.has(k2) || !m.names?.has(nm)) continue; const dd = hav(n.c, m.c); if (dd < bd) { bd = dd; best = k2 } }
  if (!best) { bd = 8; for (const [k2, m] of all) { if (skip.has(k2)) continue; const dd = hav(n.c, m.c); if (dd < bd) { bd = dd; best = k2 } } }
  if (best) { n.e.push([best, bd, nm]); nodes.get(best).e.push([kk, bd, nm]) }
}
const nearest = (c) => { let best = null, bd = Infinity; for (const [kk, n] of all) { const d = hav(c, n.c); if (d < bd) { bd = d; best = kk } } return [best, bd] }
function route(a, b) {
  const [s, ds] = nearest(CITY[a]), [t, dt] = nearest(CITY[b])
  const dist = new Map([[s, 0]]), prev = new Map(), done = new Set()
  const q = [[0, s]]
  while (q.length) {
    q.sort((x, y) => x[0] - y[0])
    const [d, u] = q.shift()
    if (done.has(u)) continue
    done.add(u)
    if (u === t) break
    for (const [v, w, name] of nodes.get(u).e) {
      const nd = d + w
      if (nd < (dist.get(v) ?? Infinity)) { dist.set(v, nd); prev.set(v, [u, name]); q.push([nd, v]) }
    }
  }
  if (!dist.has(t)) throw new Error(`no route ${a}-${b}`)
  const seq = [nodes.get(t).c], names = []
  for (let u = t; u !== s;) { const [p, name] = prev.get(u); if (name && names[names.length - 1] !== name) names.push(name); seq.push(nodes.get(p).c); u = p }
  seq.reverse(); names.reverse()
  return { coords: [CITY[a], ...seq, CITY[b]], km: dist.get(t), names, snap: [ds, dt] }
}
/* Douglas-Peucker in screen units */
function simplify(p, tol) {
  if (p.length < 3) return p
  const keep = new Uint8Array(p.length); keep[0] = keep[p.length - 1] = 1
  const st = [[0, p.length - 1]]
  while (st.length) {
    const [i, j] = st.pop(); let md = 0, mi = -1
    const [ax, ay] = p[i], [bx, by] = p[j], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1
    for (let m = i + 1; m < j; m++) { const d = Math.abs(dy * (p[m][0] - ax) - dx * (p[m][1] - ay)) / L; if (d > md) { md = d; mi = m } }
    if (md > tol) { keep[mi] = 1; st.push([i, mi], [mi, j]) }
  }
  return p.filter((_, i) => keep[i])
}
const d = (p) => 'M' + p.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')
const inView = ([x, y]) => x > -40 && x < W + 40 && y > -40 && y < H + 40

const lanes = {}
for (const [a, b] of LANES) {
  const r = route(a, b)
  const p = simplify(r.coords.map((c) => proj(c)), 0.7)
  lanes[`${a}-${b}`] = d(p)
  console.log(`${a}-${b}: ${Math.round(r.km * 0.621)} mi via I-${r.names.join(', I-')} (snap ${r.snap.map((s) => s.toFixed(1)).join('/')} km, ${p.length} pts)`)
}

/* background interstates in view */
let hw = ''
for (const { l } of lines) {
  const p = l.map((c) => proj(c)).filter(Boolean)
  if (!p.some(inView)) continue
  const s = simplify(p, 0.9)
  if (s.length > 1) hw += d(s)
}

const city = Object.fromEntries(Object.entries(CITY).map(([n, c]) => [n, proj(c).map((v) => +v.toFixed(1))]))
const ts = `/* Generated by scripts/build-lane-map.mjs. Do not edit by hand.
 * State borders and coastline: US Census Bureau cartographic boundaries 2017 (public domain),
 * via us-atlas v3 (ISC licence, Mike Bostock). Highways: Natural Earth 10m roads (public domain).
 * Projection: Albers equal-area conic for the US (d3 geoAlbersUsa), cropped to the Midwest and South. */
export const MAP_W = ${W}
export const MAP_H = ${H}
export const LAND = ${JSON.stringify(land)}
export const BORDERS = ${JSON.stringify(borders)}
export const HIGHWAYS = ${JSON.stringify(hw)}
export const CITY: Record<string, [number, number]> = ${JSON.stringify(city)}
export const LANE: Record<string, string> = ${JSON.stringify(lanes, null, 1)}
`
fs.writeFileSync(out, ts)
console.log('wrote', out, (ts.length / 1024).toFixed(1), 'KB')
