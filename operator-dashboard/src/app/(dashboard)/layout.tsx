'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Sidebar from '@/components/Sidebar'
import Header  from '@/components/Header'
import { api } from '@/lib/api'

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const [collapsed,    setCollapsed]    = useState(false)
  const [counts,       setCounts]       = useState({ inbox: 0, approvals: 0 })
  const [authed,       setAuthed]       = useState(false)
  const [carrierName,  setCarrierName]  = useState('')

  const sidebarW = collapsed ? 60 : 220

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
      <Sidebar
        collapsed={collapsed}
        onToggle={() => setCollapsed(c => !c)}
        counts={counts}
        carrierName={carrierName}
      />
      <Header
        sidebarWidth={sidebarW}
        pendingApprovals={counts.approvals}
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
