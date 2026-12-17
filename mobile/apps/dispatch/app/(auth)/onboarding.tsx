// Intro, "Night route", the same layout as the Driver app: page one shows Design's 3D Dispatch logo,
// the others a small card. The words and the button sit low, at the thumb.
import React, { useRef, useState } from 'react';
import { View, StyleSheet, FlatList, useWindowDimensions } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import * as SecureStore from 'expo-secure-store';
import { useTranslation } from 'react-i18next';
import Text from '../../src/components/AppText';
import { Screen } from '../../src/components/ui';
import Logo3D from '../../src/components/brand/Logo3D';
import { GoButton, QuietButton, Eyebrow, Chip, display, SHEET } from '../../src/components/auth/kit';
import { colors, fonts } from '../../src/constants/theme';

export const ONBOARDING_KEY = 'olink_dispatch_onboarded';

const PAGES = ['inbox', 'loads', 'office'] as const;

function LoadsArt() {
  const { t } = useTranslation();
  const rows = [
    { lane: 'ATL → DAL', rate: '$2.84', tone: 'good' as const },
    { lane: 'CHI → MEM', rate: '$2.41', tone: 'accent' as const },
    { lane: 'SAV → CLT', rate: '$2.20', tone: 'accent' as const },
  ];
  return (
    <View style={art.card} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Text style={art.label}>{t('v5more.intro.bestFirst', 'Best pay first').toUpperCase()}</Text>
      {rows.map((r, n) => (
        <View key={r.lane} style={[art.row, n > 0 && art.rowLine]}>
          <Text style={art.lane}>{r.lane}</Text>
          <Text style={[art.rate, n === 0 && { color: '#7FD6A4' }]}>{r.rate}<Text style={art.per}>/mi</Text></Text>
        </View>
      ))}
    </View>
  );
}

function OfficeArt() {
  const { t } = useTranslation();
  const rows = [
    { name: 'Truck 104', state: t('v5more.intro.loaded', 'Loaded'), c: colors.laneA },
    { name: 'Truck 221', state: t('v5more.intro.atPickup', 'At pickup'), c: colors.laneB },
    { name: 'Truck 087', state: t('v5more.intro.delivered', 'Delivered'), c: colors.laneC },
  ];
  return (
    <View style={art.card} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {rows.map((r, n) => (
        <View key={r.name} style={[art.row, n > 0 && art.rowLine]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={[art.dot, { backgroundColor: r.c }]} />
            <Text style={art.lane}>{r.name}</Text>
          </View>
          <Text style={art.state}>{r.state}</Text>
        </View>
      ))}
      <View style={{ marginTop: 12 }}><Chip label={t('v5more.intro.payrollFriday', 'Payroll ready Friday')} tone="good" /></View>
    </View>
  );
}

export default function OnboardingScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // Read on every render, so rotation and split view keep the pages whole.
  const { width, height } = useWindowDimensions();
  const short = height < 700;
  // ?p=1 opens a later page (used by the screen check).
  const { p } = useLocalSearchParams<{ p?: string }>();
  const start = Math.max(0, Math.min(PAGES.length - 1, Number(p) || 0));
  const [i, setI] = useState(start);
  const [listH, setListH] = useState(0);
  const list = useRef<FlatList>(null);
  const last = i === PAGES.length - 1;
  const logo = short ? 64 : 88;

  async function handleComplete() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    await SecureStore.setItemAsync(ONBOARDING_KEY, 'true');
    router.replace('/(auth)');
  }

  function handleNext() {
    if (last) return handleComplete();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    list.current?.scrollToIndex({ index: i + 1 });
  }

  return (
    <Screen style={{ paddingBottom: insets.bottom }}>
      <FlatList ref={list} data={PAGES} horizontal pagingEnabled showsHorizontalScrollIndicator={false} bounces={false}
        style={{ flex: 1 }}
        onLayout={(e) => setListH(Math.round(e.nativeEvent.layout.height))}
        keyExtractor={(x) => x}
        initialScrollIndex={start}
        onMomentumScrollEnd={(e) => setI(Math.round(e.nativeEvent.contentOffset.x / width))}
        getItemLayout={(_, n) => ({ length: width, offset: width * n, index: n })}
        renderItem={({ item, index }) => (
          <View style={{ width, height: listH }}>
            <View style={{ flex: 1 }}>
              {listH ? (
                <View style={[s.art, { top: insets.top + 44, bottom: 0 }]}>
                  {item === 'inbox' ? <Logo3D size={logo} /> : item === 'loads' ? <LoadsArt /> : <OfficeArt />}
                </View>
              ) : null}
            </View>
            <View style={s.text}>
              <Eyebrow>{t('v5more.intro.count', '{{i}} of {{n}}', { i: index + 1, n: PAGES.length })}</Eyebrow>
              <Text style={[display(width < 380 ? 26 : short ? 28 : 30), { marginTop: 10 }]} accessibilityRole="header">{t(`v5more.intro.${item}Title`)}</Text>
              <Text style={s.sub}>{t(`v5more.intro.${item}Sub`)}</Text>
            </View>
          </View>
        )}
      />
      <View style={[s.top, { top: insets.top }]} pointerEvents="box-none">
        {!last ? <QuietButton label={t('onboarding.skip')} onPress={handleComplete} textStyle={{ color: colors.textSecondary, fontSize: 15.5 }} style={{ paddingHorizontal: 12 }} /> : null}
      </View>
      <View style={s.bottom}>
        <View style={s.dots}>{PAGES.map((x, n) => <View key={x} style={[s.dot, n === i && s.dotOn]} />)}</View>
        <GoButton label={last ? t('onboarding.getStarted') : t('onboarding.next')} onPress={handleNext} />
      </View>
    </Screen>
  );
}

const art = StyleSheet.create({
  card: { width: 260, padding: 18, borderRadius: 20, backgroundColor: '#14161D', borderWidth: 1, borderColor: SHEET.line, shadowColor: colors.laneB, shadowOpacity: 0.22, shadowRadius: 36 },
  label: { fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1.3, color: colors.textMuted, marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 42 },
  rowLine: { borderTopWidth: 1, borderTopColor: SHEET.line },
  lane: { fontFamily: fonts.mono, fontSize: 14.5, color: colors.textPrimary },
  rate: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 17, color: colors.textPrimary },
  per: { fontSize: 13, color: colors.textMuted, fontFamily: 'PlusJakartaSans_500Medium' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  state: { fontSize: 14.5, fontWeight: '600', color: colors.textSecondary },
});

const s = StyleSheet.create({
  top: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', paddingRight: 12, minHeight: 44 },
  art: { position: 'absolute', left: 0, right: 0, alignItems: 'center', justifyContent: 'center' },
  text: { paddingHorizontal: 24, paddingTop: 4 },
  sub: { fontSize: 15.5, lineHeight: 22, color: colors.textMuted, marginTop: 8 },
  bottom: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 14, gap: 18 },
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.line2 },
  dotOn: { width: 22, backgroundColor: colors.accent },
});
