"""Builds the Driver sign-in map art from the Dispatch dashboard's own basemap.

Reads operator-dashboard/public/fleet-map/basemap.json and interstates.json (US Census
states, Natural Earth roads and cities), projects a fixed window of the Southeast with
Web Mercator, clips and simplifies it, routes Atlanta -> Charlotte along the interstate
graph, and writes mobile/apps/driver/components/designs/fleetMapArt.ts.
Run:  python3 mobile/scripts/build-signin-map.py   (needs shapely)
"""
import heapq, json, math, os
from shapely.geometry import shape, box, LineString, mapping
from shapely.ops import unary_union

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
BASE = os.path.join(ROOT, 'operator-dashboard', 'public', 'fleet-map')
OUT = os.path.join(ROOT, 'mobile', 'apps', 'driver', 'components', 'designs', 'fleetMapArt.ts')

W, H = 400, 640
# Map window: px per degree of longitude, and where the Atlanta-Charlotte midpoint lands.
SCALE = 62.0
MID_LON, MID_LAT = (-84.39 + -80.84) / 2, (33.75 + 35.23) / 2
MID_X, MID_Y = 198.0, 460.0
A = '#B9A8FF'

def merc(lat):
    return math.degrees(math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)))

def px(lon, lat):
    return (MID_X + (lon - MID_LON) * SCALE, MID_Y - (merc(lat) - merc(MID_LAT)) * SCALE)

import shapely
def P(g):
    return shapely.transform(g, lambda c: [px(x, y) for x, y in c])

PAD = 40
FRAME = box(-PAD, -PAD, W + PAD, H + PAD)

def f1(v):
    s = f'{v:.1f}'
    return s[:-2] if s.endswith('.0') else s

def ring_d(coords, close):
    pts = list(coords)
    if close and len(pts) > 1 and pts[0] == pts[-1]:
        pts = pts[:-1]
    out = 'M' + ' '.join(f'{f1(x)} {f1(y)}' for x, y in pts[:1])
    out += ''.join('L' + f'{f1(x)} {f1(y)}' for x, y in pts[1:])
    return out + ('Z' if close else '')

def geom_d(g, close):
    if g.is_empty:
        return ''
    t = g.geom_type
    if t == 'Polygon':
        return ''.join(ring_d(r.coords, True) for r in [g.exterior, *g.interiors])
    if t == 'LineString':
        return ring_d(g.coords, False)
    if t == 'LinearRing':
        return ring_d(g.coords, True)
    if t.startswith('Multi') or t == 'GeometryCollection':
        return ''.join(geom_d(p, close) for p in g.geoms)
    return ''

base = json.load(open(os.path.join(BASE, 'basemap.json')))
graph = json.load(open(os.path.join(BASE, 'interstates.json')))

# Land and state lines
polys = []
for f in base['states']['features']:
    g = P(shape(f['geometry'])).intersection(FRAME)
    if not g.is_empty:
        polys.append(g.simplify(0.7, preserve_topology=True))
land = unary_union(polys)
land_d = geom_d(land, True)
lines = unary_union([p.boundary for p in polys]).intersection(FRAME)
# drop the coastline from the state lines: keep only boundaries shared with another state
coast = land.boundary
inner = lines.difference(coast.buffer(0.6))
state_d = geom_d(inner.simplify(0.5), False)

def roads(key, simp):
    out = []
    for f in base[key]['features']:
        g = P(shape(f['geometry'])).intersection(FRAME)
        if not g.is_empty:
            out.append(g.simplify(simp))
    return geom_d(unary_union(out), False) if out else ''
inter_d = roads('interstates', 0.6)
hwy_d = roads('highways', 0.8)

inside = lambda x, y, m=0: -m <= x <= W + m and -m <= y <= H + m

# Route: Atlanta -> Charlotte on the interstate graph (same graph the dashboard routes on)
nodes = graph['nodes']; edges = graph['edges']
N = len(nodes) // 2
adj = [[] for _ in range(N)]
for i in range(0, len(edges), 4):
    a, b, w = edges[i], edges[i + 1], edges[i + 2]
    adj[a].append((b, w)); adj[b].append((a, w))
def nearest(lon, lat):
    best, bi = 1e18, -1
    for i in range(N):
        d = (nodes[2 * i] - lon) ** 2 + (nodes[2 * i + 1] - lat) ** 2
        if d < best:
            best, bi = d, i
    return bi
def shortest(s, t):
    dist = {s: 0}; prev = {}; pq = [(0, s)]
    while pq:
        d, u = heapq.heappop(pq)
        if u == t:
            break
        if d > dist.get(u, 1e18):
            continue
        for v, w in adj[u]:
            nd = d + w
            if nd < dist.get(v, 1e18):
                dist[v] = nd; prev[v] = u; heapq.heappush(pq, (nd, v))
    path = [t]
    while path[-1] != s:
        path.append(prev[path[-1]])
    return path[::-1]
