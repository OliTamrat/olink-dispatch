import { colors, fonts, onColor } from '../../src/constants/theme';
import React, { useRef, useState } from 'react';
import { View, StyleSheet, Pressable, Dimensions, FlatList, Animated } from 'react-native';
import Text from '../../src/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import * as SecureStore from 'expo-secure-store';
import { useTranslation } from 'react-i18next';
import {
  Mail, LayoutDashboard, Search, Zap, Users, DollarSign, ChevronRight,
} from 'lucide-react-native';

const { width: SCREEN_W } = Dimensions.get('window');

export const ONBOARDING_KEY = 'olink_dispatch_onboarded';

const SLIDE_CONFIG = [
  { icon: LayoutDashboard, accentIcon: Mail, color: colors.brandLight, key: 'slide1' },
  { icon: Search, accentIcon: Zap, color: colors.success, key: 'slide2' },
  { icon: Users, accentIcon: DollarSign, color: colors.warning, key: 'slide3' },
];

export default function OnboardingScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useTranslation();
  const [currentIndex, setCurrentIndex] = useState(0);

  const SLIDES = SLIDE_CONFIG.map((sl) => ({
    ...sl,
    title: t(`onboarding.${sl.key}Title`),
    subtitle: t(`onboarding.${sl.key}Subtitle`),
    features: [1, 2, 3].map((n) => t(`onboarding.${sl.key}Feature${n}`)),
  }));
  const flatListRef = useRef<FlatList>(null);
  const scrollX = useRef(new Animated.Value(0)).current;

  async function handleComplete() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    await SecureStore.setItemAsync(ONBOARDING_KEY, 'true');
    router.replace('/(auth)');
  }

  function handleNext() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (currentIndex < SLIDES.length - 1) {
      flatListRef.current?.scrollToIndex({ index: currentIndex + 1 });
    } else {
      handleComplete();
    }
  }

  return (
    <View style={[s.root, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <View style={s.topBar}>
        <View />
        {currentIndex < SLIDES.length - 1 && (
          <Pressable onPress={handleComplete} hitSlop={10}>
            <Text style={s.skipText}>{t('onboarding.skip')}</Text>
          </Pressable>
        )}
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
        renderItem={({ item }) => (
          <View style={[s.slide, { width: SCREEN_W }]}>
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

      <View style={s.bottomBar}>
        <View style={s.dots}>
          {SLIDES.map((slide, i) => {
            const inputRange = [(i - 1) * SCREEN_W, i * SCREEN_W, (i + 1) * SCREEN_W];
            const dotWidth = scrollX.interpolate({ inputRange, outputRange: [8, 28, 8], extrapolate: 'clamp' });
            const dotOpacity = scrollX.interpolate({ inputRange, outputRange: [0.3, 1, 0.3], extrapolate: 'clamp' });
            return (
              <Animated.View key={i} style={[s.dot, { width: dotWidth, opacity: dotOpacity, backgroundColor: slide.color }]} />
            );
          })}
        </View>

        <Pressable onPress={handleNext} style={[s.nextBtn, { backgroundColor: SLIDES[currentIndex].color }]}>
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
  );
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
  featureText: { fontSize: 15, fontWeight: '600', color: colors.textBody },
  bottomBar: { paddingHorizontal: 24, paddingBottom: 16, gap: 24 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  dot: { height: 8, borderRadius: 4 },
  nextBtn: { flexDirection: 'row', height: 58, borderRadius: 16, alignItems: 'center', justifyContent: 'center', gap: 6 },
  nextText: { fontSize: 18, fontWeight: '800', color: colors.white },
});
