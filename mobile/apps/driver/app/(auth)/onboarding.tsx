import { colors, fonts, onColor } from '../../lib/theme';
import { useRef, useState } from 'react'
import { View, StyleSheet, Pressable, Dimensions, FlatList, Animated } from 'react-native';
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

const { width: SCREEN_W } = Dimensions.get('window')

const SLIDE_CONFIG = [
  { icon: Navigation, accentIcon: MapPin, color: colors.brandLight, titleKey: 'onboarding.slide1Title', subtitleKey: 'onboarding.slide1Subtitle', featureKeys: ['onboarding.slide1Feature1', 'onboarding.slide1Feature2', 'onboarding.slide1Feature3'] },
  { icon: Package, accentIcon: Truck, color: colors.success, titleKey: 'onboarding.slide2Title', subtitleKey: 'onboarding.slide2Subtitle', featureKeys: ['onboarding.slide2Feature1', 'onboarding.slide2Feature2', 'onboarding.slide2Feature3'] },
  { icon: DollarSign, accentIcon: Zap, color: colors.warning, titleKey: 'onboarding.slide3Title', subtitleKey: 'onboarding.slide3Subtitle', featureKeys: ['onboarding.slide3Feature1', 'onboarding.slide3Feature2', 'onboarding.slide3Feature3'] },
]

export default function OnboardingScreen() {
  const insets = useSafeAreaInsets()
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
    <View style={[s.root, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      {/* Skip */}
      <View style={s.topBar}>
        <View />
        {currentIndex < SLIDES.length - 1 && (
          <Pressable onPress={handleComplete}>
            <Text style={s.skipText}>{t('onboarding.skip')}</Text>
          </Pressable>
        )}
      </View>

      {/* Slides */}
      <Animated.FlatList
        ref={flatListRef}
        data={SLIDES}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        bounces={false}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: false })}
        onMomentumScrollEnd={e => setCurrentIndex(Math.round(e.nativeEvent.contentOffset.x / SCREEN_W))}
        keyExtractor={(_, i) => i.toString()}
        renderItem={({ item }) => (
          <View style={[s.slide, { width: SCREEN_W }]}>
            {/* Icon cluster */}
            <View style={s.iconCluster}>
              <View style={[s.mainIcon, { backgroundColor: `${item.color}15` }]}>
                <item.icon size={48} color={item.color} strokeWidth={1.5} />
              </View>
              <View style={[s.accentBubble, { backgroundColor: `${item.color}20`, top: 10, right: 40 }]}>
                <item.accentIcon size={20} color={item.color} />
              </View>
            </View>

            <Text style={s.slideTitle}>{item.title}</Text>
            <Text style={s.slideSubtitle}>{item.subtitle}</Text>

            {/* Feature list */}
            <View style={s.featureList}>
              {item.features.map((feat: string, i: number) => (
                <View key={i} style={s.featureRow}>
                  <View style={[s.featureCheck, { backgroundColor: `${item.color}15` }]}>
                    <Zap size={12} color={item.color} />
                  </View>
                  <Text style={s.featureText}>{feat}</Text>
                </View>
              ))}
            </View>
          </View>
        )}
      />

      {/* Bottom controls */}
      <View style={s.bottomBar}>
        {/* Dots */}
        <View style={s.dots}>
          {SLIDES.map((slide, i) => {
            const inputRange = [(i - 1) * SCREEN_W, i * SCREEN_W, (i + 1) * SCREEN_W]
            const dotWidth = scrollX.interpolate({ inputRange, outputRange: [8, 28, 8], extrapolate: 'clamp' })
            const dotOpacity = scrollX.interpolate({ inputRange, outputRange: [0.3, 1, 0.3], extrapolate: 'clamp' })
            return (
              <Animated.View key={i} style={[s.dot, {
                width: dotWidth,
                opacity: dotOpacity,
                backgroundColor: slide.color,
              }]} />
            )
          })}
        </View>

        {/* Next / Get Started button */}
        <Pressable onPress={handleNext}
          style={[s.nextBtn, { backgroundColor: SLIDES[currentIndex].color }]}>
          {currentIndex < SLIDES.length - 1 ? (
            <>
              <Text style={[s.nextText, { color: onColor(SLIDES[currentIndex].color) }]}>{t('onboarding.next')}</Text>
              <ChevronRight size={20} color={onColor(SLIDES[currentIndex].color)} />
            </>
          ) : (
            <Text style={[s.nextText, { color: onColor(SLIDES[currentIndex].color) }]}>{t('onboarding.getStarted')}</Text>
          )}
        </Pressable>
      </View>
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 24, paddingVertical: 12 },
  skipText: { fontSize: 16, fontWeight: '600', color: colors.textSecondary },

  slide: { flex: 1, paddingHorizontal: 32, justifyContent: 'center' },
  iconCluster: { alignItems: 'center', marginBottom: 40, position: 'relative' },
  mainIcon: { width: 120, height: 120, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
  accentBubble: { position: 'absolute', width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  slideTitle: { fontSize: 36, fontFamily: fonts.display, color: colors.textPrimary, letterSpacing: -0.2, lineHeight: 42, marginBottom: 16 },
  slideSubtitle: { fontSize: 16, color: colors.textSecondary, lineHeight: 24, marginBottom: 32 },

  featureList: { gap: 14 },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  featureCheck: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  featureText: { fontSize: 15, fontWeight: '600', color: '#D4D4D8' },

  bottomBar: { paddingHorizontal: 24, paddingBottom: 16, gap: 24 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  dot: { height: 8, borderRadius: 4 },
  nextBtn: { flexDirection: 'row', height: 58, borderRadius: 16, alignItems: 'center', justifyContent: 'center', gap: 6 },
  nextText: { fontSize: 18, fontWeight: '800', color: colors.white },
})
