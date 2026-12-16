import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import type { LegalBlock, LegalRun } from '@/legal/types'

// Legal's text is shown exactly as written. The only additions are links on
// email addresses and anchors on section headings, so nothing here edits words.
const EMAIL = /([\w.+-]+@[\w-]+\.[\w.]+[A-Za-z])/g

function Linked({ text }: { text: string }) {
  const parts = text.split(EMAIL)
  return <>{parts.map((p, i) => (i % 2 ? <a key={i} href={`mailto:${p}`}>{p}</a> : p))}</>
}

function Runs({ runs }: { runs: LegalRun[] }) {
  return <>{runs.map((r, i) => (r.b ? <strong key={i}><Linked text={r.t} /></strong> : <Linked key={i} text={r.t} />))}</>
}

function Heading({ text, level }: { text: string; level: 2 | 3 }) {
  const m = level === 2 ? /^(\d+)\s+(.*)$/.exec(text) : null
  if (!m) return level === 2 ? <h2>{text}</h2> : <h3>{text}</h3>
  return (
    <h2 id={`section-${m[1]}`}>
      <span className="legal-num">{m[1]}</span> {m[2]}
    </h2>
  )
}

function Block({ b }: { b: LegalBlock }) {
  switch (b.k) {
    case 'h2': return <Heading text={b.t} level={2} />
    case 'h3': return <Heading text={b.t} level={3} />
    case 'p': return <p><Runs runs={b.r} /></p>
    case 'ul': return <ul>{b.items.map((it, i) => <li key={i}><Runs runs={it} /></li>)}</ul>
    case 'table':
      return (
        <div className="legal-table">
          <table>
            <thead><tr>{b.head.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
            <tbody>{b.rows.map((row, i) => (
              <tr key={i}>{row.map((c, j) => (j === 0 ? <th key={j} scope="row">{c}</th> : <td key={j}><Linked text={c} /></td>))}</tr>
            ))}</tbody>
          </table>
        </div>
      )
    default: return null
  }
}

/** Splits the body into one <section> per numbered heading. */
function sections(blocks: LegalBlock[]): LegalBlock[][] {
  const out: LegalBlock[][] = []
  for (const b of blocks) {
    if (b.k === 'h2' || out.length === 0) out.push([])
    out[out.length - 1].push(b)
  }
  return out
}

export function LegalDocument({ blocks, current }: { blocks: LegalBlock[]; current: 'terms' | 'privacy' }) {
  const head = blocks.filter(b => b.k === 'eyebrow' || b.k === 'title' || b.k === 'updated' || b.k === 'facts')
  const firstHeading = blocks.findIndex(b => b.k === 'h2')
  const lead = blocks.slice(0, firstHeading).filter(b => b.k === 'p')
  const body = blocks.slice(firstHeading)
  const eyebrow = head.find(b => b.k === 'eyebrow')
  const title = head.find(b => b.k === 'title')
  const updated = head.find(b => b.k === 'updated')
  const facts = head.find(b => b.k === 'facts')

  return (
    <div className="legal min-h-screen">
      <header className="border-b">
        <div className="max-w-3xl mx-auto px-6 py-4 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="legal-mark" aria-hidden />
            <span className="text-[15.5px] font-bold">Olink Dispatch</span>
          </Link>
          <Link href="/" className="flex items-center gap-1.5 text-[14.5px]">
            <ArrowLeft size={14} aria-hidden /> Back to home
          </Link>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-6 py-14">
        {eyebrow && 't' in eyebrow && <p className="legal-eyebrow">{eyebrow.t}</p>}
        {title && 't' in title && <h1>{title.t}</h1>}
        {lead.map((b, i) => <p key={i} className="legal-lead">{b.k === 'p' && <Runs runs={b.r} />}</p>)}
        {facts && facts.k === 'facts' && (
          <dl className="legal-facts">
            {facts.rows.map(([k, v]) => (
              <div key={k}><dt>{k}</dt><dd><Linked text={v} /></dd></div>
            ))}
          </dl>
        )}
        {updated && 't' in updated && <p className="legal-updated">{updated.t}</p>}

        <div className="legal-body">
          {sections(body).map((s, i) => <section key={i}>{s.map((b, j) => <Block key={j} b={b} />)}</section>)}
        </div>
      </main>

      <footer className="border-t">
        <div className="max-w-3xl mx-auto px-6 py-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[13.5px]">
          <span>&copy; 2026 Olink Technologies LLC</span>
          <Link href="/terms" aria-current={current === 'terms' ? 'page' : undefined} className="legal-link">Terms of Service</Link>
          <Link href="/privacy" aria-current={current === 'privacy' ? 'page' : undefined} className="legal-link">Privacy Policy</Link>
          <Link href="/help" className="legal-link">Support</Link>
        </div>
      </footer>
    </div>
  )
}
