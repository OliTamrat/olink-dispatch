import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import Text from './AppText';
import { colors, fonts } from '../constants/theme';
import { compactMoney, money } from '../lib/format';
import type { LoadsInsights } from '../services/operator';

type Period = 'today' | 'week' | 'month';

/**
 * The Loads screen's numbers (ADR-0020): delivered gross, $ per mile and
 * loads for the period, each against the same stretch of the period before,
 * then lanes ranked by $ per mile. Every figure comes from the API — this
 * component only formats them, and says "—" rather than inventing a zero.
 */
export default function LoadsInsightsCard({ data, period }: { data: LoadsInsights | null; period: Period }) {
  const { t } = useTranslation();
  // One caption under the tiles says what the arrows compare with; repeating
  // it on every tile cut it off in Spanish.
  const vs = period === 'today' ? t('loadsScreen.vsYesterday', 'Arrows compare with yesterday at this time.') : period === 'week' ? t('loadsScreen.vsLastWeek', 'Arrows compare with the same point last week.') : t('loadsScreen.vsLastMonth', 'Arrows compare with the same point last month.');

  if (!data) {
    return (
      <View style={[s.tiles, { marginTop: 14 }]}>
        {[0, 1, 2].map((i) => <View key={i} style={[s.tile, s.skeleton]} />)}
      </View>
    );
  }

  const { current: c, change } = data;
  const arrow = (n: number | null, fmt: (x: number) => string) => {
    if (n == null) return { text: '—', color: colors.textTertiary };
    if (n === 0) return { text: t('loadsScreen.same', 'no change'), color: colors.textSecondary };
    return { text: `${n > 0 ? '▲' : '▼'} ${fmt(Math.abs(n))}`, color: n > 0 ? colors.success : colors.warning };
  };
  const tiles = [
    { value: c.loads ? compactMoney(c.gross) : '—', label: t('loadsScreen.gross', 'gross'), delta: arrow(c.loads || data.previous.loads ? change.gross : null, (x) => compactMoney(x)) },
    { value: c.rate_per_mile != null ? money(c.rate_per_mile, { cents: true }) : '—', label: t('loadsScreen.perMile', 'per mile'), delta: arrow(change.rate_per_mile, (x) => money(x, { cents: true })) },
    { value: String(c.loads), label: t('loadsScreen.loads', 'delivered'), delta: arrow(c.loads || data.previous.loads ? change.loads : null, (x) => String(x)) },
  ];
  const best = data.lanes[0]?.rate_per_mile ?? 0;

  return (
    <View style={{ marginTop: 14, gap: 22 }}>
      <View style={s.tiles}>
        {tiles.map((tile) => (
          <View key={tile.label} style={s.tile}>
            <Text style={s.value} numberOfLines={1} adjustsFontSizeToFit>{tile.value}</Text>
            <Text style={s.label}>{tile.label}</Text>
            <Text style={[s.delta, { color: tile.delta.color }]} numberOfLines={1}>{tile.delta.text}</Text>
          </View>
        ))}
      </View>
      <Text style={[s.foot, { marginTop: -12, paddingHorizontal: 4 }]}>{vs}</Text>

      {data.lanes.length ? (
        <View>
          <Text style={s.section}>{t('loadsScreen.lanes', 'Your lanes · $ per mile')}</Text>
          <View style={s.lanes}>
            {data.lanes.map((ln, i) => {
              const pct = best && ln.rate_per_mile ? Math.max(0.12, ln.rate_per_mile / best) : 0.12;
              const tone = i === 0 ? colors.success : i === data.lanes.length - 1 && data.lanes.length > 2 ? colors.warning : colors.accent;
              return (
                <View key={ln.lane} style={{ gap: 6 }}>
                  <View style={s.laneLine}>
                    <Text style={s.laneName} numberOfLines={1}>{ln.lane}</Text>
                    <Text style={s.laneRpm}>{ln.rate_per_mile != null ? money(ln.rate_per_mile, { cents: true }) : '—'}</Text>
                  </View>
                  <View style={s.track}><View style={[s.bar, { width: `${Math.round(pct * 100)}%`, backgroundColor: tone }]} /></View>
                  <Text style={s.laneSub}>{t('loadsScreen.laneLoads', { count: ln.loads, gross: compactMoney(ln.gross) })}</Text>
                </View>
              );
            })}
            <Text style={s.foot}>{t('loadsScreen.lanesFoot', 'Delivered loads, last 90 days')}</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  tiles: { flexDirection: 'row', gap: 10 },
  tile: { flex: 1, padding: 14, borderRadius: 16, backgroundColor: colors.cardFace, borderWidth: 1, borderColor: colors.cardEdge, gap: 2 },
  skeleton: { backgroundColor: colors.card },
  value: { fontSize: 22, fontWeight: '700', color: colors.textPrimary, fontVariant: ['lining-nums'] },
  label: { fontSize: 14, color: colors.textSecondary },
  delta: { fontSize: 14, fontWeight: '600', marginTop: 4 },
  section: { fontFamily: fonts.mono, fontSize: 13, letterSpacing: 1.5, textTransform: 'uppercase', color: colors.textMuted, marginBottom: 10, paddingHorizontal: 4 },
  lanes: { padding: 16, borderRadius: 16, backgroundColor: colors.cardFace, borderWidth: 1, borderColor: colors.cardEdge, gap: 16 },
  laneLine: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  laneName: { flex: 1, fontSize: 16, color: colors.textBody },
  laneRpm: { fontSize: 16, fontWeight: '700', color: colors.textPrimary, fontVariant: ['lining-nums'] },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.lineSoft, overflow: 'hidden' },
  bar: { height: 8, borderRadius: 4 },
  laneSub: { fontSize: 13, color: colors.textSecondary },
  foot: { fontSize: 13, color: colors.textTertiary },
});
