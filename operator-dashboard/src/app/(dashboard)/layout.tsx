'use client'

import { t } from '@/lib/i18n'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Sidebar from '@/components/Sidebar'
import Header  from '@/components/Header'
import RenewalWall from '@/components/RenewalWall'
import { useScrollLock } from '@/lib/scrollLock'
import { api, type StaffRole } from '@/lib/api'
import { connect, disconnect, subscribe } from '@/lib/sse'

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const [collapsed,    setCollapsed]    = useState(false)
  const [sidebarOpen,  setSidebarOpen]  = useState(false)
  const [role, setRole] = useState<StaffRole | null>(null)
  const [isMobile,     setIsMobile]     = useState(false)
  const [counts,       setCounts]       = useState({ inbox: 0, approvals: 0 })
  const [authed,       setAuthed]       = useState(false)
  const [carrierName,  setCarrierName]  = useState('')
  const [carrierLogo,  setCarrierLogo]  = useState<string | null>(null)

  useEffect(() => {
    function checkMobile() { setIsMobile(window.innerWidth < 768) }
    checkMobile()
    window.addEventListener('resize', checkMobile)
    return () => window.removeEventListener('resize', checkMobile)
  }, [])

  // Escape closes the mobile navigation drawer.
  useEffect(() => {
    if (!sidebarOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setSidebarOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sidebarOpen])

  // The phone menu holds the page still behind it, like any other panel.
  useScrollLock(isMobile && sidebarOpen)

  const sidebarW = isMobile ? 0 : (collapsed ? 60 : 220)

  useEffect(() => {
    if (!localStorage.getItem('olink_token')) {
      router.replace('/login')
      return
    }
    setAuthed(true)

    // Fetch nav badge counts
    Promise.all([api.inbox(), api.approvals()]).then(([threads, approvals]) => {
      setCounts({
        inbox:     threads.filter(t => t.status === 'awaiting_approval').length,
        approvals: approvals.length,
      })
    }).catch(() => {})

    // Store user name for header; set carrier name for sidebar
    api.me().then(me => {
      localStorage.setItem('olink_user', me.full_name || me.email || 'Operator')
      setCarrierName(me.carrier_name || '')
      setRole(me.role)
    }).catch(() => {})

    // The carrier's own logo, in the top bar and the account menu. Settings announces a change, so it
    // shows without a reload.
    api.branding.get().then(b => setCarrierLogo(b.logo_url)).catch(() => {})
    const onBranding = (e: Event) => setCarrierLogo((e as CustomEvent<{ logo_url: string | null }>).detail.logo_url)
    window.addEventListener('olink:branding', onBranding)

    // SSE real-time push
    connect()
    const unsub1 = subscribe('approval_new', () => {
      setCounts(c => ({ ...c, approvals: c.approvals + 1 }))
    })
    const unsub2 = subscribe('approval_resolved', () => {
      setCounts(c => ({ ...c, approvals: Math.max(0, c.approvals - 1) }))
    })
    const unsub3 = subscribe('inbox_new', () => {
      setCounts(c => ({ ...c, inbox: c.inbox + 1 }))
    })
    return () => { unsub1(); unsub2(); unsub3(); disconnect(); window.removeEventListener('olink:branding', onBranding) }
  }, [router])

  if (!authed) return null

  return (
    <div className="min-h-screen font-sans">
      <Sidebar
        collapsed={collapsed}
        onToggle={() => isMobile ? setSidebarOpen(false) : setCollapsed(c => !c)}
        counts={counts}
        carrierName={carrierName}
        role={role}
        isMobile={isMobile}
        mobileOpen={sidebarOpen}
        onMobileClose={() => setSidebarOpen(false)}
      />
      {/* Mobile backdrop — a real control, so the drawer can be dismissed
          without a pointer. */}
      {isMobile && sidebarOpen && (
        <button
          type="button"
          aria-label={t('Close navigation')}
          tabIndex={-1}
          className="fixed inset-0 bg-black/60 z-[9995] cursor-default"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <Header
        sidebarWidth={sidebarW}
        pendingApprovals={counts.approvals}
        pendingInbox={counts.inbox}
        onMenuToggle={() => setSidebarOpen(o => !o)}
        isMobile={isMobile}
        carrierName={carrierName}
        carrierLogo={carrierLogo}
      />
      <main
        className="transition-all duration-250 pt-14"
        style={{ marginLeft: sidebarW }}
      >
        {/* Trial countdown banner, or the wall when the account is locked. */}
        <RenewalWall />
        {children}
      </main>
    </div>
  )
}
