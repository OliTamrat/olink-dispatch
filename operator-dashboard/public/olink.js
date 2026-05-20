/**
 * olink.js  — Auth · Theme · Nav · Sidebar · Live Map · Data loaders
 */

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const OLINK = {
  apiBase:   '/api/proxy',
  loginPage: '/login.html',
  nav: {
    'dashboard':  '/dashboard.html',
    'inbox':      '/inbox.html',
    'approvals':  '/approvals.html',
    'loads':      '/loads.html',
    'drivers':    '/drivers.html',
    'fleet map':  '#',
    'analytics':  '#',
    'settings':   '#',
    'support':    '#',
  },
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------
function getToken()    { return localStorage.getItem('olink_token') }
function clearToken()  { localStorage.removeItem('olink_token') }
function currentPage() { return window.location.pathname.split('/').pop() || '' }

;(function authGuard() {
  if (currentPage() === 'login.html' || currentPage() === '') return
  if (!getToken()) window.location.href = OLINK.loginPage
})()

// ---------------------------------------------------------------------------
// Authenticated fetch
// ---------------------------------------------------------------------------
async function apiFetch(path, opts = {}) {
  const token = getToken()
  const res = await fetch(`${OLINK.apiBase}${path}`, {
    ...opts,
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type':  'application/json',
      ...(opts.headers || {}),
    },
  })
  if (res.status === 401) { clearToken(); window.location.href = OLINK.loginPage; return null }
  try { return await res.json() } catch { return null }
}

// ---------------------------------------------------------------------------
// Theme  (dark | light | system)
// ---------------------------------------------------------------------------
const THEME_ICONS  = { dark: 'dark_mode', light: 'light_mode', system: 'brightness_auto' }
const THEME_CYCLE  = ['system', 'dark', 'light']

function getThemePref() { return localStorage.getItem('olink_theme') || 'system' }
function setThemePref(t){ localStorage.setItem('olink_theme', t) }

function isDarkNow() {
  const p = getThemePref()
  if (p === 'dark')  return true
  if (p === 'light') return false
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

function applyTheme(pref) {
  setThemePref(pref)
  document.documentElement.classList.toggle('dark', isDarkNow())

  const btn = document.getElementById('olink-theme-btn')
  if (btn) btn.querySelector('.material-symbols-outlined').textContent = THEME_ICONS[pref]

  if (window._olinkMap && window._olinkTileLayer) {
    window._olinkMap.removeLayer(window._olinkTileLayer)
    window._olinkTileLayer = makeTileLayer().addTo(window._olinkMap)
  }
}

function injectThemeToggle() {
  if (document.getElementById('olink-theme-btn')) return
  const header = document.querySelector('header')
  if (!header) return
  const right = header.querySelector('.flex.items-center.gap-3')
  if (!right) return

  const btn = document.createElement('button')
  btn.id = 'olink-theme-btn'
  btn.title = 'Toggle theme'
  btn.style.cssText = 'padding:6px;border-radius:6px;cursor:pointer;border:none;background:transparent;color:#c4c5d5;display:flex;align-items:center'
  btn.innerHTML = `<span class="material-symbols-outlined" style="font-size:20px">${THEME_ICONS[getThemePref()]}</span>`
  btn.addEventListener('click', () => {
    const next = THEME_CYCLE[(THEME_CYCLE.indexOf(getThemePref()) + 1) % 3]
    applyTheme(next)
  })
  right.insertBefore(btn, right.firstChild)
}

window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (getThemePref() === 'system') applyTheme('system')
})

// Apply immediately to prevent flash
applyTheme(getThemePref())

