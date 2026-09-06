import { colors } from '../constants/theme';
import React, { useEffect, useState } from 'react';
import { View, StyleSheet, Pressable, Modal, ActivityIndicator, Linking } from 'react-native';
import Text from './AppText';
import { AlertTriangle, RefreshCw, ShieldCheck } from 'lucide-react-native';
import { getSubscription, startCheckout } from '../services/operator';
import type { Subscription } from '../types';

/**
 * RenewalWall — full-screen block shown when the carrier's subscription is past
 * due (`needs_renewal`). Mirrors the web dashboard wall so the mobile app can't
 * be used with an expired plan. "Renew" opens Stripe Checkout in the device
 * browser; when the operator returns, the wall re-checks status on focus.
 */
export default function RenewalWall() {
  const [sub, setSub] = useState<Subscription | null>(null);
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
  }, [load]);

  if (!sub || !sub.needs_renewal) return null;

  const plan = sub.plan;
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
      const { url } = await startCheckout(interval);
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
          <View style={s.iconWrap}>
            <AlertTriangle size={26} color={colors.warning} />
          </View>
          <Text style={s.title}>Your subscription has expired</Text>
          <Text style={s.subtitle}>
            Your {plan?.name ?? sub.tier} plan is past due. Renew to restore AI
            dispatch, approvals, and fleet tools.
          </Text>

          {monthly != null && (
            <>
              <View style={s.toggle}>
                {(['monthly', 'yearly'] as const).map((opt) => {
                  const active = interval === opt;
                  return (
                    <Pressable
                      key={opt}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => setBillingInterval(opt)}
                      style={[s.toggleBtn, active && s.toggleBtnActive]}
                    >
                      <Text style={[s.toggleTxt, active && s.toggleTxtActive]}>
                        {opt === 'monthly' ? 'Monthly' : 'Yearly'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <View style={s.priceRow}>
                {interval === 'monthly' ? (
                  <Text style={s.price}>
                    ${monthly}
                    <Text style={s.priceUnit}>/mo</Text>
                  </Text>
                ) : (
                  <Text style={s.price}>
                    ${perMonthYearly}
                    <Text style={s.priceUnit}>/mo · billed ${yearly}/yr</Text>
                  </Text>
                )}
              </View>
              {interval === 'yearly' && monthsFree != null && monthsFree > 0 && (
                <Text style={s.save}>Save ~{monthsFree} months with annual billing</Text>
              )}
            </>
          )}

          {error && <Text style={s.error}>{error}</Text>}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Renew subscription"
            accessibilityState={{ disabled: busy || !sub.billing_enabled, busy }}
            onPress={renew}
            disabled={busy || !sub.billing_enabled}
            style={[s.cta, (busy || !sub.billing_enabled) && s.ctaDisabled]}
          >
            {busy ? (
              <ActivityIndicator color={colors.white} size="small" />
            ) : (
              <RefreshCw size={16} color={colors.white} />
            )}
            <Text style={s.ctaTxt}>{busy ? 'Starting checkout…' : 'Renew subscription'}</Text>
          </Pressable>

          {!sub.billing_enabled && (
            <Text style={s.note}>
              Online billing is being finalized — contact support to activate a plan.
            </Text>
          )}
          <View style={s.secure}>
            <ShieldCheck size={12} color={colors.textTertiary} />
            <Text style={s.secureTxt}>Secure payment via Stripe</Text>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 20,
    padding: 28,
    alignItems: 'center',
  },
  iconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: `${colors.warning}22`,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 19,
    fontWeight: '700',
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 20,
  },
  toggle: {
    flexDirection: 'row',
    backgroundColor: colors.bg,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 4,
    marginBottom: 12,
  },
  toggleBtn: {
    paddingHorizontal: 20,
    paddingVertical: 8,
    borderRadius: 8,
  },
  toggleBtnActive: {
    backgroundColor: colors.brand,
  },
  toggleTxt: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  toggleTxtActive: {
    color: colors.white,
  },
  priceRow: {
    marginBottom: 4,
  },
  price: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  priceUnit: {
    fontSize: 13,
    fontWeight: '400',
    color: colors.textSecondary,
  },
  save: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.brandLight,
    marginBottom: 6,
  },
  error: {
    fontSize: 13,
    color: colors.error,
    textAlign: 'center',
    marginTop: 8,
    marginBottom: 4,
  },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.brand,
    borderRadius: 12,
    paddingVertical: 14,
    width: '100%',
    marginTop: 16,
  },
  ctaDisabled: {
    opacity: 0.6,
  },
  ctaTxt: {
    color: colors.white,
    fontSize: 15,
    fontWeight: '700',
  },
  note: {
    fontSize: 11,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: 12,
    lineHeight: 16,
  },
  secure: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 14,
  },
  secureTxt: {
    fontSize: 11,
    color: colors.textTertiary,
  },
});
