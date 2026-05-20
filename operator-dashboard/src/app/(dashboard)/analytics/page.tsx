'use client'

import { Bot, TrendingUp, Mail, Truck, DollarSign, ArrowUpRight } from 'lucide-react'
import { cn } from '@/lib/utils'

const WEEKLY = [
  { day: 'Mon', emails: 14, replied: 11 },
  { day: 'Tue', emails: 22, replied: 19 },
  { day: 'Wed', emails: 18, replied: 14 },
  { day: 'Thu', emails: 27, replied: 24 },
  { day: 'Fri', emails: 31, replied: 28 },
  { day: 'Sat', emails: 9,  replied: 9  },
  { day: 'Sun', emails: 5,  replied: 5  },
]
const MAX_EMAILS = Math.max(...WEEKLY.map(w => w.emails))

function KpiCard({ label, value, sub, delta, color }: {
  label: string; value: string | number; sub?: string; delta?: string; color: string
}) {
  return (
    <div className="bg-card border border-border rounded-lg px-5 py-4 flex flex-col gap-1">
      <p className="text-[11px] font-bold uppercase tracking-wider text-t-subtle">{label}</p>
      <p className={cn('text-3xl font-bold font-mono leading-none mt-1', color)}>{value}</p>
      {sub   && <p className="text-[11px] text-t-subtle mt-0.5">{sub}</p>}
      {delta && (
        <p className="text-[11px] text-available flex items-center gap-0.5 mt-0.5">
          <ArrowUpRight size={11} />{delta} vs last week
        </p>
      )}
    </div>
  )
}

function HBar({ label, value, max, color, suffix = '' }: {
  label: string; value: number; max: number; color: string; suffix?: string
}) {
  return (
    <div>
      <div className="flex justify-between text-[12px] mb-1.5">
        <span className="text-t-muted">{label}</span>
        <span className="font-mono text-t-subtle">{value}{suffix}</span>
      </div>
      <div className="h-1.5 bg-raised rounded-full overflow-hidden">
        <div className="h-full rounded-full transition-all duration-500"
          style={{ width: `${(value / max) * 100}%`, background: color }} />
      </div>
    </div>
  )
}