// ---------------------------------------------------------------------------
// Sidebar slide toggle
// ---------------------------------------------------------------------------
function initSidebar() {
  const sidebar = document.querySelector('aside')
  const main    = document.querySelector('main')
  const header  = document.querySelector('header')
  if (!sidebar || !main) return

  // Make sidebar animate
  sidebar.style.transition = 'transform 0.28s cubic-bezier(0.4,0,0.2,1)'

  let open = true // desktop default: open

  function setSidebar(show) {
    open = show
    sidebar.style.transform = show ? 'translateX(0)' : 'translateX(-100%)'
    // Shift main + header on desktop
    const shift = show ? '' : 'margin-left:0'
    if (main)   main.style.marginLeft   = show ? '' : '0'
    if (header) header.style.marginLeft = show ? '' : '0'
    if (header) header.style.width      = show ? '' : '100%'
    localStorage.setItem('olink_sidebar', show ? '1' : '0')
  }

  // Restore saved state
  const saved = localStorage.getItem('olink_sidebar')
  if (saved === '0') setSidebar(false)

  // Inject hamburger button into header
  const headerLeft = header ? header.querySelector('.flex.items-center.gap-6, .flex.items-center') : null
  if (headerLeft) {
    const ham = document.createElement('button')
    ham.id = 'olink-sidebar-btn'
    ham.title = 'Toggle sidebar'
    ham.style.cssText = 'padding:6px;border-radius:6px;cursor:pointer;border:none;background:transparent;color:#c4c5d5;display:flex;align-items:center;flex-shrink:0'
    ham.innerHTML = '<span class="material-symbols-outlined" style="font-size:22px">menu</span>'
    ham.addEventListener('click', () => setSidebar(!open))
    headerLeft.insertBefore(ham, headerLeft.firstChild)
  }

  // Close on overlay click (mobile)
  const overlay = document.createElement('div')
  overlay.id = 'sidebar-overlay'
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:49;display:none'
  overlay.addEventListener('click', () => setSidebar(false))
  document.body.appendChild(overlay)

  // Show overlay only on narrow screens
  const mq = window.matchMedia('(max-width: 768px)')
  function handleMq(e) {
    overlay.style.display = (e.matches && open) ? 'block' : 'none'
  }
  mq.addEventListener('change', handleMq)
}

// ---------------------------------------------------------------------------
// Navigation wiring
// ---------------------------------------------------------------------------
function wireNav() {
  document.querySelectorAll('nav a').forEach(a => {
    // Use only the label span, not the material icon span
    const labelSpan = a.querySelector('span:not(.material-symbols-outlined)')
    const text = (labelSpan ? labelSpan.textContent : a.textContent).trim().toLowerCase()

    for (const [key, url] of Object.entries(OLINK.nav)) {
      if (text === key || text.includes(key)) {
        if (url !== '#') a.href = url
        break
      }
    }
  })

  // Highlight active link
  const page = currentPage()
  document.querySelectorAll('nav a').forEach(a => {
    if (a.href && a.href.endsWith(page)) {
      a.classList.add('text-secondary', 'font-bold', 'border-r-2', 'border-secondary', 'bg-surface-container-high')
      a.classList.remove('text-on-surface-variant')
    }
  })
}

// ---------------------------------------------------------------------------
// Live Map  (Leaflet + CartoDB free tiles — no API key)
// ---------------------------------------------------------------------------
function makeTileLayer() {
  const dark = isDarkNow()
  const url  = dark
    ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
    : 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png'
  return L.tileLayer(url, { attribution: '© CartoDB', maxZoom: 18 })
}

