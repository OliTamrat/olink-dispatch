import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Sparkles } from 'lucide-react-native';
import Text from './AppText';
import { colors } from '../constants/theme';
import type { Brief } from '../services/operator';

const TONE: Record<Brief['points'][number]['tone'], string> = {
  good: colors.success,
  risk: colors.warning,
  next: colors.accent,
};

/**
 * The Olink brief (ADR-0020): a headline and up to three points, coloured by
 * meaning — green good news, amber a risk, lilac the next thing to do. The
 * source line says what it read and when, so a stale brief is obvious.
 */
export default function BriefCard({ brief, period }: { brief: Brief | null; period: 'today' | 'week' | 'month' }) {
  const { t, i18n } = useTranslation();
  if (!brief) return <View style={[s.card, s.skeleton]} />;
  const label = period === 'today' ? t('brief.today', 'today') : period === 'week' ? t('brief.week', 'this week') : t('brief.month', 'this month');
  const at = new Date(/(Z|[+-]\d\d:?\d\d)$/i.test(brief.generated_at) ? brief.generated_at : `${brief.generated_at}Z`)
    .toLocaleTimeString(i18n.language === 'es' ? 'es-US' : 'en-US', { hour: 'numeric', minute: '2-digit' });
  return (
    <View style={s.card} accessibilityRole="summary">
      <View style={s.head}>
        <Sparkles size={18} color={colors.accent} />
        <Text style={s.title}>{t('brief.title', 'Olink brief · {{period}}', { period: label })}</Text>
      </View>
      <Text style={s.headline}>{brief.headline}</Text>
      {brief.points.length ? (
        <View style={{ gap: 8 }}>
          {brief.points.map((p, i) => (
            <View key={i} style={s.point}>
              <View style={[s.dot, { backgroundColor: TONE[p.tone] }]} />
              <Text style={s.pointText}>{p.text}</Text>
            </View>
          ))}
        </View>
      ) : null}
      <Text style={s.source}>{t('brief.source', 'From your loads, inbox and drivers · {{time}}', { time: at })}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  card: { marginTop: 14, padding: 18, borderRadius: 20, backgroundColor: colors.accentSoft, borderWidth: 1, borderColor: colors.accentLine, gap: 12 },
  skeleton: { height: 170, backgroundColor: colors.card, borderColor: colors.border },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 15, fontWeight: '600', color: colors.accent },
  headline: { fontSize: 19, lineHeight: 27, color: colors.textPrimary },
  point: { flexDirection: 'row', gap: 10 },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 8 },
  pointText: { flex: 1, fontSize: 16, lineHeight: 22, color: colors.textBody },
  source: { fontSize: 13, color: colors.textTertiary },
});
