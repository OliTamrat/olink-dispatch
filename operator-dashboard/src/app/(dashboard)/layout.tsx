'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Sidebar from '@/components/Sidebar'
import Header  from '@/components/Header'
import RenewalWall from '@/components/RenewalWall'
import { api } from '@/lib/api'

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const [collapsed,    setCollapsed]    = useState(false)
  const [sidebarOpen,  setSidebarOpen]  = useState(false)
  const [isMobile,     setIsMobile]     = useState(false)
  const [counts,       setCounts]       = useState({ inbox: 0, approvals: 0 })
  const [authed,       setAuthed]       = useState(false)
  const [carrierName,  setCarrierName]  = useState('')

  useEffect(() => {
    function checkMobile() { setIsMobile(window.innerWidth < 768) }
    checkMobile()
    window.addEventListener('resize', checkMobile)
    return () => window.removeEventListener('resize', checkMobile)
  }, [])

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
    }).catch(() => {})
  }, [router])

  if (!authed) return null

  return (
    <div className="min-h-screen bg-bg font-sans">
      <RenewalWall />
      <Sidebar
        collapsed={collapsed}
        onToggle={() => isMobile ? setSidebarOpen(false) : setCollapsed(c => !c)}
        counts={counts}
        carrierName={carrierName}
        isMobile={isMobile}
        mobileOpen={sidebarOpen}
        onMobileClose={() => setSidebarOpen(false)}
      />
      {/* Mobile backdrop */}
      {isMobile && sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/60 z-[9995]"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <Header
        sidebarWidth={sidebarW}
        pendingApprovals={counts.approvals}
        onMenuToggle={() => setSidebarOpen(o => !o)}
        isMobile={isMobile}
      />
      <main
        className="transition-all duration-250 pt-12"
        style={{ marginLeft: sidebarW }}
      >
        {children}
      </main>
    </div>
  )
}
