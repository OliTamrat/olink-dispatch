'use client'

import { Suspense, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { Eye, EyeOff } from 'lucide-react'
import { api, type InvitePreview, type StaffRole } from '@/lib/api'
import { t, dateLocale } from '@/lib/i18n'
import {
  AuthShell, BrandHeadline, MobileWordmark, Field, ErrorNote, Spinner, fieldCls, primaryWide,
} from '@/components/auth/AuthShell'

// Dispatchers are often Spanish-speaking: the first page a new employee sees
// follows the shared language switch in AuthShell.
function invitedAs(role: StaffRole): string {
  switch (role) {
    case 'owner':          return t("You've been invited to Olink Dispatch as an owner.")
    case 'dispatcher':     return t("You've been invited to Olink Dispatch as a dispatcher.")
    case 'driver_manager': return t("You've been invited to Olink Dispatch as a driver manager.")
    case 'accountant':     return t("You've been invited to Olink Dispatch as an accountant.")
    case 'read_only':      return t("You've been invited to Olink Dispatch as a read-only member.")
    default:               return t("You've been invited to Olink Dispatch.")
  }
}

function AcceptInvite() {
  const router = useRouter()
  const token = useSearchParams().get('token') ?? ''

  const [invite,  setInvite]  = useState<InvitePreview | null>(null)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [name,    setName]    = useState('')
  const [pw,      setPw]      = useState('')
  const [pw2,     setPw2]     = useState('')
  const [showPw,  setShowPw]  = useState(false)
  const [busy,    setBusy]    = useState(false)
  const [error,   setError]   = useState<string | null>(null)

  useEffect(() => {
    if (!token) { setLoadErr(t('This invite link is incomplete. Open the link from your email again.')); return }
    api.invitePreview(token)
      .then(inv => { setInvite(inv); setName(inv.full_name) })
      .catch(e => setLoadErr((e as Error).message))
  }, [token])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!invite) return
    setError(null)
    if (!invite.has_account) {
      if (pw.length < 8) { setError(t('Password must be at least 8 characters.')); return }
      if (pw !== pw2) { setError(t("Passwords don't match.")); return }
    }
    setBusy(true)
    try {
      const res = await api.acceptInvite({ token, password: pw, full_name: name.trim() })
      localStorage.setItem('olink_token', res.access_token)
      const me = await api.me()
      localStorage.setItem('olink_user', me.full_name)
      localStorage.setItem('olink_carrier', me.carrier_name)
      router.replace('/dashboard')
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Something went wrong'))
    } finally {
      setBusy(false)
    }
  }

  const expires = invite
    ? new Date(invite.expires_at).toLocaleDateString(dateLocale(), { month: 'long', day: 'numeric', year: 'numeric' })
    : ''

  return (
    <AuthShell
      aside={
        <>
          <BrandHeadline lead={t('Calm control')} rest={t('for the people who keep trucks moving.')} />
          <p className="text-[16.5px] text-t-muted mt-5 max-w-[46ch] leading-relaxed">{t('Your team runs dispatch on Olink: broker email, loads, drivers and pay in one place.')}</p>
          <p className="eyebrow mt-8">© 2026 Olink Technologies · olinkgo.us</p>
        </>
      }
    >
      <MobileWordmark />

      {loadErr ? (
        <>
          <h1 className="font-display text-[40px] leading-[1.05] text-t-primary mt-6 mb-5">{t('Invite not valid')}</h1>
          <ErrorNote>{loadErr}</ErrorNote>
        </>
      ) : !invite ? (
        <div className="mt-6 space-y-3" aria-label={t('Checking your invitation…')}>
          <div className="skeleton h-9 w-3/4 rounded-lg" />
          <div className="skeleton h-4 w-2/3" />
          <p className="text-[15px] text-t-subtle pt-2">{t('Checking your invitation…')}</p>
        </div>
      ) : (
        <>
          <p className="eyebrow mt-6 mb-3">{t('Invitation')}</p>
          <h1 className="font-display text-[40px] leading-[1.05] text-t-primary">{t('Join {company}', { company: invite.carrier_name })}</h1>
          <p className="text-[15.5px] text-t-subtle mt-2 mb-8">{invitedAs(invite.role)}</p>

          <form onSubmit={submit} className="space-y-4">
            <Field label={t('Email')}>
              <input className={fieldCls} value={invite.email} disabled />
            </Field>

            {!invite.has_account && (
              <Field label={t('Your name')}>
                <input className={fieldCls} value={name} onChange={e => setName(e.target.value)} required autoComplete="name" />
              </Field>
            )}

            <Field
              label={invite.has_account ? t('Your Olink password') : t('Create a password')}
              hint={invite.has_account ? t('You already have an Olink account with this email. Enter its password to add this company.') : undefined}
            >
              <div className="relative">
                <input className={`${fieldCls} pr-11`}
                  type={showPw ? 'text' : 'password'} value={pw} onChange={e => setPw(e.target.value)} required
                  autoComplete={invite.has_account ? 'current-password' : 'new-password'}
                  placeholder={invite.has_account ? '••••••••' : t('At least 8 characters')} />
                <button type="button" onClick={() => setShowPw(v => !v)}
                  aria-label={showPw ? t('Hide password') : t('Show password')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-t-subtle hover:text-t-primary transition-colors">
                  {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </Field>

            {!invite.has_account && (
              <Field label={t('Confirm password')}>
                <input className={fieldCls} type={showPw ? 'text' : 'password'}
                  value={pw2} onChange={e => setPw2(e.target.value)} required autoComplete="new-password" />
              </Field>
            )}

            {error && <ErrorNote>{error}</ErrorNote>}

            <button type="submit" disabled={busy || !pw} className={`${primaryWide} mt-2`}>
              {busy ? <><Spinner /> {t('Joining…')}</> : t('Accept and sign in')}
            </button>
          </form>

          <p className="text-[14px] text-t-subtle mt-4 text-center leading-relaxed">
            {t('By accepting, you agree to the')}{' '}
            <a href="/terms" target="_blank" rel="noopener" className="text-accent hover:underline">{t('Terms of Service')}</a>
            {' '}{t('and the')}{' '}
            <a href="/privacy" target="_blank" rel="noopener" className="text-accent hover:underline">{t('Privacy Policy')}</a>.
          </p>
          <p className="text-[14px] text-t-subtle mt-5 text-center">{t('This invitation expires on {date}.', { date: expires })}</p>
        </>
      )}

      <p className="text-center text-[15px] text-t-subtle mt-6">
        {t('Already joined?')}{' '}
        <Link href="/login" className="text-accent hover:underline">{t('Sign in')}</Link>
      </p>
    </AuthShell>
  )
}

export default function AcceptInvitePage() {
  return (
    <Suspense fallback={null}>
      <AcceptInvite />
    </Suspense>
  )
}