ATL, CLT = (-84.39, 33.75), (-80.84, 35.23)
ids = shortest(nearest(*ATL), nearest(*CLT))
route = LineString([px(nodes[2 * i], nodes[2 * i + 1]) for i in ids]).simplify(0.6)
route_pts = list(route.coords)
seglen = [math.dist(route_pts[i], route_pts[i + 1]) for i in range(len(route_pts) - 1)]
total = sum(seglen)
def along(t):
    target = t * total
    for i, L in enumerate(seglen):
        if target <= L:
            k = target / L if L else 0
            (x0, y0), (x1, y1) = route_pts[i], route_pts[i + 1]
            return x0 + (x1 - x0) * k, y0 + (y1 - y0) * k
        target -= L
    return route_pts[-1]
PROGRESS = 0.58
truck = along(PROGRESS)
route_d = ring_d(route_pts, False)

cities = []
WANT = {'Atlanta', 'Charlotte', 'Greenville', 'Columbia', 'Augusta', 'Chattanooga', 'Knoxville', 'Asheville',
        'Macon', 'Spartanburg', 'Athens', 'Savannah', 'Birmingham', 'Greensboro', 'Raleigh', 'Charleston', 'Montgomery'}
for lon, lat, name, rank in base['cities']:
    x, y = px(lon, lat)
    if name in WANT and inside(x, y, -6) and not (name == 'Charleston' and lat > 36) and not (name == 'Athens' and lon > -80):
        cities.append([round(x, 1), round(y, 1), name, rank, 7])

shields, seen = [], {}
for lon, lat, num in base['shields']:
    x, y = px(lon, lat)
    if inside(x, y, -14) and route.distance(LineString([(x - 10, y), (x + 10, y)])) > 9 and num in {'85', '20', '75', '26', '77', '40', '16', '95', '59', '65', '81'}:
        if all(math.dist((x, y), s[:2]) > 70 for s in shields):
            shields.append([round(x, 1), round(y, 1), num])

labels = []
for lon, lat, name, ab in base['stateLabels']:
    x, y = px(lon, lat)
    if inside(x, y, -20) and all(math.dist((x, y), c[:2]) > 34 for c in cities):
        labels.append([round(x, 1), round(y, 1), ab])

# Two more drivers in the fleet, parked at towns on the map (available)
others = []
for nm in ('Columbia', 'Chattanooga', 'Macon'):
    for c in cities:
        if c[2] == nm:
            others.append([c[0], c[1]])

# Labels clear of the pins: a city with a pin or a stop gets its label pushed past it;
# the city under the truck loses its label (the truck is the point there).
pinned = {c[2] for c in cities if any(abs(c[0] - o[0]) < 1 and abs(c[1] - o[1]) < 1 for o in others)}
for c in cities:
    if math.dist(c[:2], truck) < 16:
        c[4] = None
    elif c[2] in pinned or math.dist(c[:2], route_pts[0]) < 14 or math.dist(c[:2], route_pts[-1]) < 14:
        c[4] = 15

# A label that would run off the right edge goes
for c in cities:
    if c[4] is not None and c[0] + c[4] + len(c[2]) * 6.6 > W - 4:
        c[4] = None

ts = f"""// Generated by mobile/scripts/build-signin-map.py from the Dispatch dashboard's basemap
// (US Census states via us-atlas; Natural Earth roads and cities). Do not edit by hand.
export const MAP_W = {W}
export const MAP_H = {H}
export const LAND = {json.dumps(land_d)}
export const STATE_LINES = {json.dumps(state_d)}
export const INTERSTATES = {json.dumps(inter_d)}
export const HIGHWAYS = {json.dumps(hwy_d)}
/** Atlanta to Charlotte on the interstates, as the dashboard routes it. */
export const ROUTE = {json.dumps(route_d)}
export const ROUTE_LEN = {round(total, 1)}
/** Where the middle of the route sits in the art */
export const ROUTE_MID: [number, number] = [{f1(MID_X)}, {f1(MID_Y)}]
export const ROUTE_START: [number, number] = [{f1(route_pts[0][0])}, {f1(route_pts[0][1])}]
export const ROUTE_END: [number, number] = [{f1(route_pts[-1][0])}, {f1(route_pts[-1][1])}]
export const ROUTE_PROGRESS = {PROGRESS}
export const TRUCK: [number, number] = [{f1(truck[0])}, {f1(truck[1])}]
/** [x, y, name, rank 1-5, label offset to the right (null: no label)] */
export const CITIES: [number, number, string, number, number | null][] = {json.dumps(cities)}
/** [x, y, interstate number] */
export const SHIELDS: [number, number, string][] = {json.dumps(shields)}
/** [x, y, state abbreviation] */
export const STATE_LABELS: [number, number, string][] = {json.dumps(labels)}
/** Other drivers in the fleet, available */
export const OTHER_DRIVERS: [number, number][] = {json.dumps(others)}
"""
open(OUT, 'w').write(ts)
print('wrote', OUT, len(ts), 'bytes; route px', round(total), 'start', route_pts[0], 'end', route_pts[-1], 'truck', truck)
print('cities', [c[2] for c in cities]); print('shields', shields); print('labels', labels)
