'use client'

/**
 * Blue Hour sign-in frame shared by /login, /register and /accept-invite:
 * the page glow, the wordmark, the headline (its first words on the lane gradient) beside a dimmed video,
 * hairline inputs and one lilac button.
 */
import { useEffect, useRef } from 'react'
import { AlertCircle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { t, useLang, LANGS } from '@/lib/i18n'

export function Wordmark({ sub }: { sub?: string }) {
  return (
    <div className="flex items-center gap-3">
      <div className="w-9 h-9 rounded-[10px] bg-accent flex items-center justify-center shrink-0">
        <span className="font-display text-[24px] leading-none text-accent-ink -mt-0.5">O</span>
      </div>
      <div className="min-w-0">
        <p className="font-display text-[20.5px] leading-none text-t-primary">Olink Dispatch</p>
        {sub && <p className="eyebrow mt-1.5">{sub}</p>}
      </div>
    </div>
  )
}

/**
 * Quiet "English · Español" switch. People pick a language before they have
 * an account, so it sits in the corner of every sign-in screen.
 */
function LanguageSwitch() {
  const { lang, setLang } = useLang()
  return (
    <div className="flex items-center gap-1.5 text-[13.5px]" role="group" aria-label={t('Language')}>
      {LANGS.map((l, i) => (
        <span key={l.key} className="flex items-center gap-1.5">
          {i > 0 && <span className="text-t-subtle" aria-hidden>·</span>}
          <button
            type="button"
            onClick={() => setLang(l.key)}
            aria-pressed={lang === l.key}
            lang={l.key}
            className={cn(
              'py-1 transition-colors',
              lang === l.key ? 'text-t-primary font-medium' : 'text-t-subtle hover:text-t-primary',
            )}
          >
            {l.label}
          </button>
        </span>
      ))}
    </div>
  )
}

/** The headline with its first words in lilac italic, as on the brand board. */
export function BrandHeadline({ lead, rest, className }: { lead: string; rest: string; className?: string }) {
  return (
    <h2 className={cn('font-display text-t-primary text-[50px] xl:text-[58px] leading-[1.04] xl:leading-[1.04] max-w-[15ch]', className)} style={{ textWrap: 'balance' } as React.CSSProperties}>
      <em className="lane-text not-italic">{lead}</em> {rest}
    </h2>
  )
}

function LoopingVideo({ className, style }: { className?: string; style?: React.CSSProperties }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const v = ref.current
    if (!v) return
    // Restart just before the end so the loop has no black frame.
    const onTime = () => {
      if (v.duration && v.currentTime >= v.duration - 0.3) {
        v.currentTime = 0
        v.play()
      }
    }
    v.addEventListener('timeupdate', onTime)
    return () => v.removeEventListener('timeupdate', onTime)
  }, [])
  return (
    <video ref={ref} autoPlay muted playsInline poster="/hero-poster.jpg" className={className} style={style}>
      <source src="/hero-web.mp4" type="video/mp4" />
    </video>
  )
}

export function AuthShell({ aside, children, wide }: {
  aside: React.ReactNode
  children: React.ReactNode
  wide?: boolean
}) {
  return (
    <div className="min-h-screen flex">
      {/* Left: the dimmed road video under the Blue Hour wash */}
      <div className="hidden lg:flex lg:w-[48%] lg:sticky lg:top-0 lg:h-screen lg:self-start shrink-0 relative overflow-hidden border-r border-border">
        <LoopingVideo className="absolute inset-0 w-full h-full object-cover" style={{ opacity: 0.38 }} />
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(120% 70% at 0% 0%, var(--glow-cool), transparent 60%),' +
              'radial-gradient(110% 60% at 100% 100%, var(--glow-warm), transparent 60%),' +
              'linear-gradient(to bottom, rgb(var(--bg) / 0.6), rgb(var(--bg) / 0.45) 35%, rgb(var(--bg) / 0.92) 62%, rgb(var(--bg) / 0.97))',
          }}
        />
        <div className="relative z-10 flex flex-col justify-between p-12 w-full">
          <Wordmark sub="Olink Technologies" />
          <div>{aside}</div>
        </div>
      </div>

      {/* Right: the form on the page glow */}
      <div className="flex-1 min-w-0 relative">
        <div className="absolute top-4 right-4 sm:top-6 sm:right-6 z-10">
          <LanguageSwitch />
        </div>
        <div className="min-h-screen flex items-center justify-center px-6 py-12">
          <div className={cn('w-full', wide ? 'max-w-[460px]' : 'max-w-[380px]')}>
            {children}
          </div>
        </div>
      </div>
    </div>
  )
}

