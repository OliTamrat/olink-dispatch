// Sign-in, "Night route" (Oli's pick, Dec 17 2026), the same layout as the Driver app: Design's 3D
// Dispatch logo in the calm space at the top, the form on a sheet at the thumb.
import React, { useEffect, useState } from 'react';
import { View, StyleSheet, KeyboardAvoidingView, Platform, ScrollView, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import * as Haptics from 'expo-haptics';
import Constants from 'expo-constants';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { Lock } from 'lucide-react-native';
import Text from '../../src/components/AppText';
import { Screen } from '../../src/components/ui';
import Logo3D from '../../src/components/brand/Logo3D';
import { heroCenter } from '../../src/components/auth/hero';
import { NightField, GoButton, LaneText, LangSwitch, display, SHEET } from '../../src/components/auth/kit';
import { colors } from '../../src/constants/theme';
import { useAuth } from '../../src/services/AuthContext';
import { ONBOARDING_KEY } from './onboarding';

export default function LoginScreen() {
  const { login } = useAuth();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useTranslation();
  const { height } = useWindowDimensions();
  const short = height < 700;
  const [heroH, setHeroH] = useState(0);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Hold the form back until we know this isn't a first launch, so the
  // sign-in screen doesn't flash before onboarding.
  const [ready, setReady] = useState(false);

  // First launch → walk through onboarding before showing login.
  useEffect(() => {
    SecureStore.getItemAsync(ONBOARDING_KEY)
      .then((v) => { if (!v) router.replace('/(auth)/onboarding'); else setReady(true); })
      .catch(() => setReady(true));
  }, []);

  const fail = (field: 'email' | 'form', msg: string) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    if (field === 'email') setEmailError(msg); else setError(msg);
  };

  const handleLogin = async () => {
    if (loading) return;
    setEmailError(null);
    setError(null);
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !password) return fail(trimmedEmail ? 'form' : 'email', t('v5more.auth.needBoth', 'Please enter email and password'));
    if (!trimmedEmail.includes('@')) return fail('email', t('v5more.auth.badEmail', 'Please enter a valid email address'));
    if (password.length < 6) return fail('form', t('v5more.auth.shortPassword', 'Password must be at least 6 characters'));
    setLoading(true);
    try {
      await login(trimmedEmail, password);
      setPassword(''); // Clear password from memory
    } catch (err: unknown) {
      const axiosErr = err as { response?: { status?: number; data?: { detail?: string } }; message?: string };
      let msg = t('v5more.auth.failed', 'Login failed. Check your credentials.');
      if (axiosErr.response?.status === 401) {
        msg = t('v5more.auth.invalid', 'Invalid email or password.');
      } else if (axiosErr.response?.data?.detail) {
        msg = axiosErr.response.data.detail;
      } else if (!axiosErr.response) {
        msg = t('v5more.auth.network', 'Network error. Please check your connection.');
      }
      fail('form', msg);
    } finally {
      setLoading(false);
    }
  };

  if (!ready) return <Screen>{null}</Screen>;

  const topBar = insets.top + 44;
  const cy = heroCenter(heroH, topBar, SHEET.overlap);
  const logo = short ? 60 : 88;
  const size = short ? 26 : 30;
  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" bounces={false} contentContainerStyle={{ flexGrow: 1 }}>
          <View style={[s.hero, { minHeight: topBar + logo * 2.2 }]} onLayout={(e) => setHeroH(Math.round(e.nativeEvent.layout.height))}>
            <View style={[s.topRow, { paddingTop: insets.top }]}><LangSwitch /></View>
            {heroH ? <View style={[s.logo, { top: cy - logo * 0.86 }]}><Logo3D size={logo} /></View> : null}
          </View>
          <View style={[s.sheet, { paddingBottom: insets.bottom + 14, paddingTop: short ? 18 : 26 }]}>
            <LaneText text={t('v5more.auth.lane', 'Calm control.')} size={size} />
            <Text style={display(size)} accessibilityRole="header">{t('v5more.auth.welcome', 'Welcome back.')}</Text>
            <Text style={s.sub}>{t('v5more.auth.sub', 'Sign in to approve replies, assign loads and run payroll.')}</Text>
            <NightField
              label={t('v5more.auth.email', 'Email')}
              placeholder="you@company.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="username"
              autoComplete="email"
              returnKeyType="next"
              value={email}
              onChangeText={(v) => { setEmail(v); setEmailError(null); }}
              error={emailError}
              style={{ marginTop: short ? 12 : 18 }}
            />
            <NightField
              label={t('v5more.auth.password', 'Password')}
              placeholder={t('v5more.auth.passwordPlaceholder', 'Your password')}
              password
              textContentType="password"
              autoComplete="password"
              returnKeyType="go"
              value={password}
              onChangeText={(v) => { setPassword(v); setError(null); }}
              onSubmitEditing={handleLogin}
              error={error}
              style={{ marginTop: 12 }}
            />
            <GoButton label={t('v5more.auth.signInBtn', 'Sign in')} loading={loading} onPress={handleLogin} style={{ marginTop: 16 }} />
            <View style={s.secure}>
              <Lock size={13} color={colors.textMuted} />
              <Text style={s.small}>{t('v5more.auth.secure', 'Your password is never stored on this phone.')}</Text>
            </View>
            <Text style={[s.small, s.footer]}>Olink Technologies LLC · v{Constants.expoConfig?.version ?? '?'}</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const s = StyleSheet.create({
  hero: { flex: 1 },
  topRow: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 14 },
  logo: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  sheet: { marginTop: -SHEET.overlap, paddingHorizontal: 20, borderTopLeftRadius: SHEET.radius, borderTopRightRadius: SHEET.radius, backgroundColor: SHEET.bg, borderTopWidth: 1, borderColor: SHEET.line },
  sub: { fontSize: 15, lineHeight: 21, color: colors.textMuted, marginTop: 6 },
  secure: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, marginTop: 12 },
  small: { fontSize: 13, lineHeight: 18, color: colors.textMuted },
  footer: { textAlign: 'center', marginTop: 4 },
});
