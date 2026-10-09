import { colors, fonts } from '../constants/theme';
import { Glow, Eyebrow, Segmented, Button } from './ui';
import React, { useEffect, useState } from 'react';
import { View, StyleSheet, Modal, Linking } from 'react-native';
import Text from './AppText';
import { RefreshCw, ShieldCheck } from 'lucide-react-native';
import { getPlans, getSubscription, startCheckout } from '../services/operator';
import type { Plan, Subscription } from '../types';

/**
 * RenewalWall — full-screen block shown when the carrier's subscription is past
 * due (`needs_renewal`). Mirrors the web dashboard wall so the mobile app can't
 * be used with an expired plan. "Renew" opens Stripe Checkout in the device
 * browser; when the operator returns, the wall re-checks status on focus.
 */
export default function RenewalWall() {
  const [sub, setSub] = useState<Subscription | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [tier, setTier] = useState('starter');
  const [interval, setBillingInterval] = useState<'monthly' | 'yearly'>('monthly');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = React.useCallback(() => {
    getSubscription()
      .then((s) => {
        setSub(s);
        if (s.interval === 'yearly') setBillingInterval('yearly');
      })
      .catch(() => {}); // never hard-block the app on a failed status check
  }, []);

  useEffect(() => {
    load();
    getPlans().then((r) => setPlans(r.plans)).catch(() => {});
  }, [load]);

  if (!sub || !sub.needs_renewal) return null;

  // A trial has no plan of its own (ADR-0018): the operator picks one here.
  const trial = sub.tier === 'trial';
  const plan = trial ? plans.find((p) => p.id === tier) ?? null : sub.plan;
  const monthly = plan?.monthly_price ?? null;
  const yearly = plan?.yearly_price ?? null;
  const perMonthYearly = yearly != null ? Math.round(yearly / 12) : null;
  const monthsFree =
    monthly != null && yearly != null
      ? Math.max(0, Math.round((monthly * 12 - yearly) / monthly))
      : null;

  async function renew() {
    setBusy(true);
    setError(null);
    try {
      const { url } = await startCheckout(interval, trial ? tier : undefined);
      if (url) {
        await Linking.openURL(url);
        // Re-check after the operator returns from the browser.
        setTimeout(load, 1500);
      } else {
        setError('Could not start checkout. Please contact support.');
      }
    } catch {
      setError('Checkout unavailable. Please contact support.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible animationType="fade" transparent>
      <View style={s.backdrop}>
        <View style={s.card}>
          <Glow height={320} />
          <Eyebrow style={{ marginBottom: 10 }}>{trial ? 'Free trial ended' : 'Subscription'}</Eyebrow>
          <Text style={s.title}>{trial ? 'Pick a plan to keep dispatching' : 'Your plan has expired'}</Text>
          <Text style={s.subtitle}>
            {trial
              ? 'Your 7-day trial has ended, so the assistant has paused. Nothing has been deleted, and drivers can still use their app.'
              : `The ${plan?.name ?? sub.tier} plan is past due. Renew to bring back AI replies, approvals and fleet tools. Drivers can still use their app.`}
          </Text>
          {trial && plans.length ? (
            <View style={{ alignSelf: 'stretch', marginBottom: 12 }}>
              <Segmented value={tier} onChange={setTier} options={plans.map((p) => ({ key: p.id, label: p.name }))} />
            </View>
          ) : null}

          {monthly != null ? (
            <View style={{ gap: 12, alignSelf: 'stretch' }}>
              <Segmented
                value={interval}
                onChange={setBillingInterval}
                options={[{ key: 'monthly', label: 'Monthly' }, { key: 'yearly', label: monthsFree ? `Yearly · ${monthsFree} months free` : 'Yearly' }]}
              />
              <Text style={s.price}>
                ${interval === 'monthly' ? monthly : perMonthYearly}
                <Text style={s.priceUnit}> /month{interval === 'yearly' ? ` · billed $${yearly} a year` : ''}</Text>
              </Text>
            </View>
          ) : null}

          {error ? <Text style={s.error}>{error}</Text> : null}

          <Button
            size="lg"
            icon={RefreshCw}
            label={busy ? 'Opening checkout…' : trial ? `Continue with ${plan?.name ?? 'Starter'}` : 'Renew subscription'}
            loading={busy}
            disabled={!sub.billing_enabled}
            onPress={renew}
            style={{ alignSelf: 'stretch', marginTop: 20 }}
          />
          {!sub.billing_enabled ? <Text style={s.note}>Online billing is being finalized. Contact support to activate a plan.</Text> : null}
          <View style={s.secure}>
            <ShieldCheck size={12} color={colors.textTertiary} />
            <Text style={s.secureTxt}>Secure payment through Stripe</Text>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(4,5,8,0.88)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  card: { width: '100%', maxWidth: 420, backgroundColor: colors.bg, borderColor: colors.border, borderWidth: 0.5, borderRadius: 24, padding: 26, overflow: 'hidden' },
  title: { fontFamily: fonts.display, fontSize: 32, lineHeight: 36, color: colors.textPrimary, marginBottom: 10 },
  subtitle: { fontSize: 15, color: colors.textMuted, lineHeight: 20, marginBottom: 20 },
  price: { fontFamily: fonts.display, fontSize: 32, color: colors.textPrimary },
  priceUnit: { fontSize: 14, color: colors.textMuted },
  error: { fontSize: 14, color: colors.error, marginTop: 12 },
  note: { fontSize: 13, color: colors.textMuted, marginTop: 10, textAlign: 'center' },
  secure: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 14 },
  secureTxt: { fontSize: 13, color: colors.textTertiary },
});
