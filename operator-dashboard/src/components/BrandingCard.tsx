'use client'

import { ImageIcon, Loader2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { tone } from '@/lib/palette'
import { api, type Branding } from '@/lib/api'
import { StatusDot, btn } from '@/components/ui'
import { ListCard } from '@/components/ListKit'
import { t } from '@/lib/i18n'

/** WCAG contrast of a #rrggbb colour against white. Mirrors api/src/services/branding.py. */
function contrastOnWhite(hex: string): number {
  const ch = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  const l = 0.2126 * ch(1) + 0.7152 * ch(3) + 0.0722 * ch(5)
  return 1.05 / (l + 0.05)
}

/** "#abc", "abc" or "#aabbcc" → "#aabbcc"; anything else → null. */
function normalize(v: string): string | null {
  let s = (v ?? '').trim().replace(/^#/, '').toLowerCase()
  if (/^[0-9a-f]{3}$/.test(s)) s = s.split('').map(c => c + c).join('')
  return /^[0-9a-f]{6}$/.test(s) ? `#${s}` : null
}

function announce(b: Branding) {
  window.dispatchEvent(new CustomEvent('olink:branding', { detail: { logo_url: b.logo_url, brand_color: b.brand_color } }))
}

/**
 * The carrier's own logo and colour. They go on what the carrier sends as itself
 * (invoices, pay statements) and beside its name in Dispatch; Olink Dispatch's
 * own screens keep Olink's look. Owners change it; everyone else sees it.
 */
export default function BrandingCard({ isOwner, ownerNote }: { isOwner: boolean; ownerNote: string }) {
  const [b, setB] = useState<Branding | null>(null)
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading')
  const [color, setColor] = useState('')
  const [busy, setBusy] = useState<'logo' | 'remove' | 'color' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = useCallback(() => {
    setState('loading')
    api.branding.get()
      .then(r => { setB(r); setColor(r.brand_color ?? r.default_brand_color ?? ''); setState('ok') })
      .catch(() => setState('error'))
  }, [])
  useEffect(() => { load() }, [load])

  const shown = normalize(color)
  const ratio = shown ? contrastOnWhite(shown) : 0
  const min = b?.min_contrast ?? 4.5
  const colorOk = !!shown && ratio >= min
  const current = b?.brand_color ?? b?.default_brand_color ?? null
  const changed = !!shown && shown !== current

  async function pick(file: File | undefined) {
    if (!file || !b) return
    setError(null); setSaved(false)
    if (!/^image\/(png|jpeg)$/.test(file.type)) { setError(t('Upload the logo as a PNG or JPG file.')); return }
    if (file.size > b.logo_max_bytes) { setError(t('The logo is larger than 5 MB. Save a smaller copy and try again.')); return }
    setBusy('logo')
    try {
      const r = await api.branding.uploadLogo(file)
      setB(r); announce(r)
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t('The logo wasn’t saved. Try again in a moment.'))
    } finally {
      setBusy(null)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  async function remove() {
    setError(null); setSaved(false); setBusy('remove')
    try {
      const r = await api.branding.removeLogo()
      setB(r); announce(r)
    } catch {
      setError(t('The logo is still there. Try again in a moment.'))
    } finally { setBusy(null) }
  }

  async function saveColor(value: string | null) {
    setError(null); setSaved(false); setBusy('color')
    try {
      const r = await api.branding.setColor(value)
      setB(r); setColor(r.brand_color ?? r.default_brand_color ?? ''); setSaved(true); announce(r)
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t('The colour wasn’t saved. Try again in a moment.'))
    } finally { setBusy(null) }
  }

  if (state !== 'ok' || !b) {
    return (
      <ListCard title={t('Your logo and colour')}>
        <p className="px-4 md:px-5 py-4 text-[14.5px] text-t-muted">
          {state === 'loading' ? t('Checking…') : t('Your logo and colour will show here once they load.')}
        </p>
      </ListCard>
    )
  }

  const accent = shown && colorOk ? shown : (b.brand_color ?? b.default_brand_color)

  return (
    <ListCard title={t('Your logo and colour')} ariaLabel={t('Your logo and colour')}>
      <div className="px-4 md:px-5 py-4 space-y-5">
        <p className="text-[14px] text-t-subtle leading-snug">
          {t('Printed on your invoices and on pay statements, and shown beside your company name in Dispatch.')}
        </p>

        {/* Logo */}
        <div className="flex flex-wrap items-center gap-4">
          <div className="w-[176px] h-[64px] rounded-xl border border-border bg-white flex items-center justify-center overflow-hidden shrink-0">
            {b.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link, not a static asset
              <img src={b.logo_url} alt={t('Your logo')} className="max-h-[48px] max-w-[160px] object-contain" />
            ) : (
              <ImageIcon size={20} className="text-neutral-400" aria-hidden />
            )}
          </div>
          <div className="min-w-[200px] flex-1">
            <p className="text-[15px] font-medium text-t-primary">{b.logo_url ? t('Logo') : t('No logo yet')}</p>
            <p className="text-[13.5px] text-t-subtle leading-snug mt-0.5">
              {t('PNG or JPG, up to 5 MB. A wide logo on a clear or white background prints best. Dispatch removes the file’s hidden details, like location and camera, before saving it.')}
            </p>
          </div>
          {isOwner && (
            <div className="flex items-center gap-2 ml-auto">
              <input ref={fileRef} type="file" accept="image/png,image/jpeg" className="sr-only" id="brand-logo"
                onChange={e => pick(e.target.files?.[0])} disabled={busy !== null} />
              {b.logo_url && (
                <button type="button" className={btn.secondary} disabled={busy !== null} onClick={remove}>
                  {busy === 'remove' && <Loader2 size={14} className="animate-spin" />}
                  {t('Remove')}
                </button>
              )}
              <button type="button" className={btn.primary} disabled={busy !== null} onClick={() => fileRef.current?.click()}>
                {busy === 'logo' && <Loader2 size={14} className="animate-spin" />}
                {busy === 'logo' ? t('Uploading…') : b.logo_url ? t('Replace logo') : t('Upload logo')}
              </button>
            </div>
          )}
        </div>

        {/* Colour */}
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label htmlFor="brand-color-text" className="block text-[14px] font-medium text-t-muted">{t('Brand colour')}</label>
            <div className="mt-1.5 flex items-center gap-2">
              <input type="color" aria-label={t('Pick a brand colour')} value={shown ?? '#000000'}
                onChange={e => { setColor(e.target.value); setSaved(false) }} disabled={!isOwner}
                className="h-11 w-12 rounded-xl border border-border bg-bg/40 p-1 cursor-pointer disabled:cursor-default" />
              <input id="brand-color-text" value={color} onChange={e => { setColor(e.target.value); setSaved(false) }}
                readOnly={!isOwner} spellCheck={false} maxLength={7}
                className="w-[120px] h-11 rounded-xl border border-border bg-bg/40 px-3 text-[15.5px] font-mono text-t-primary outline-none focus:border-accent/60" />
            </div>
          </div>

          {/* How it prints: a heading and a total in the colour, on white paper. */}
          <div className="flex-1 min-w-[220px] rounded-xl border border-border bg-white px-4 py-3" aria-hidden>
            <p className="text-[15px] font-semibold" style={{ color: accent }}>{t('Invoice')} OL-1001</p>
            <div className="mt-1.5 flex items-center justify-between rounded-lg px-3 py-1.5"
              style={{ background: `color-mix(in srgb, ${accent} 12%, white)` }}>
              <span className="text-[13px] text-neutral-600">{t('Total due')}</span>
              <span className="text-[14px] font-semibold text-neutral-900">$2,100.00</span>
            </div>
          </div>
        </div>

        {shown && !colorOk && (
          <p role="alert" className="text-[14px] text-danger leading-snug">
            {t('This colour is too light to read on white paper ({ratio} to 1; it needs at least {min} to 1). Pick a darker shade.', {
              ratio: ratio.toFixed(1), min: String(min),
            })}
          </p>
        )}
        {!shown && color.trim() !== '' && (
          <p role="alert" className="text-[14px] text-danger leading-snug">{t('Enter a colour like #1f4e79.')}</p>
        )}
        {error && <p role="alert" className="text-[14.5px] text-danger leading-snug">{error}</p>}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 px-4 md:px-5 py-3 bg-raised/30 border-t border-border">
        <div className="text-[14px] text-t-muted flex-1 min-w-[200px] leading-snug">
          {!isOwner ? ownerNote
            : saved ? <StatusDot color={tone.success} label={t('Saved')} />
            : b.brand_color ? t('Using your colour.')
            : t('Using Olink Dispatch’s violet until you pick your own.')}
        </div>
        {isOwner && (
          <div className="flex items-center gap-2 ml-auto">
            {b.brand_color && (
              <button type="button" className={btn.secondary} disabled={busy !== null} onClick={() => saveColor(null)}>
                {t('Use the default')}
              </button>
            )}
            <button type="button" className={btn.primary} disabled={busy !== null || !changed || !colorOk}
              onClick={() => shown && saveColor(shown)}>
              {busy === 'color' && <Loader2 size={14} className="animate-spin" />}
              {t('Save colour')}
            </button>
          </div>
        )}
      </div>
    </ListCard>
  )
}
