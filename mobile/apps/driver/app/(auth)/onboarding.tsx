import { textSize, leading, colors, fonts } from '../../lib/theme';
import { Screen, Eyebrow, Button } from '../../components/ui';
import { useRef, useState } from 'react'
import { View, StyleSheet, Pressable, FlatList, Animated, ScrollView, useWindowDimensions } from 'react-native';
import Text from '../../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useTranslation } from 'react-i18next'
import {
  MapPin, Package, DollarSign, Truck, Navigation, Shield,
  Bell, Zap, ChevronRight,
} from 'lucide-react-native'

const SLIDE_CONFIG = [
  { icon: Navigation, accentIcon: MapPin, color: colors.brandLight, titleKey: 'onboarding.slide1Title', subtitleKey: 'onboarding.slide1Subtitle', featureKeys: ['onboarding.slide1Feature1', 'onboarding.slide1Feature2', 'onboarding.slide1Feature3'] },
  { icon: Package, accentIcon: Truck, color: colors.success, titleKey: 'onboarding.slide2Title', subtitleKey: 'onboarding.slide2Subtitle', featureKeys: ['onboarding.slide2Feature1', 'onboarding.slide2Feature2', 'onboarding.slide2Feature3'] },
  { icon: DollarSign, accentIcon: Zap, color: colors.warning, titleKey: 'onboarding.slide3Title', subtitleKey: 'onboarding.slide3Subtitle', featureKeys: ['onboarding.slide3Feature1', 'onboarding.slide3Feature2', 'onboarding.slide3Feature3'] },
]

export default function OnboardingScreen() {
  const insets = useSafeAreaInsets()
  // Read on every render, not once at load, so rotation and split view keep the pages whole.
  const { width: SCREEN_W, height: SCREEN_H } = useWindowDimensions()
  // Short phones (iPhone SE) get tighter spacing so a whole slide fits without scrolling.
  const short = SCREEN_H < 700
  const router = useRouter()
  const { t } = useTranslation()
  const [currentIndex, setCurrentIndex] = useState(0)

  const SLIDES = SLIDE_CONFIG.map(s => ({
    icon: s.icon,
    accentIcon: s.accentIcon,
    color: s.color,
    title: t(s.titleKey),
    subtitle: t(s.subtitleKey),
    features: s.featureKeys.map(k => t(k)),
  }))
  const flatListRef = useRef<FlatList>(null)
  const scrollX = useRef(new Animated.Value(0)).current

  async function handleComplete() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)
    await AsyncStorage.setItem('olink_onboarding_complete', 'true')
    router.replace('/(auth)')
  }

  function handleNext() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    if (currentIndex < SLIDES.length - 1) {
      flatListRef.current?.scrollToIndex({ index: currentIndex + 1 })
    } else {
      handleComplete()
    }
  }

  return (
    <Screen style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>
      <View style={s.topBar}>
        <Eyebrow>Olink Driver</Eyebrow>
        {currentIndex < SLIDES.length - 1 ? (
          <Pressable accessibilityRole="button" onPress={handleComplete} hitSlop={10} style={s.skipBtn}>
            <Text style={s.skip}>{t('onboarding.skip')}</Text>
          </Pressable>
        ) : <View />}
      </View>

      <Animated.FlatList
        ref={flatListRef}
        data={SLIDES}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        bounces={false}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: false })}
        onMomentumScrollEnd={(e) => setCurrentIndex(Math.round(e.nativeEvent.contentOffset.x / SCREEN_W))}
        keyExtractor={(_, i) => i.toString()}
        getItemLayout={(_, i) => ({ length: SCREEN_W, offset: SCREEN_W * i, index: i })}
        renderItem={({ item, index }) => (
          <View style={{ width: SCREEN_W }}>
            {/* Scrolls when a slide is taller than the phone (small screens, large text). */}
            <ScrollView contentContainerStyle={s.slide} showsVerticalScrollIndicator={false}>
              <View style={[s.iconTile, short && { marginBottom: 16 }]}><item.icon size={26} color={colors.accent} strokeWidth={1.6} /></View>
              <Eyebrow style={{ marginBottom: 10 }}>{t('onboarding.step', { i: index + 1, n: SLIDES.length, defaultValue: 'Step {{i}} of {{n}}' })}</Eyebrow>
              <Text style={s.title}>{item.title}</Text>
              <Text style={[s.subtitle, short && { marginBottom: 16 }]}>{item.subtitle}</Text>
              <View style={s.features}>
                {item.features.map((feat: string, i: number) => (
                  <View key={i} style={[s.feature, i === item.features.length - 1 && s.featureLast]}>
                    <Text style={s.featureNum}>{i + 1}</Text>
                    <Text style={s.featureText}>{feat}</Text>
                  </View>
                ))}
              </View>
            </ScrollView>
          </View>
        )}
      />

      <View style={s.bottom}>
        <View style={s.dots}>
          {SLIDES.map((_, i) => {
            const inputRange = [(i - 1) * SCREEN_W, i * SCREEN_W, (i + 1) * SCREEN_W];
            const width = scrollX.interpolate({ inputRange, outputRange: [6, 24, 6], extrapolate: 'clamp' });
            const opacity = scrollX.interpolate({ inputRange, outputRange: [0.35, 1, 0.35], extrapolate: 'clamp' });
            return <Animated.View key={i} style={[s.dot, { width, opacity }]} />;
          })}
        </View>
        <Button size="lg" label={currentIndex < SLIDES.length - 1 ? t('onboarding.next') : t('onboarding.getStarted')} onPress={handleNext} />
      </View>
    </Screen>
  );
}

const s = StyleSheet.create({
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 24, paddingVertical: 3, minHeight: 50 },
  skip: { fontSize: textSize.body, color: colors.textSecondary },
  skipBtn: { minHeight: 44, justifyContent: 'center' },
  slide: { flexGrow: 1, paddingHorizontal: 28, paddingVertical: 4, justifyContent: 'center' },
  iconTile: { width: 56, height: 56, borderRadius: 16, borderWidth: 0.5, borderColor: colors.accentLine, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 28 },
  title: { fontFamily: fonts.display, fontSize: 38, lineHeight: 43, color: colors.textPrimary, letterSpacing: -0.3, marginBottom: 14 },
  subtitle: { fontSize: textSize.body, color: colors.textMuted, lineHeight: leading.body, marginBottom: 26 },
  features: {},
  feature: { flexDirection: 'row', alignItems: 'baseline', gap: 14, paddingVertical: 13, borderTopWidth: 0.5, borderTopColor: colors.border },
  featureLast: { borderBottomWidth: 0.5, borderBottomColor: colors.border },
  featureNum: { fontFamily: fonts.display, fontSize: 22, color: colors.accent, width: 18 },
  featureText: { flex: 1, fontSize: textSize.body, color: colors.textBody, lineHeight: leading.body },
  bottom: { paddingHorizontal: 24, paddingTop: 10, paddingBottom: 12, gap: 22 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  dot: { height: 6, borderRadius: 3, backgroundColor: colors.accent },
});