/** Wordmark for narrow screens, where the video column is hidden. */
export function MobileWordmark() {
  return <div className="lg:hidden mb-10"><Wordmark /></div>
}

export const fieldCls =
  'w-full h-11 rounded-[11px] border border-border bg-transparent px-3.5 text-[15.5px] text-t-primary placeholder:text-subtle ' +
  'outline-none transition-colors focus:border-accent/70 focus:bg-card/60 disabled:text-t-subtle disabled:bg-raised/40'

export function Field({ label, hint, required, children }: {
  label: React.ReactNode; hint?: React.ReactNode; required?: boolean; children: React.ReactNode
}) {
  return (
    <label className="block">
      <span className="block text-[14.5px] text-t-subtle mb-1.5">
        {label}{required && <span className="text-t-subtle"> *</span>}
      </span>
      {children}
      {hint && <span className="block text-[13.5px] text-t-subtle mt-1.5 leading-relaxed">{hint}</span>}
    </label>
  )
}

export function ErrorNote({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 px-3.5 py-3 rounded-[11px] border border-danger/40 bg-danger/10 text-danger text-[14.5px]">
      <AlertCircle size={14} className="shrink-0 mt-0.5" />
      <span>{children}</span>
    </div>
  )
}

export const primaryWide =
  'w-full inline-flex items-center justify-center gap-2 h-11 rounded-[11px] bg-accent text-accent-ink text-[15.5px] font-semibold ' +
  'hover:opacity-90 transition-opacity disabled:opacity-60 disabled:cursor-not-allowed'

export function Spinner() {
  return <span className="w-4 h-4 border-2 border-accent-ink/30 border-t-accent-ink rounded-full animate-spin" />
}

/** App store links, drawn as quiet hairline buttons. */
export function StoreLinks() {
  return (
    <div className="mt-8 pt-6 border-t border-border">
      <p className="eyebrow text-center mb-3">{t('Get the mobile app')}</p>
      <div className="flex justify-center gap-2">
        <a href="#" className="inline-flex items-center gap-2 h-10 px-3.5 rounded-[11px] border border-border text-t-muted hover:bg-raised transition-colors">
          <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor" aria-hidden="true"><path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.8-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M13 3.5c.73-.83 1.94-1.46 2.94-1.5.13 1.17-.34 2.35-1.04 3.19-.69.85-1.83 1.51-2.95 1.42-.15-1.15.41-2.35 1.05-3.11z"/></svg>
          <span className="text-left leading-none">
            <span className="block text-[11.5px] text-t-subtle">{t('Download on the')}</span>
            <span className="block text-[14.5px] font-medium mt-0.5">App Store</span>
          </span>
        </a>
        <a href="#" className="inline-flex items-center gap-2 h-10 px-3.5 rounded-[11px] border border-border text-t-muted hover:bg-raised transition-colors">
          <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor" aria-hidden="true"><path d="M3.61 1.81L13.79 12 3.61 22.19a1 1 0 01-.61-.92V2.73a1 1 0 01.61-.92zM14.5 10.8l3-2.3 3.51 2.03a1 1 0 010 1.73L17.5 15.5l-3-2.3L13.79 12zM4.85 1.25L16.5 8l-2 1.5zM4.85 22.75L14.5 14.5l2 1.5z"/></svg>
          <span className="text-left leading-none">
            <span className="block text-[11.5px] text-t-subtle">{t('Get it on')}</span>
            <span className="block text-[14.5px] font-medium mt-0.5">Google Play</span>
          </span>
        </a>
      </div>
    </div>
  )
}