export default function AnalyticsPage() {
  return (
    <div className="h-[calc(100vh-48px)] overflow-y-auto">
      <div className="p-6 space-y-5">

        {/* ── KPI Row ── */}
        <div className="grid grid-cols-4 gap-4">
          <KpiCard label="Emails This Week"  value={126}    delta="18%"   color="text-cyan"      sub="Across all intents" />
          <KpiCard label="AI Auto-Replied"   value="79%"    delta="6 pts" color="text-ai"        sub="100 of 126 handled" />
          <KpiCard label="Avg Response Time" value="2.4m"                 color="text-available" sub="From receipt to send" />
          <KpiCard label="Revenue (Est.)"    value="$9,840"               color="text-t-primary" sub="Active loads this week" />
        </div>

        {/* ── Row 2: Volume chart | Intent | AI Performance ── */}
        <div className="grid grid-cols-[1fr_220px_280px] gap-4">

          {/* Volume bar chart */}
          <div className="bg-card border border-border rounded-lg p-5">
            <p className="text-[12px] font-semibold text-t-primary mb-5 flex items-center gap-2">
              <Mail size={13} className="text-t-subtle" /> Email Volume — Last 7 Days
            </p>
            <div className="flex items-end gap-2.5" style={{ height: '120px' }}>
              {WEEKLY.map(w => (
                <div key={w.day} className="flex-1 flex flex-col items-center gap-1">
                  <div className="w-full flex flex-col justify-end gap-px" style={{ height: '96px' }}>
                    <div className="w-full rounded-t-sm bg-ai/70 transition-all"
                      style={{ height: `${(w.replied / MAX_EMAILS) * 96}px` }} />
                    <div className="w-full bg-raised rounded-sm"
                      style={{ height: `${((w.emails - w.replied) / MAX_EMAILS) * 96}px` }} />
                  </div>
                  <span className="text-[10px] text-t-subtle">{w.day}</span>
                </div>
              ))}
            </div>
            <div className="flex items-center gap-4 mt-3 pt-3 border-t border-border/60">
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-ai/70" />
                <span className="text-[10px] text-t-subtle">AI Handled</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-raised border border-border" />
                <span className="text-[10px] text-t-subtle">Queued for Review</span>
              </div>
              <div className="ml-auto text-[11px] font-mono text-t-subtle">
                Total: <span className="text-t-muted">126</span>
              </div>
            </div>
          </div>

          {/* Intent breakdown */}
          <div className="bg-card border border-border rounded-lg p-5">
            <p className="text-[12px] font-semibold text-t-primary mb-4 flex items-center gap-2">
              <Bot size={13} className="text-ai" /> Intent Breakdown
            </p>
            <div className="space-y-3.5">
              <HBar label="Load Offers"   value={48} max={60} color="#3B82F6" />
              <HBar label="Info Requests" value={34} max={60} color="#8B5CF6" />
              <HBar label="Check Calls"   value={22} max={60} color="#06B6D4" />
              <HBar label="Doc Requests"  value={14} max={60} color="#F59E0B" />
              <HBar label="Rate Confirms" value={6}  max={60} color="#10B981" />
              <HBar label="Other"         value={2}  max={60} color="#52525b" />
            </div>
          </div>

          {/* AI Pipeline performance */}
          <div className="bg-card border border-border rounded-lg p-5">
            <p className="text-[12px] font-semibold text-t-primary mb-4 flex items-center gap-2">
              <TrendingUp size={13} className="text-ai" /> AI Pipeline
            </p>
            <div className="grid grid-cols-2 gap-3">
              {[
                { label: 'Classifier Accuracy',  value: '94.2%', color: 'text-available' },
                { label: 'Avg Confidence',       value: '87%',   color: 'text-cyan'      },
                { label: 'Drafts Approved',      value: '71%',   color: 'text-ai'        },
                { label: 'Escalation Rate',      value: '6%',    color: 'text-idle'      },
              ].map(s => (
                <div key={s.label} className="bg-raised border border-border/60 rounded-md px-3 py-3">
                  <p className={cn('text-xl font-bold font-mono', s.color)}>{s.value}</p>
                  <p className="text-[10px] text-t-subtle mt-1 leading-tight">{s.label}</p>
                </div>
              ))}
            </div>
            <div className="mt-4 pt-3 border-t border-border/60 space-y-1">
              {[
                { label: 'Emails classified', value: 126, color: '#06B6D4' },
                { label: 'Auto-replied',       value: 100, color: '#8B5CF6' },
                { label: 'Sent to queue',      value: 26,  color: '#F59E0B' },
              ].map(r => (
                <div key={r.label} className="flex items-center justify-between text-[11px]">
                  <span className="text-t-subtle flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: r.color }} />
                    {r.label}
                  </span>
                  <span className="font-mono text-t-muted">{r.value}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* ── Row 3: Driver utilization | Revenue by lane | Load stats ── */}
        <div className="grid grid-cols-3 gap-4">

          <div className="bg-card border border-border rounded-lg p-5">
            <p className="text-[12px] font-semibold text-t-primary mb-4 flex items-center gap-2">
              <Truck size={13} className="text-cyan" /> Driver Utilization
            </p>
            <div className="space-y-3.5">
              <HBar label="Jose Martinez" value={87} max={100} color="#3B82F6" suffix="%" />
              <HBar label="Sara Williams" value={82} max={100} color="#3B82F6" suffix="%" />
              <HBar label="Dan Brooks"    value={64} max={100} color="#10B981" suffix="%" />
              <HBar label="Roy Thompson"  value={58} max={100} color="#10B981" suffix="%" />
              <HBar label="Mike Nguyen"   value={31} max={100} color="#F59E0B" suffix="%" />
            </div>
            <p className="text-[10px] text-t-subtle mt-4 pt-3 border-t border-border/60">
              % of available hours on load this week
            </p>
          </div>

          <div className="bg-card border border-border rounded-lg p-5">
            <p className="text-[12px] font-semibold text-t-primary mb-4 flex items-center gap-2">
              <DollarSign size={13} className="text-available" /> Revenue by Lane
            </p>
            <div className="space-y-3.5">
              <HBar label="TX → TN" value={1840} max={2500} color="#10B981" />
              <HBar label="MO → IL" value={1210} max={2500} color="#10B981" />
              <HBar label="GA → NC" value={890}  max={2500} color="#3B82F6" />
              <HBar label="IL → IN" value={890}  max={2500} color="#52525b" />
              <HBar label="TX → AZ" value={0}    max={2500} color="#F59E0B" />
            </div>
            <p className="text-[10px] text-t-subtle mt-4 pt-3 border-t border-border/60">
              Estimated from confirmed rates
            </p>
          </div>

          <div className="bg-card border border-border rounded-lg p-5">
            <p className="text-[12px] font-semibold text-t-primary mb-4 flex items-center gap-2">
              <Truck size={13} className="text-t-subtle" /> Load Summary
            </p>
            <div className="space-y-3">
              {[
                { label: 'Total this week',   value: '6 loads',  color: 'text-t-primary' },
                { label: 'In transit',         value: '2',        color: 'text-on-load'   },
                { label: 'Delivered',          value: '1',        color: 'text-t-subtle'  },
                { label: 'Available / Pending',value: '3',        color: 'text-available' },
                { label: 'Avg miles/load',     value: '516 mi',   color: 'text-cyan'      },
                { label: 'Avg transit time',   value: '1.4 days', color: 'text-t-muted'   },
              ].map(r => (
                <div key={r.label} className="flex items-center justify-between py-1.5 border-b border-border/40 last:border-0">
                  <span className="text-[12px] text-t-subtle">{r.label}</span>
                  <span className={cn('text-[13px] font-semibold font-mono', r.color)}>{r.value}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

      </div>
    </div>
  )
}
