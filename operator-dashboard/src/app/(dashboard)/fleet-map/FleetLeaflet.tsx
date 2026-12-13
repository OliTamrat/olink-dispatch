'use client'

import { useEffect, useRef, useState } from 'react'
import { loadBasemap, type LatLng } from './fleet-geo'

// Leaflet is loaded from its CDN at runtime, like before, so it has no types here.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any

export type Bucket = 'on_load' | 'available' | 'off_duty'

export interface FleetPin {
  id: string
  init: string
  name: string
  bucket: Bucket
  lat: number
  lng: number
  stale: boolean
  /** Short age shown on a stale pin, e.g. "3h" or "126d". */
  age: string | null
  /** One-line hover text: name, status and GPS age. */
  tip: string
}

export interface RouteDraw {
  driverId: string
  pickup: LatLng | null
  delivery: LatLng | null
  /** Pickup to the truck, already driven. Null when the truck has not reached pickup or has no position. */
  done: LatLng[] | null
  /** What is left: truck to pickup to delivery, or pickup to delivery. */
  todo: LatLng[] | null
  pickupTip: string
  deliveryTip: string
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

function ensureLeaflet(): Promise<Any> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const w = window as any
  if (!document.getElementById('leaflet-css')) {
    const link = document.createElement('link')
    link.id = 'leaflet-css'; link.rel = 'stylesheet'
    link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'
    document.head.appendChild(link)
  }
  if (w.L) return Promise.resolve(w.L)
  return new Promise((res, rej) => {
    const s = document.createElement('script')
    s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'
    s.onload = () => res(w.L)
    s.onerror = rej
    document.head.appendChild(s)
  })
}

