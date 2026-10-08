'use client'

import { tone, alpha } from '@/lib/palette'
import { MessageCircle, Book, Mail, ExternalLink, ChevronRight, Zap } from 'lucide-react'

const FAQS = [
  {
    q: 'How does the AI auto-reply decide what to send?',
    a: 'The classifier analyzes the broker email intent. For info requests, check calls, and document requests, the ReplyAgent drafts and sends a reply automatically. Load offers always go to the approval queue for your review.',
  },
  {
    q: 'What happens if I reject an approval?',
    a: 'The thread is marked as rejected and archived. No reply is sent to the broker. You can still manually reply from your email client.',
  },
  {
    q: 'Can I edit an AI draft before approving?',
    a: 'Yes — on the Approvals page, click "Edit" next to the draft reply. Your edited version is sent instead of the original AI draft.',
  },
  {
    q: 'Why is a driver showing as Idle?',
    a: 'A driver is flagged Idle when no GPS ping has been received for more than 1 hour. Check the driver\'s phone signal or ask them to open the driver app.',
  },
  {
    q: 'How do I add a new driver?',
    a: 'Go to Settings → Team Members and invite a new driver by phone number. They\'ll receive an SMS with a link to download the driver app.',
  },
]

export default function SupportPage() {
  return (
    <div className="h-[calc(100vh-48px)] overflow-y-auto">
      <div className="max-w-2xl mx-auto p-6 space-y-6">
        <div>
          <h1 className="font-display text-[30px] leading-[1.1] text-t-primary">Support</h1>
          <p className="text-[13px] text-t-subtle mt-1">Help resources and contact options</p>
        </div>

        {/* Contact cards */}
        <div className="grid grid-cols-3 gap-3">
          {[
            { icon: MessageCircle, label: 'Live Chat',    sub: 'Avg reply: 5 min',    color: tone.accent, action: 'Start chat' },
            { icon: Mail,          label: 'Email Support',sub: 'support@olink.io',    color: tone.accent, action: 'Send email' },
            { icon: Book,          label: 'Documentation',sub: 'Guides & API docs',   color: tone.success, action: 'View docs'  },
          ].map(c => (
            <div key={c.label} className="bg-card border border-border rounded-lg p-4 hover:border-subtle transition-colors cursor-pointer group">
              <div className="w-9 h-9 rounded-lg flex items-center justify-center mb-3"
                style={{ background: `${alpha(c.color, 0.08)}`, border: `1px solid ${alpha(c.color, 0.19)}` }}>
                <c.icon size={16} style={{ color: c.color }} />
              </div>
              <p className="text-[13px] font-semibold text-t-primary">{c.label}</p>
              <p className="text-[11px] text-t-subtle mt-0.5">{c.sub}</p>
              <p className="text-[11px] mt-3 flex items-center gap-1 transition-colors group-hover:text-t-primary text-t-subtle">
                {c.action} <ExternalLink size={10} />
              </p>
            </div>
          ))}
        </div>

        {/* FAQs */}
        <div>
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-t-subtle mb-3">
            Frequently Asked Questions
          </h3>
          <div className="bg-card border border-border rounded-lg divide-y divide-border/60">
            {FAQS.map((faq, i) => (
              <details key={i} className="group px-4 py-3.5 cursor-pointer">
                <summary className="flex items-center justify-between list-none text-[13px] font-medium text-t-primary">
                  {faq.q}
                  <ChevronRight size={14} className="text-t-subtle shrink-0 ml-2 group-open:rotate-90 transition-transform" />
                </summary>
                <p className="text-[12px] text-t-muted mt-2.5 leading-relaxed">{faq.a}</p>
              </details>
            ))}
          </div>
        </div>

        {/* System status */}
        <div className="bg-card border border-border rounded-lg p-4">
          <p className="text-[12px] font-semibold text-t-primary mb-3 flex items-center gap-2">
            <Zap size={13} className="text-available" /> System Status
          </p>
          <div className="space-y-2">
            {[
              { label: 'AI Pipeline (Classifier + ReplyAgent)', status: 'Operational' },
              { label: 'Gmail Pub/Sub integration',             status: 'Operational' },
              { label: 'API (Cloud Run)',                       status: 'Operational' },
              { label: 'Driver PWA',                            status: 'Operational' },
            ].map(s => (
              <div key={s.label} className="flex items-center justify-between">
                <span className="text-[12px] text-t-muted">{s.label}</span>
                <span className="text-[11px] font-semibold text-available flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-available" />
                  {s.status}
                </span>
              </div>
            ))}
          </div>
        </div>

        <p className="text-[11px] text-t-subtle text-center">
          Olink Dispatch v1.0 · Week 3 build · Powered by Gemini 2.5
        </p>
      </div>
    </div>
  )
}
