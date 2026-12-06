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
import { Screen, Eyebrow, Field, Button, GUTTER } from '../../src/components/ui';
import { useAuth } from '../../src/services/AuthContext';

export default function LoginScreen() {
  const { login } = useAuth();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  // First launch → walk through onboarding before showing login.
  useEffect(() => {
    SecureStore.getItemAsync(ONBOARDING_KEY)
      .then((v) => { if (!v) router.replace('/(auth)/onboarding'); })
      .catch(() => {});
  }, []);

  const handleLogin = async () => {
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !password) {
      toast.error('Please enter email and password');
      return;
    }
    if (!trimmedEmail.includes('@')) {
      toast.error('Please enter a valid email address');
      return;
    }
    if (password.length < 6) {
      toast.error('Password must be at least 6 characters');
      return;
    }
    setLoading(true);
    try {
      await login(trimmedEmail, password);
      setPassword(''); // Clear password from memory
    } catch (err: unknown) {
      const axiosErr = err as { response?: { status?: number; data?: { detail?: string } }; message?: string };
      let msg = 'Login failed. Check your credentials.';
      if (axiosErr.response?.status === 401) {
        msg = 'Invalid email or password.';
      } else if (axiosErr.response?.data?.detail) {
        msg = axiosErr.response.data.detail;
      } else if (!axiosErr.response) {
        msg = 'Network error. Please check your connection.';
      }
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView
          contentContainerStyle={[s.inner, { paddingTop: insets.top + 48, paddingBottom: insets.bottom + 24 }]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={s.brand}>
            <View style={s.mark}><Text style={s.markText}>O</Text></View>
            <Eyebrow>Olink Dispatch</Eyebrow>
          </View>
          <Text style={s.title}>Calm control for <Text style={s.titleEm}>the people who keep trucks moving.</Text></Text>
          <Text style={s.sub}>Sign in to approve replies, assign loads and run payroll.</Text>

          <View style={s.form}>
            <Field
              label="Email"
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
              label="Password"
              placeholder="Your password"
              secureTextEntry
              textContentType="password"
              autoComplete="password"
              value={password}
              onChangeText={setPassword}
              onSubmitEditing={handleLogin}
              returnKeyType="go"
            />
            <Button size="lg" label="Sign In" loading={loading} onPress={handleLogin} style={{ marginTop: 22 }} />
          </View>

          <Text style={s.footer}>Olink Technologies LLC · v{Constants.expoConfig?.version ?? '?'}</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const s = StyleSheet.create({
  inner: { flexGrow: 1, paddingHorizontal: GUTTER + 4 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 28 },
  mark: { width: 34, height: 34, borderRadius: 10, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  markText: { fontFamily: fonts.display, fontSize: 22, color: colors.accentInk, marginTop: -2 },
  title: { fontFamily: fonts.display, fontSize: 40, lineHeight: 44, color: colors.textPrimary, letterSpacing: -0.4 },
  titleEm: { fontFamily: fonts.displayItalic, color: colors.accent },
  sub: { fontSize: 16, color: colors.textMuted, marginTop: 14, lineHeight: 21 },
  form: { marginTop: 30 },
  footer: { textAlign: 'center', color: colors.textTertiary, fontSize: 13, marginTop: 'auto', paddingTop: 40 },
});