function loadLeaflet() {
  return new Promise((resolve, reject) => {
    if (window.L) { resolve(); return }
    const css  = Object.assign(document.createElement('link'),  { rel: 'stylesheet', href: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css' })
    const scr  = Object.assign(document.createElement('script'), { src: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js' })
    scr.onload  = resolve
    scr.onerror = reject
    document.head.append(css, scr)
  })
}

function pinIcon(initials, color) {
  return L.divIcon({
    className: '',
    iconSize:   [38, 38],
    iconAnchor: [19, 19],
    popupAnchor:[0, -22],
    html: `
      <div style="position:relative;width:38px;height:38px">
        <div style="
          position:absolute;inset:0;border-radius:50%;
          border:2px solid ${color};opacity:.35;
          animation:olinkPulse 2.2s infinite ease-out;
        "></div>
        <div style="
          position:absolute;inset:3px;border-radius:50%;
          background:#171f33;border:2.5px solid ${color};
          display:flex;align-items:center;justify-content:center;
          font:700 11px/1 Inter,sans-serif;color:${color};
          box-shadow:0 0 12px ${color}60;
        ">${initials}</div>
      </div>`,
  })
}

async function initLiveMap() {
  const section = document.querySelector('section.flex-1.relative')
  if (!section || document.getElementById('olink-live-map')) return   // already init'd

  await loadLeaflet()

  // Pulse animation
  if (!document.getElementById('olink-map-css')) {
    const s = document.createElement('style')
    s.id = 'olink-map-css'
    s.textContent = `
      @keyframes olinkPulse {
        0%  { transform:scale(1);   opacity:.35 }
        70% { transform:scale(2);   opacity:0 }
        100%{ transform:scale(1);   opacity:0 }
      }
      #olink-live-map .leaflet-control-attribution { font-size:10px; opacity:.5 }
    `
    document.head.appendChild(s)
  }

  // ---- Remove static Stitch map elements, keep aside + attention card ----
  // (SVGElement.className returns SVGAnimatedString, not a plain string — handle both)
  function getClass(el) {
    return typeof el.className === 'string' ? el.className : (el.className.baseVal || '')
  }

  const toRemove = Array.from(section.children).filter(el =>
    el.tagName !== 'ASIDE' && !getClass(el).includes('right-margin-desktop')
  )
  toRemove.forEach(el => el.remove())

  // ---- Insert Leaflet container ----
  const mapDiv = Object.assign(document.createElement('div'), { id: 'olink-live-map' })
  mapDiv.style.cssText = 'position:absolute;top:0;right:0;bottom:0;left:0;z-index:1'
  section.insertBefore(mapDiv, section.firstChild)

  // Remove static bg color so map shows through
  section.style.background = 'transparent'

  // ---- Init map ----
  const map = L.map('olink-live-map', { center: [37.8, -96], zoom: 5, zoomControl: false })
  L.control.zoom({ position: 'bottomleft' }).addTo(map)
  window._olinkMap       = map
  window._olinkTileLayer = makeTileLayer().addTo(map)
  setTimeout(() => map.invalidateSize(), 300)   // force resize after layout settles

  // ---- Sample drivers (US freight corridors — real ELD GPS in Phase 2) ----
  const STATUS_COLOR = { 'on-load': '#3B82F6', 'available': '#10B981', 'idle': '#F59E0B', 'critical': '#EF4444' }
  const drivers = [
    { name: 'Jose Martinez',  init: 'JM', lat: 32.78, lng: -96.80, status: 'on-load',   city: 'Dallas, TX',      load: 'L-84920 → Memphis, TN' },
    { name: 'Roy Thompson',   init: 'RT', lat: 33.75, lng: -84.39, status: 'available', city: 'Atlanta, GA',     load: 'Available for dispatch' },
    { name: 'Mike Nguyen',    init: 'MN', lat: 29.76, lng: -95.37, status: 'idle',      city: 'Houston, TX',     load: 'Idle — 2h no check-in' },
    { name: 'Sara Williams',  init: 'SW', lat: 39.09, lng: -94.58, status: 'on-load',   city: 'Kansas City, MO', load: 'L-84919 → Chicago, IL' },
    { name: 'Dan Brooks',     init: 'DB', lat: 41.85, lng: -87.65, status: 'available', city: 'Chicago, IL',     load: 'Available for dispatch' },
  ]

  drivers.forEach(d => {
    const color = STATUS_COLOR[d.status] || '#8e909f'
    const popup = `<div style="font:13px/1.5 Inter,sans-serif;min-width:140px">
      <b style="color:#dae2fd">${d.name}</b><br>
      <span style="color:#8e909f;font-size:11px">${d.city}</span><br>
      <span style="color:${color};font-size:11px;font-weight:600;text-transform:capitalize">${d.status.replace('-',' ')}</span><br>
      <span style="color:#c4c5d5;font-size:11px">${d.load}</span>
    </div>`
    L.marker([d.lat, d.lng], { icon: pinIcon(d.init, color) }).addTo(map).bindPopup(popup)
  })

  // Active routes
  L.polyline([[32.78,-96.80],[35.15,-90.05]], { color:'#4cd7f6', weight:2, dashArray:'8 4', opacity:.7 }).addTo(map)
  L.polyline([[39.09,-94.58],[41.85,-87.65]], { color:'#10B981', weight:2, dashArray:'8 4', opacity:.7 }).addTo(map)
}

// ---------------------------------------------------------------------------
// Inbox data loader
// ---------------------------------------------------------------------------
const INTENT_MAP = {
  load_offer:        { label: 'Load Offer',   bg: '#1e40af', color: '#a8b8ff' },
  info_request:      { label: 'Info Request', bg: '#222a3d', color: '#c4c5d5', border: '1px solid #1E293B' },
  check_call:        { label: 'Check Call',   bg: '#222a3d', color: '#c4c5d5', border: '1px solid #1E293B' },
  document_request:  { label: 'Doc Request',  bg: '#222a3d', color: '#c4c5d5', border: '1px solid #1E293B' },
  rate_confirmation: { label: 'Rate Confirm', bg: 'rgba(76,215,246,.1)', color: '#4cd7f6', border: '1px solid rgba(76,215,246,.3)' },
  other:             { label: 'Other',        bg: '#222a3d', color: '#c4c5d5', border: '1px solid #1E293B' },
}

function fmtTime(iso) {
  if (!iso) return ''
  const d = new Date(iso), diff = Math.floor((Date.now()-d)/86400000)
  if (diff===0) return d.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})
  if (diff===1) return 'Yesterday'
  return d.toLocaleDateString([],{month:'short',day:'numeric'})
}

function badgePill(color, text, icon='') {
  return `<span style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;
    border:1px solid ${color};color:${color};padding:2px 8px;border-radius:4px;
    display:inline-flex;align-items:center;gap:4px;white-space:nowrap">
    ${icon ? `<span class="material-symbols-outlined" style="font-size:12px">${icon}</span>` : `<span style="width:6px;height:6px;border-radius:50%;background:${color};display:inline-block"></span>`}
    ${text}</span>`
}

const STATUS_BADGE = {
  auto_replied:      badgePill('#10B981','Auto-Replied','smart_toy'),
  awaiting_approval: badgePill('#EF4444','Requires Action'),
  classifying:       badgePill('#F59E0B','Classifying'),
  escalated:         badgePill('#F59E0B','Escalated'),
  rejected:          badgePill('#8e909f','Rejected'),
}

function inboxRow(t) {
  const intent = INTENT_MAP[t.intent] || INTENT_MAP.other
  const status = STATUS_BADGE[t.status] || STATUS_BADGE.escalated
  const initials = ((t.broker_email||'').split('@')[1]||'??').split('.')[0].slice(0,3).toUpperCase()
  const from     = (t.broker_email||'Unknown').split('@')[0].replace(/[._]/g,' ')
  const bold     = t.status==='awaiting_approval'

  return `<div class="hover-action-row grid grid-cols-[48px_1fr_2fr_120px_100px] gap-4 px-4 h-[48px] items-center border-b border-surface-border/50 hover:bg-surface-variant transition-colors group cursor-pointer relative" data-id="${t.id}">
    <div class="flex items-center justify-center"><input class="rounded border-surface-border bg-transparent text-secondary" type="checkbox"/></div>
    <div class="flex items-center gap-3">
      <div style="width:24px;height:24px;border-radius:4px;background:#1e40af;display:flex;align-items:center;justify-content:center;font-size:9px;font-weight:700;color:#a8b8ff;flex-shrink:0">${initials}</div>
      <span class="font-body-sm truncate" style="${bold?'font-weight:600;color:#dae2fd':'color:#c4c5d5'}">${from}</span>
    </div>
    <div class="flex items-center gap-3 overflow-hidden" style="${bold?'':'opacity:.8'}">
      <span style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;padding:2px 8px;border-radius:4px;white-space:nowrap;background:${intent.bg};color:${intent.color};${intent.border||''}">${intent.label}</span>
      <span class="font-body-sm truncate" style="${bold?'color:#dae2fd':'color:#c4c5d5'}">${t.subject||'(no subject)'}</span>
    </div>
    <div>${status}</div>
    <div class="text-right font-data-mono text-data-mono text-on-surface-variant">${fmtTime(t.created_at)}</div>
    <div class="hover-actions absolute right-4 top-1/2 -translate-y-1/2 flex items-center gap-1 bg-surface-variant pl-4 shadow-[-16px_0_16px_#2d3449]">
      <button class="p-1 rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-border" title="View"><span class="material-symbols-outlined" style="font-size:18px">forum</span></button>
      ${bold?`<button class="p-1 rounded hover:bg-surface-border" style="color:#10B981" title="Approve" onclick="window.location.href='/approvals.html'"><span class="material-symbols-outlined" style="font-size:18px">check_circle</span></button>`:''}
      <button class="p-1 rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-border" title="Archive"><span class="material-symbols-outlined" style="font-size:18px">archive</span></button>
    </div>
  </div>`
}

async function loadInbox() {
  const container = document.querySelector('.flex-1.overflow-y-auto')
  if (!container) return
  container.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:80px;color:#8e909f;font-size:13px">Loading…</div>'

  const threads = await apiFetch('/operator/inbox')
  if (!threads) return

  container.innerHTML = threads.length
    ? threads.map(inboxRow).join('')
    : '<div style="display:flex;align-items:center;justify-content:center;height:80px;color:#8e909f;font-size:13px">No threads yet.</div>'

  const pending = threads.filter(t=>t.status==='awaiting_approval').length
  document.querySelectorAll('nav a').forEach(a => {
    if ((a.querySelector('span:not(.material-symbols-outlined)')||a).textContent.trim().toLowerCase().includes('inbox')) {
      const b = a.querySelector('.rounded-full,[class*=rounded-full]')
      if (b) b.textContent = String(pending || threads.length)
    }
  })
}

// ---------------------------------------------------------------------------
// Approvals data loader
// ---------------------------------------------------------------------------
let _q = [], _qi = 0

function approvalCard(item) {
  const ctx = item.context || {}
  return `<div style="display:flex;flex-direction:column;height:100%">
    <div style="height:3px;background:linear-gradient(90deg,#4cd7f6,#1e40af)"></div>
    <div style="padding:24px 32px;flex:1;display:flex;flex-direction:column;gap:16px;overflow:auto">
      <div style="display:flex;justify-content:space-between;border-bottom:1px solid #1E293B;padding-bottom:16px">
        <div>
          <div style="display:flex;gap:8px;margin-bottom:8px">
            <span style="font-family:'JetBrains Mono',monospace;font-size:13px;color:#4cd7f6;background:rgba(76,215,246,.1);padding:2px 8px;border-radius:4px">${item.id.slice(0,8).toUpperCase()}</span>
            <span style="font-size:11px;font-weight:700;text-transform:uppercase;border:1px solid rgba(245,158,11,.4);color:#F59E0B;padding:2px 8px;border-radius:4px">Awaiting Approval</span>
          </div>
          <h3 style="font-size:18px;font-weight:700;color:#dae2fd;margin:0 0 4px">${item.subject||'(no subject)'}</h3>
          <p style="font-size:12px;color:#8e909f;margin:0">From: ${item.broker_email||'Unknown'}</p>
        </div>
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#8e909f">${(ctx.intent||item.intent||'load offer').replace('_',' ')}</div>
      </div>
      <div>
        <p style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:#8e909f;margin:0 0 8px">Email Preview</p>
        <div style="background:#0b1326;border:1px solid #1E293B;border-radius:8px;padding:16px;font-size:13px;color:#c4c5d5;white-space:pre-wrap;line-height:1.5">${ctx.body_preview||'(no preview)'}</div>
      </div>
      <div>
        <p style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:#8e909f;margin:0 0 8px">Draft Reply</p>
        <textarea id="draft-reply-text" rows="5"
          style="width:100%;background:#0b1326;border:1px solid #1E293B;border-radius:8px;padding:16px;font-size:13px;color:#dae2fd;resize:none;outline:none;box-sizing:border-box;font-family:Inter,sans-serif;transition:border-color .15s"
          onfocus="this.style.borderColor='#4cd7f6'" onblur="this.style.borderColor='#1E293B'"
        >${item.draft_reply||''}</textarea>
      </div>
    </div>
  </div>`
}

async function loadApprovals() {
  const c1 = document.getElementById('card-1')
  if (!c1) return
  _q  = await apiFetch('/operator/approvals') || []
  _qi = 0
  renderStack()

  window.handleAction = async (type) => {
    const item = _q[_qi]
    if (!item) return
    const c = document.getElementById('card-1')
    if (!c || c.style.display==='none') return
    c.classList.add(type==='approve' ? 'fly-out-right' : 'fly-out-left')

    const draft = document.getElementById('draft-reply-text')
    const edited = draft ? draft.value : null
    const isEdited = edited && edited !== item.draft_reply

    try {
      await apiFetch(
        isEdited ? `/operator/approvals/${item.id}/edit` : `/operator/approvals/${item.id}/${type}`,
        { method:'POST', body: JSON.stringify(isEdited ? { edited_reply: edited } : {}) }
      )
    } catch(e) { console.error(e) }

    setTimeout(() => {
      c.style.display='none'
      c.classList.remove('fly-out-right','fly-out-left')
      _qi++; renderStack()
    }, 300)
  }
}

function renderStack() {
  const c1=document.getElementById('card-1'), c2=document.getElementById('card-2')
  const c3=document.getElementById('card-3'), empty=document.getElementById('empty-state')
  const rem = _q.slice(_qi)
  if (!rem.length) {
    ;[c1,c2,c3].forEach(c=>c&&(c.style.display='none'))
    if (empty) { empty.classList.remove('hidden'); empty.style.display='flex' }
    document.title='Approvals (0) — Olink Dispatch'; return
  }
  if (c1) { c1.style.display=''; c1.innerHTML=approvalCard(rem[0]) }
  if (c2) { c2.style.display = rem[1]?'':'none'; if(rem[1]) c2.innerHTML=`<div style="padding:48px;text-align:center;color:#8e909f;font:13px 'JetBrains Mono',monospace;opacity:.6">${rem[1].subject||'NEXT ITEM'}</div>` }
  if (c3) { c3.style.display = rem[2]?'':'none'; if(rem[2]) c3.innerHTML=`<div style="padding:48px;text-align:center;color:#8e909f;font:13px 'JetBrains Mono',monospace;opacity:.3">${rem[2].subject||'ITEM 3'}</div>` }
  document.title=`Approvals (${rem.length}) — Olink Dispatch`
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------
async function loadDashboard() {
  // Start map FIRST — don't wait on API
  initLiveMap().catch(console.error)

  const [threads, approvals] = await Promise.all([
    apiFetch('/operator/inbox'),
    apiFetch('/operator/approvals'),
  ])
  if (!threads || !approvals) return

  // Update inbox count badge
  document.querySelectorAll('nav a').forEach(a => {
    const lbl = a.querySelector('span:not(.material-symbols-outlined)')
    if (lbl && lbl.textContent.trim().toLowerCase().includes('inbox')) {
      const b = a.querySelector('.rounded-full,[class*="rounded-full"]')
      if (b) b.textContent = String(threads.length)
    }
  })
}

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------
document.addEventListener('DOMContentLoaded', () => {
  applyTheme(getThemePref())
  wireNav()
  injectThemeToggle()
  initSidebar()

  const page = currentPage()
  if (page==='dashboard.html') loadDashboard()
  if (page==='inbox.html')     loadInbox()
  if (page==='approvals.html') loadApprovals()
})

// Login helper for login.html
window.olinkLogin = async (email, password) => {
  const body = new URLSearchParams({ username: email, password })
  const res  = await fetch(`${OLINK.apiBase}/auth/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString(),
  })
  let data; try { data=await res.json() } catch { throw new Error('Server error — try again') }
  if (!res.ok) throw new Error(data.detail||'Invalid email or password')
  localStorage.setItem('olink_token', data.access_token)
  return data
}
