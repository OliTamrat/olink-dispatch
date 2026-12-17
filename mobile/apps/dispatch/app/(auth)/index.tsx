import { toast } from '../../src/components/Toast';
import React, { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';
import { ONBOARDING_KEY } from './onboarding';
import { View, StyleSheet, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Text from '../../src/components/AppText';
import { colors, fonts } from '../../src/constants/theme';
import { Screen, Eyebrow, Field, Button, Panel, GUTTER } from '../../src/components/ui';
import { useAuth } from '../../src/services/AuthContext';
import { useTranslation } from 'react-i18next';
import { Lock } from 'lucide-react-native';
import StackedLogo from '../../src/components/brand/StackedLogo';

export default function LoginScreen() {
  const { login } = useAuth();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  // Hold the form back until we know this isn't a first launch, so the
  // sign-in screen doesn't flash before onboarding.
  const [ready, setReady] = useState(false);

  // First launch → walk through onboarding before showing login.
  useEffect(() => {
    SecureStore.getItemAsync(ONBOARDING_KEY)
      .then((v) => { if (!v) router.replace('/(auth)/onboarding'); else setReady(true); })
      .catch(() => setReady(true));
  }, []);

  const handleLogin = async () => {
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !password) {
      toast.error(t('v5more.auth.needBoth', 'Please enter email and password'));
      return;
    }
    if (!trimmedEmail.includes('@')) {
      toast.error(t('v5more.auth.badEmail', 'Please enter a valid email address'));
      return;
    }
    if (password.length < 6) {
      toast.error(t('v5more.auth.shortPassword', 'Password must be at least 6 characters'));
      return;
    }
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
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  if (!ready) return <Screen>{null}</Screen>;

  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView
          contentContainerStyle={[s.inner, { paddingTop: insets.top + 48, paddingBottom: insets.bottom + 24 }]}
          keyboardShouldPersistTaps="handled"
        >
          <StackedLogo height={56} style={s.brand} />
          <Text style={s.title}>{t('v5more.auth.title', 'Calm control for')} <Text style={s.titleEm}>{t('v5more.auth.titleEm', 'the people who keep trucks moving.')}</Text></Text>
          <Text style={s.sub}>{t('v5more.auth.sub', 'Sign in to approve replies, assign loads and run payroll.')}</Text>

          <Eyebrow style={s.formLabel}>{t('v5more.auth.signIn', 'Sign in')}</Eyebrow>
          <Panel style={s.form}>
            <View style={s.formInner}>
              <Field
                label={t('v5more.auth.email', 'Email')}
                placeholder="you@company.com"
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                textContentType="username"
                autoComplete="email"
                value={email}
                onChangeText={setEmail}
              />
              <Field
                label={t('v5more.auth.password', 'Password')}
                placeholder={t('v5more.auth.passwordPlaceholder', 'Your password')}
                secureTextEntry
                textContentType="password"
                autoComplete="password"
                value={password}
                onChangeText={setPassword}
                onSubmitEditing={handleLogin}
                returnKeyType="go"
              />
              <Button size="lg" label={loading ? t('v5more.auth.signingIn', 'Signing in…') : t('v5more.auth.signInBtn', 'Sign in')} loading={loading} onPress={handleLogin} style={{ marginTop: 22 }} />
            </View>
          </Panel>
          <View style={s.secure}>
            <Lock size={13} color={colors.textTertiary} />
            <Text style={s.secureText}>{t('v5more.auth.secure', 'Your password is never stored on this phone.')}</Text>
          </View>

          <Text style={s.footer}>Olink Technologies LLC · v{Constants.expoConfig?.version ?? '?'}</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const s = StyleSheet.create({
  inner: { flexGrow: 1, paddingHorizontal: GUTTER + 4 },
  brand: { alignSelf: 'flex-start', marginBottom: 28 },
  title: { fontFamily: fonts.display, fontSize: 40, lineHeight: 44, color: colors.textPrimary, letterSpacing: -0.4 },
  titleEm: { fontFamily: fonts.displayItalic, color: colors.accent },
  sub: { fontSize: 16, color: colors.textMuted, marginTop: 14, lineHeight: 21 },
  formLabel: { marginTop: 30, marginBottom: 8, paddingHorizontal: 4 },
  form: {},
  formInner: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 18 },
  secure: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 12, paddingHorizontal: 4 },
  secureText: { flex: 1, fontSize: 13, lineHeight: 17, color: colors.textTertiary },
  footer: { textAlign: 'center', color: colors.textTertiary, fontSize: 13, marginTop: 'auto', paddingTop: 40 },
});
