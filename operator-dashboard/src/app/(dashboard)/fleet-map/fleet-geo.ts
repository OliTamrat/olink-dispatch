/**
 * The Fleet map's own geography, built by scripts/build-fleet-basemap.mjs from public-domain data
 * (US Census Bureau states via us-atlas, Natural Earth roads and cities). No tile service, no key.
 * Both files load on demand from /public, so they never weigh on the page's JavaScript.
 */

export type LatLng = [number, number]

// GeoJSON as the build writes it; typed loosely because Leaflet takes it as is.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type FC = { type: 'FeatureCollection'; features: any[] }

export interface Basemap {
  source: string
  states: FC
  neighbours: FC
  interstates: FC
  highways: FC
  /** [lng, lat, name, abbreviation] */
  stateLabels: [number, number, string, string][]
  /** [lng, lat, interstate number] */
  shields: [number, number, string][]
  /** [lng, lat, name, population], largest first */
  /** [lng, lat, name, rank 1-5]: 1 shows at every zoom, 5 only close in */
  cities: [number, number, string, number][]
}

let basemapP: Promise<Basemap> | null = null
export function loadBasemap(): Promise<Basemap> {
  basemapP ??= fetch('/fleet-map/basemap.json').then(r => {
    if (!r.ok) throw new Error(`basemap ${r.status}`)
    return r.json()
  }).catch(e => { basemapP = null; throw e })
  return basemapP
}

/* ---- interstate routing, for drawing a load's line along the roads it would really use ---- */

interface Graph { nodes: Float64Array; adj: Int32Array[]; w: Float64Array[]; names: string[]; nm: Int32Array[] }

let graphP: Promise<Graph> | null = null
function loadGraph(): Promise<Graph> {
  graphP ??= fetch('/fleet-map/interstates.json').then(r => {
    if (!r.ok) throw new Error(`interstates ${r.status}`)
    return r.json()
  }).then((g: { names: string[]; nodes: number[]; edges: number[] }) => {
    const n = g.nodes.length / 2
    const a: number[][] = Array.from({ length: n }, () => [])
    const w: number[][] = Array.from({ length: n }, () => [])
    const nm: number[][] = Array.from({ length: n }, () => [])
    for (let i = 0; i < g.edges.length; i += 4) {
      const [x, y, km100, name] = [g.edges[i], g.edges[i + 1], g.edges[i + 2], g.edges[i + 3]]
      a[x].push(y); w[x].push(km100 / 100); nm[x].push(name)
      a[y].push(x); w[y].push(km100 / 100); nm[y].push(name)
    }
    return {
      nodes: Float64Array.from(g.nodes),
      adj: a.map(v => Int32Array.from(v)),
      w: w.map(v => Float64Array.from(v)),
      nm: nm.map(v => Int32Array.from(v)),
      names: g.names,
    }
  }).catch(e => { graphP = null; throw e })
  return graphP
}

export function km(a: LatLng, b: LatLng): number {
  const R = 6371, r = Math.PI / 180, dLa = (b[0] - a[0]) * r, dLo = (b[1] - a[1]) * r
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLo / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

function nearest(g: Graph, p: LatLng): [number, number] {
  let best = -1, bd = Infinity
  for (let i = 0; i < g.nodes.length / 2; i++) {
    const d = km(p, [g.nodes[2 * i + 1], g.nodes[2 * i]])
    if (d < bd) { bd = d; best = i }
  }
  return [best, bd]
}

/** Binary-heap Dijkstra over the interstate graph. */
function shortest(g: Graph, s: number, t: number): number[] | null {
  const n = g.nodes.length / 2
  const dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1)
  const hk: number[] = [], hv: number[] = []
  const push = (k: number, v: number) => {
    let i = hk.length; hk.push(k); hv.push(v)
    while (i > 0) { const p = (i - 1) >> 1; if (hk[p] <= hk[i]) break; [hk[p], hk[i]] = [hk[i], hk[p]]; [hv[p], hv[i]] = [hv[i], hv[p]]; i = p }
  }
  const pop = (): [number, number] => {
    const k = hk[0], v = hv[0], lk = hk.pop()!, lv = hv.pop()!
    if (hk.length) {
      hk[0] = lk; hv[0] = lv
      let i = 0
      for (;;) {
        const l = 2 * i + 1, r = l + 1; let m = i
        if (l < hk.length && hk[l] < hk[m]) m = l
        if (r < hk.length && hk[r] < hk[m]) m = r
        if (m === i) break
        ;[hk[m], hk[i]] = [hk[i], hk[m]]; [hv[m], hv[i]] = [hv[i], hv[m]]; i = m
      }
    }
    return [k, v]
  }
  dist[s] = 0; push(0, s)
  while (hk.length) {
    const [d, u] = pop()
    if (d > dist[u]) continue
    if (u === t) break
    const adj = g.adj[u], w = g.w[u]
    for (let j = 0; j < adj.length; j++) {
      const v = adj[j], nd = d + w[j]
      if (nd < dist[v]) { dist[v] = nd; prev[v] = u; push(nd, v) }
    }
  }
  if (dist[t] === Infinity) return null
  const path: number[] = []
  for (let u = t; u !== -1; u = prev[u]) { path.push(u); if (u === s) break }
  return path.reverse()
}

/** How far an end may sit from the nearest interstate before a straight line reads truer than a detour. */
const SNAP_LIMIT_KM = 90

/**
 * The path a truck would drive between two points along the interstates, as [lat, lng] points.
 * Short hops, and ends far from any interstate, draw straight instead: the network here is
 * interstates only, so a detour to reach one would be less true than a straight line.
 */
export async function interstatePath(a: LatLng, b: LatLng): Promise<{ path: LatLng[]; viaInterstates: boolean }> {
  const straight = { path: [a, b], viaInterstates: false }
  if (km(a, b) < 60) return straight
  const g = await loadGraph()
  const [s, ds] = nearest(g, a), [t, dt] = nearest(g, b)
  if (ds > SNAP_LIMIT_KM || dt > SNAP_LIMIT_KM || s === t) return straight
  const nodes = shortest(g, s, t)
  if (!nodes) return straight
  const pts: LatLng[] = nodes.map(i => [g.nodes[2 * i + 1], g.nodes[2 * i]])
  return { path: [a, ...pts, b], viaInterstates: true }
}