export default function FleetLeaflet({
  pins, routes, selectedId, focusTick, fitKey, onSelect, onBaseError, attribution,
}: {
  pins: FleetPin[]
  routes: RouteDraw[]
  selectedId: string | null
  /** Bumped when the list asks the map to fly to the selected driver. */
  focusTick: number
  /** Changes when the map should frame everything again (first data, filter change). */
  fitKey: string
  onSelect: (id: string | null) => void
  onBaseError?: () => void
  attribution: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<Any>(null)
  const L = useRef<Any>(null)
  const pinLayer = useRef<Any>(null)
  const routeLayer = useRef<Any>(null)
  const [ready, setReady] = useState(false)
  /** Re-runs the label declutter on the next frame. Set once the map exists. */
  const tidy = useRef<() => void>(() => {})
  const onSelectRef = useRef(onSelect)
  onSelectRef.current = onSelect
  const onBaseErrorRef = useRef(onBaseError)
  onBaseErrorRef.current = onBaseError

  /* map and basemap, once */
  useEffect(() => {
    let dead = false
    ensureLeaflet().then(Lf => {
      if (dead || !box.current || map.current) return
      L.current = Lf
      const narrow = box.current.clientWidth < 640
      const m = Lf.map(box.current, {
        center: [38.5, -96], zoom: narrow ? 3 : 4, minZoom: 3, maxZoom: 11, zoomSnap: 0.5,
        zoomControl: false, worldCopyJump: false, maxBounds: [[8, -175], [74, -45]], maxBoundsViscosity: 0.8,
        renderer: Lf.svg({ padding: 0.6 }),
      })
      map.current = m
      Lf.control.zoom({ position: 'bottomright' }).addTo(m)
      m.attributionControl.setPrefix('<a href="https://leafletjs.com" rel="noreferrer">Leaflet</a>')
      m.attributionControl.addAttribution(attribution)

      for (const [name, z] of [['fmBase', 200], ['fmRoads', 250], ['fmLabels', 360], ['fmRoutes', 420]] as const) {
        m.createPane(name).style.zIndex = String(z)
      }
      m.getPane('fmLabels').style.pointerEvents = 'none'

      const setZoomClass = () => {
        const z = m.getZoom(), el = m.getContainer()
        for (let i = 4; i <= 9; i++) el.classList.toggle(`zge${i}`, z >= i)
      }
      m.on('zoomend', setZoomClass); setZoomClass()
      m.on('click', () => onSelectRef.current(null))

      /* Labels in priority order. Cities come biggest first, so where two names
         would touch, the smaller city's label is the one left out at that zoom.
         Nothing is drawn under a truck pin or a pickup/delivery stop. */
      const cityEls: HTMLElement[] = [], shieldEls: HTMLElement[] = [], stateEls: HTMLElement[] = []
      let frame = 0
      const declutter = () => {
        frame = 0
        const box = m.getContainer() as HTMLElement
        const groups = [cityEls, shieldEls, stateEls]
        for (const g of groups) for (const el of g) el.classList.remove('fm-off')
        const taken: DOMRect[] = []
        box.querySelectorAll('.fm-pin, .fm-pin .age, .fm-stop').forEach(el => taken.push(el.getBoundingClientRect()))
        const pad = 3
        const hit = (r: DOMRect) => taken.some(o =>
          r.left < o.right + pad && r.right + pad > o.left && r.top < o.bottom + pad && r.bottom + pad > o.top)
        const view = box.getBoundingClientRect()
        for (const g of groups) for (const el of g) {
          const rs = Array.from(el.children).map(c => c.getBoundingClientRect()).filter(r => r.width > 0)
          if (!rs.length) continue
          if (rs.every(r => r.right < view.left || r.left > view.right || r.bottom < view.top || r.top > view.bottom)) continue
          if (rs.some(hit)) el.classList.add('fm-off')
          else taken.push(...rs)
        }
      }
      tidy.current = () => { if (!frame) frame = requestAnimationFrame(declutter) }
      m.on('zoomend moveend resize', () => tidy.current())

      pinLayer.current = Lf.layerGroup().addTo(m)
      routeLayer.current = Lf.layerGroup().addTo(m)

      loadBasemap().then(b => {
        if (dead) return
        Lf.geoJSON(b.neighbours, { pane: 'fmBase', interactive: false, style: () => ({ className: 'fm-nb' }) }).addTo(m)
        Lf.geoJSON(b.states, { pane: 'fmBase', interactive: false, style: () => ({ className: 'fm-st' }) }).addTo(m)
        Lf.geoJSON(b.highways, { pane: 'fmRoads', interactive: false, style: () => ({ className: 'fm-us' }) }).addTo(m)
        Lf.geoJSON(b.interstates, { pane: 'fmRoads', interactive: false, style: () => ({ className: 'fm-is' }) }).addTo(m)
        const labels = Lf.layerGroup().addTo(m)
        const lab = (lat: number, lng: number, html: string, cls: string, into: HTMLElement[]) => {
          const mk = Lf.marker([lat, lng], { pane: 'fmLabels', interactive: false, keyboard: false,
            icon: Lf.divIcon({ className: cls, html, iconSize: null }) }).addTo(labels)
          const el = mk.getElement()
          if (el) into.push(el)
        }
        for (const [lng, lat, name, abbr] of b.stateLabels)
          lab(lat, lng, `<span class="ab">${esc(abbr)}</span><span class="nm">${esc(name)}</span>`, 'fm-state', stateEls)
        for (const [lng, lat, n] of b.shields) lab(lat, lng, `<span>${esc(n)}</span>`, 'fm-shield', shieldEls)
        for (const [lng, lat, name, rank] of b.cities)
          lab(lat, lng, `<i></i><span>${esc(name)}</span>`, `fm-city r${rank}`, cityEls)
        tidy.current()
        document.fonts?.ready.then(() => tidy.current())
      }).catch(() => onBaseErrorRef.current?.())

      setTimeout(() => m.invalidateSize(), 200)
      setReady(true)
    })
    return () => { dead = true; map.current?.remove(); map.current = null }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /* routes */
  useEffect(() => {
    const Lf = L.current, layer = routeLayer.current
    if (!ready || !Lf || !layer) return
    layer.clearLayers()
    for (const r of routes) {
      const sel = r.driverId === selectedId
      const cls = sel ? ' is-sel' : ''
      if (r.todo && r.todo.length > 1) {
        Lf.polyline(r.todo, { pane: 'fmRoutes', interactive: false, className: `fm-rt-glow${cls}` }).addTo(layer)
        Lf.polyline(r.todo, { pane: 'fmRoutes', interactive: false, className: `fm-rt-todo${cls}` }).addTo(layer)
      }
      if (r.done && r.done.length > 1) {
        Lf.polyline(r.done, { pane: 'fmRoutes', interactive: false, className: `fm-rt-done${cls}` }).addTo(layer)
      }
      const stop = (at: LatLng | null, letter: string, tip: string) => {
        if (!at) return
        Lf.marker(at, {
          pane: 'fmRoutes', keyboard: false,
          icon: Lf.divIcon({ className: `fm-stop${cls}`, html: `<span>${letter}</span>`, iconSize: [22, 22], iconAnchor: [11, 11] }),
        }).bindTooltip(esc(tip), { direction: 'top', offset: [0, -10] })
          .on('click', (e: Any) => { Lf.DomEvent.stopPropagation(e); onSelectRef.current(r.driverId) })
          .addTo(layer)
      }
      stop(r.pickup, 'P', r.pickupTip)
      stop(r.delivery, 'D', r.deliveryTip)
    }
    tidy.current()
  }, [ready, routes, selectedId])

  /* driver pins */
  useEffect(() => {
    const Lf = L.current, layer = pinLayer.current
    if (!ready || !Lf || !layer) return
    layer.clearLayers()
    for (const p of pins) {
      const sel = p.id === selectedId
      const html =
        `<div class="fm-pin b-${p.bucket}${p.stale ? ' is-stale' : ''}${sel ? ' is-sel' : ''}">` +
        `<span class="dot">${esc(p.init)}</span>` +
        (p.stale && p.age ? `<span class="age">${esc(p.age)}</span>` : '') +
        `</div>`
      Lf.marker([p.lat, p.lng], {
        icon: Lf.divIcon({ className: 'fm-pin-wrap', html, iconSize: [40, 40], iconAnchor: [20, 20] }),
        zIndexOffset: sel ? 1000 : p.stale ? -100 : 0,
        title: p.tip, alt: p.tip, riseOnHover: true,
      })
        .bindTooltip(esc(p.tip), { direction: 'top', offset: [0, -18] })
        .on('click', (e: Any) => { Lf.DomEvent.stopPropagation(e); onSelectRef.current(p.id) })
        .addTo(layer)
    }
    tidy.current()
  }, [ready, pins, selectedId])

  /* frame everything shown */
  useEffect(() => {
    const m = map.current, Lf = L.current
    if (!ready || !m || !Lf) return
    const pts: LatLng[] = pins.map(p => [p.lat, p.lng])
    for (const r of routes) { if (r.pickup) pts.push(r.pickup); if (r.delivery) pts.push(r.delivery) }
    if (!pts.length) return
    if (pts.length === 1) { m.setView(pts[0], 6); return }
    m.fitBounds(Lf.latLngBounds(pts), { padding: [48, 48], maxZoom: 7 })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, fitKey])

  /* fly to the driver picked in the list */
  useEffect(() => {
    const m = map.current
    if (!ready || !m || !focusTick || !selectedId) return
    const p = pins.find(x => x.id === selectedId)
    const r = routes.find(x => x.driverId === selectedId)
    const Lf = L.current
    if (r && Lf && (r.pickup || r.delivery)) {
      const pts: LatLng[] = [r.pickup, r.delivery, p ? [p.lat, p.lng] as LatLng : null].filter(Boolean) as LatLng[]
      m.flyToBounds(Lf.latLngBounds(pts), { padding: [60, 60], maxZoom: 8, duration: 0.6 })
    } else if (p) {
      m.flyTo([p.lat, p.lng], Math.max(m.getZoom(), 7), { duration: 0.6 })
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, focusTick])

  return (
    <div className="fm-map absolute inset-0">
      <div ref={box} className="absolute inset-0" />
    </div>
  )
}
