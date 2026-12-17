/**
 * The driver's day brief (ADR-0020): a short text and up to three points,
 * coloured by meaning — green good, amber a risk, lilac the next thing to do,
 * plain for information. The source line says what it read and when, so an
 * old brief is obvious. Every number in it was computed by the API.
 */
import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Sparkles } from 'lucide-react-native';
import Text from './AppText';
import { colors, textSize, leading } from '../lib/theme';
import { dateLocale } from '../lib/format';
import type { DriverBrief } from '../lib/api';

const TONE: Record<DriverBrief['points'][number]['tone'], string> = {
  good: colors.success,
  risk: colors.warning,
  next: colors.accent,
  info: colors.textMuted,
};

const SOURCE_KEY: Record<string, [string, string]> = {
  loads: ['brief.src.loads', 'your loads'],
  gps: ['brief.src.gps', 'GPS'],
  eld: ['brief.src.eld', 'your ELD'],
  weather: ['brief.src.weather', 'the National Weather Service'],
  pay: ['brief.src.pay', 'your pay'],
};

export default function BriefCard({ brief, loading }: { brief: DriverBrief | null; loading?: boolean }) {
  const { t } = useTranslation();
  if (!brief) return loading ? <View style={[s.card, s.skeleton]} /> : null;
  const at = new Date(/(Z|[+-]\d\d:?\d\d)$/i.test(brief.generated_at) ? brief.generated_at : `${brief.generated_at}Z`)
    .toLocaleTimeString(dateLocale(), { hour: 'numeric', minute: '2-digit' });
  const from = brief.sources.map((k) => (SOURCE_KEY[k] ? t(...SOURCE_KEY[k]) : k)).join(', ');
  return (
    <View style={s.card} accessibilityRole="summary">
      <View style={s.head}>
        <Sparkles size={18} color={colors.accent} />
        <Text style={s.title}>{brief.period === 'day' ? t('brief.today', 'Your day') : t('brief.week', 'Your week')}</Text>
      </View>
      <Text style={s.text}>{brief.text}</Text>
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
      <Text style={s.source}>{t('brief.source', 'From {{from}} · {{time}}', { from, time: at })}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  card: { marginBottom: 6, padding: 18, borderRadius: 20, backgroundColor: colors.accentSoft, borderWidth: 1, borderColor: colors.accentLine, gap: 12 },
  skeleton: { height: 150, backgroundColor: colors.panel, borderColor: colors.border },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: textSize.secondary, fontWeight: '600', color: colors.accent },
  text: { fontSize: textSize.body, lineHeight: leading.body, color: colors.textPrimary },
  point: { flexDirection: 'row', gap: 10 },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 8 },
  pointText: { flex: 1, fontSize: textSize.body, lineHeight: leading.body, color: colors.textBody },
  source: { fontSize: textSize.min, lineHeight: leading.min, color: colors.textMuted },
});
