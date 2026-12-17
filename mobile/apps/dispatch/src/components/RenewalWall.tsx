import { colors, fonts } from '../constants/theme';
import { Glow, Eyebrow, Segmented, Button } from './ui';
import React, { useEffect, useState } from 'react';
import { View, StyleSheet, Modal, Linking, ScrollView, Pressable, AppState } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import Text from './AppText';
import { RefreshCw, ShieldCheck } from 'lucide-react-native';
import { getPlans, getSubscription, startCheckout } from '../services/operator';
import { useAuth } from '../services/AuthContext';
import type { Plan, Subscription } from '../types';

/**
 * RenewalWall — full-screen block shown when the carrier's subscription is past
 * due (`needs_renewal`). Mirrors the web dashboard wall so the mobile app can't
 * be used with an expired plan. "Renew" opens Stripe Checkout in the device
 * browser; when the operator returns to the app, the wall re-checks status.
 * The card scrolls (small phones, large text), the hardware back button can't
 * dismiss it, and the operator can always sign out from it.
 */
export default function RenewalWall() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { logout } = useAuth();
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

  // Re-check whenever the app comes back to the front (e.g. from checkout).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') load(); });
    return () => sub.remove();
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
        setError(t('renewal.checkoutFailed', 'Could not start checkout. Please contact support.'));
      }
    } catch {
      setError(t('renewal.checkoutDown', 'Checkout unavailable. Please contact support.'));
    } finally {
      setBusy(false);
    }
  }

  const planName = plan?.name ?? sub.tier;
  return (
    // The wall can't be closed: back on Android does nothing.
    <Modal visible animationType="fade" transparent onRequestClose={() => {}}>
      <ScrollView
        style={s.backdrop}
        contentContainerStyle={[s.scroll, { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 20 }]}
      >
        <View style={s.card}>
          <Glow height={320} />
          <Eyebrow style={{ marginBottom: 10 }}>{trial ? t('renewal.trialEnded', 'Free trial ended') : t('renewal.subscription', 'Subscription')}</Eyebrow>
          <Text style={s.title} accessibilityRole="header">{trial ? t('renewal.trialTitle', 'Pick a plan to keep dispatching') : t('renewal.expiredTitle', 'Your plan has expired')}</Text>
          <Text style={s.subtitle}>
            {trial
              ? t('renewal.trialBody', 'Your 7-day trial has ended, so the assistant has paused. Nothing has been deleted, and drivers can still use their app.')
              : t('renewal.expiredBody', { plan: planName, defaultValue: 'The {{plan}} plan is past due. Renew to bring back AI replies, approvals and fleet tools. Drivers can still use their app.' })}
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
                options={[
                  { key: 'monthly', label: t('renewal.monthly', 'Monthly') },
                  { key: 'yearly', label: monthsFree ? t('renewal.yearlyFree', { count: monthsFree, defaultValue: 'Yearly · {{count}} months free' }) : t('renewal.yearly', 'Yearly') },
                ]}
              />
              <Text style={s.price}>
                ${interval === 'monthly' ? monthly : perMonthYearly}
                <Text style={s.priceUnit}>
                  {t('renewal.perMonth', ' /month')}
                  {interval === 'yearly' ? t('renewal.billedYearly', { amount: yearly, defaultValue: ' · billed ${{amount}} a year' }) : ''}
                </Text>
              </Text>
            </View>
          ) : null}

          {error ? <Text style={s.error} accessibilityLiveRegion="polite">{error}</Text> : null}

          <Button
            size="lg"
            icon={RefreshCw}
            label={busy ? t('renewal.opening', 'Opening checkout…') : trial ? t('renewal.continueWith', { plan: plan?.name ?? 'Starter', defaultValue: 'Continue with {{plan}}' }) : t('renewal.renew', 'Renew subscription')}
            loading={busy}
            disabled={!sub.billing_enabled}
            onPress={renew}
            style={{ alignSelf: 'stretch', marginTop: 20 }}
          />
          {!sub.billing_enabled ? <Text style={s.note}>{t('renewal.billingSoon', 'Online billing is being finalized. Contact support to activate a plan.')}</Text> : null}
          <View style={s.secure}>
            <ShieldCheck size={14} color={colors.textTertiary} />
            <Text style={s.secureTxt}>{t('renewal.secure', 'Secure payment through Stripe')}</Text>
          </View>
          <View style={s.links}>
            <Pressable accessibilityRole="button" onPress={load} style={({ pressed }) => [s.link, pressed && { opacity: 0.6 }]}>
              <Text style={s.linkText}>{t('renewal.checkAgain', "I've paid, check again")}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => logout()} style={({ pressed }) => [s.link, pressed && { opacity: 0.6 }]}>
              <Text style={s.linkText}>{t('renewal.signOut', 'Sign out')}</Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(4,5,8,0.88)' },
  scroll: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20 },
  card: { width: '100%', maxWidth: 420, backgroundColor: colors.bg, borderColor: colors.border, borderWidth: 0.5, borderRadius: 24, padding: 26, overflow: 'hidden' },
  title: { fontFamily: fonts.display, fontSize: 32, lineHeight: 36, color: colors.textPrimary, marginBottom: 10 },
  subtitle: { fontSize: 15, color: colors.textMuted, lineHeight: 20, marginBottom: 20 },
  price: { fontFamily: fonts.display, fontSize: 32, color: colors.textPrimary },
  priceUnit: { fontSize: 14, color: colors.textMuted },
  error: { fontSize: 14, color: colors.error, marginTop: 12 },
  note: { fontSize: 13, color: colors.textMuted, marginTop: 10, textAlign: 'center' },
  secure: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 14 },
  secureTxt: { fontSize: 13, color: colors.textTertiary },
  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 8, marginTop: 8 },
  link: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' },
  linkText: { fontSize: 15, fontWeight: '600', color: colors.textMuted },
});
