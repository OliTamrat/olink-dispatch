/**
 * One way to organise every list in the Driver app (v5), the same as the
 * Dispatch app and the web console: a search field, status chips that carry
 * their counts, a "Sort and filter" sheet, group headers inside the list, and
 * the same loading, empty and error states. Screens keep their own rows; this
 * file keeps them consistent. Sizes follow the cab scale in lib/theme.ts.
 */
import React, { useState } from 'react';
import { View, StyleSheet, Pressable, ScrollView, TextInput } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';
import { Search, X, SlidersHorizontal, Check, WifiOff, RefreshCw, SearchX } from 'lucide-react-native';
import Text from './AppText';
import { Eyebrow, Sheet, Button, EmptyState, Notice } from './ui';
import { colors, fonts, textSize, leading, touch } from '../lib/theme';
import { dateLocale } from '../lib/format';
import { getCurrentLoadOrThrow } from '../lib/api';

export { EmptyState };

export type Option = { value: string; label: string };
export type CountChip = { key: string; label: string; count?: number };
export type FilterGroup = { key: string; label: string; value: string; onChange: (v: string) => void; options: Option[] };

/** Search box with a clear button. */
export function SearchField({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const { t } = useTranslation();
  return (
    <View style={s.search}>
      <Search size={18} color={colors.textTertiary} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.textTertiary}
        accessibilityLabel={placeholder}
        autoCorrect={false}
        returnKeyType="search"
        style={s.searchInput}
      />
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t('v5.list.clearSearch', 'Clear search')} hitSlop={12} onPress={() => onChange('')}>
          <X size={18} color={colors.textMuted} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Chips with their counts, scrolling sideways. */
export function CountChips({ items, value, onChange }: { items: CountChip[]; value: string; onChange: (k: string) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips} accessibilityRole="tablist">
      {items.map((c) => {
        const on = c.key === value;
        return (
          <Pressable
            key={c.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={c.count !== undefined ? `${c.label}, ${c.count}` : c.label}
            onPress={() => { Haptics.selectionAsync(); onChange(c.key); }}
            style={[s.chip, on && s.chipOn]}
          >
            <Text style={[s.chipText, on && s.chipTextOn]}>{c.label}</Text>
            {c.count !== undefined ? <Text style={[s.chipCount, on && s.chipCountOn]}>{c.count}</Text> : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/**
 * Search, chips and a "Sort and filter" button that opens a sheet with the
 * filters and the sort. Shows how many filters are set and how many rows show.
 * Leave out `search` and `sort` on short lists; chips work alone.
 */
export function Toolbar({ search, chips, filters = [], sort, onClear, shown, total }: {
  search?: { value: string; onChange: (v: string) => void; placeholder: string };
  chips?: { items: CountChip[]; value: string; onChange: (k: string) => void };
  filters?: FilterGroup[];
  sort?: { value: string; onChange: (v: string) => void; options: Option[] };
  onClear?: () => void;
  shown?: number;
  total?: number;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const active = filters.filter((f) => f.value !== '' && f.value !== 'all').length;
  const narrowed = active > 0 || !!search?.value || (!!chips && chips.value !== 'all');
  const hasSheet = filters.length > 0 || !!sort;
  return (
    <View style={s.bar}>
      {search || hasSheet ? (
        <View style={s.row}>
          {search ? <View style={{ flex: 1 }}><SearchField {...search} /></View> : <View style={{ flex: 1 }} />}
          {hasSheet ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('v5.list.sortFilter', 'Sort and filter')}
              onPress={() => { Haptics.selectionAsync(); setOpen(true); }}
              style={[s.filterBtn, active > 0 && s.filterBtnOn]}
            >
              <SlidersHorizontal size={18} color={active > 0 ? colors.accent : colors.textSecondary} />
              {active > 0 ? <Text style={s.filterCount}>{active}</Text> : null}
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {chips ? <CountChips {...chips} /> : null}
      {(narrowed && onClear) || (narrowed && shown !== undefined && total !== undefined) ? (
        <View style={s.meta}>
          {shown !== undefined && total !== undefined ? (
            <Text style={s.metaText}>
              {shown === total
                ? t('v5.list.shown', { n: total, defaultValue: '{{n}} shown' })
                : t('v5.list.shownOf', { shown, n: total, defaultValue: '{{shown}} of {{n}} shown' })}
            </Text>
          ) : null}
          {narrowed && onClear ? (
            <Pressable accessibilityRole="button" onPress={onClear} hitSlop={10}>
              <Text style={s.metaLink}>{t('v5.list.clearFilters', 'Clear filters')}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {hasSheet ? (
        <Sheet
          visible={open}
          onClose={() => setOpen(false)}
          title={t('v5.list.sortFilter', 'Sort and filter')}
          footer={
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {onClear ? <Button label={t('v5.list.clearFilters', 'Clear filters')} variant="secondary" onPress={onClear} style={{ flex: 1 }} /> : null}
              <Button label={t('v5.list.done', 'Done')} onPress={() => setOpen(false)} style={{ flex: 1 }} />
            </View>
          }
        >
          {sort ? <OptionGroup label={t('v5.list.sort', 'Sort')} value={sort.value} onChange={sort.onChange} options={sort.options} /> : null}
          {filters.map((f) => <OptionGroup key={f.key} label={f.label} value={f.value} onChange={f.onChange} options={f.options} />)}
        </Sheet>
      ) : null}
    </View>
  );
}

function OptionGroup({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: Option[] }) {
  return (
    <View style={{ marginTop: 14 }}>
      <Eyebrow style={{ marginBottom: 6 }}>{label}</Eyebrow>
      <View style={s.optPanel}>
        {options.map((o, i) => {
          const on = o.value === value;
          return (
            <Pressable
              key={o.value || '__all'}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              onPress={() => { Haptics.selectionAsync(); onChange(o.value); }}
              style={[s.opt, i > 0 && s.optDivider]}
            >
              <Text style={[s.optText, on && { color: colors.accent }]} numberOfLines={1}>{o.label}</Text>
              {on ? <Check size={18} color={colors.accent} /> : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** A divider inside a list naming the group below it, with its count and an optional figure (a total). */
export function GroupHeader({ label, count, color, trailing, first }: {
  label: string; count?: number; color?: string; trailing?: string; first?: boolean;
}) {
  return (
    <View style={[s.group, first && { marginTop: 4 }]}>
      {color ? <View style={[s.groupDot, { backgroundColor: color }]} /> : null}
      <Eyebrow>{label}</Eyebrow>
      {count !== undefined ? <Text style={s.groupCount}>{count}</Text> : null}
      {trailing ? <Text style={s.groupTrailing}>{trailing}</Text> : null}
    </View>
  );
}

/* ── states ── */

/** Grey bars while a list loads, in the panel look. */
export function ListSkeleton({ count = 3 }: { count?: number }) {
  return (
    <View style={s.skPanel} accessibilityLabel="Loading" accessibilityRole="progressbar">
      {Array.from({ length: count }).map((_, i) => (
        <View key={i} style={[s.skRow, i > 0 && s.optDivider]}>
          <View style={{ flex: 1, gap: 8 }}>
            <View style={[s.skBar, { width: '62%', height: 16 }]} />
            <View style={[s.skBar, { width: '40%', height: 12 }]} />
          </View>
          <View style={[s.skBar, { width: 56, height: 16 }]} />
        </View>
      ))}
    </View>
  );
}

/** First load failed and there is nothing to show: say so, with Try again. */
export function ErrorRetry({ onRetry, title, body }: { onRetry: () => void; title?: string; body?: string }) {
  const { t } = useTranslation();
  return (
    <View style={s.error}>
      <WifiOff size={28} color={colors.warning} strokeWidth={1.6} />
      <Text style={s.errorTitle}>{title ?? t('v5.list.errorTitle', 'Could not load this')}</Text>
      <Text style={s.errorBody}>{body ?? t('v5.list.errorBody', 'Check your signal and try again.')}</Text>
      <Button label={t('v5.list.tryAgain', 'Try again')} variant="secondary" icon={RefreshCw} onPress={onRetry} style={{ marginTop: 10, paddingHorizontal: 22 }} />
    </View>
  );
}

/** A refresh failed but older data is still on screen. */
export function StaleNotice({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t('v5.list.tryAgain', 'Try again')} onPress={onRetry}>
      <Notice>{t('v5.list.stale', 'Could not refresh. Showing what you had. Tap to try again.')}</Notice>
    </Pressable>
  );
}

/** Filters hid every row: a different message from "nothing yet", with Clear filters. */
export function NoMatches({ onClear }: { onClear: () => void }) {
  const { t } = useTranslation();
  return (
    <EmptyState
      icon={SearchX}
      title={t('v5.list.noMatches', 'Nothing matches')}
      body={t('v5.list.noMatchesBody', 'Try another search or clear the filters.')}
      action={<Button label={t('v5.list.clearFilters', 'Clear filters')} variant="ghost" onPress={onClear} style={{ marginTop: 10, paddingHorizontal: 22 }} />}
    />
  );
}

/* ── helpers ── */

/**
 * The list calls in lib/api answer [] when a request fails, which reads as
 * "nothing yet". This cheap call throws instead, so a screen can tell no
 * signal apart from an empty list and keep the last data on screen.
 */
export async function reachable(): Promise<boolean> {
  try { await getCurrentLoadOrThrow(); return true } catch { return false }
}

export function optionsFrom<T>(items: T[], pick: (x: T) => string | null | undefined, allLabel: string): Option[] {
  const set = new Set<string>();
  for (const x of items) { const v = pick(x); if (v) set.add(v); }
  return [{ value: '', label: allLabel }, ...Array.from(set).sort((a, b) => a.localeCompare(b)).map((v) => ({ value: v, label: v }))];
}

export function matches(q: string, ...fields: (string | number | null | undefined)[]): boolean {
  const s2 = q.trim().toLowerCase();
  if (!s2) return true;
  return fields.some((f) => f !== null && f !== undefined && String(f).toLowerCase().includes(s2));
}

/** Parse an ISO time or a date-only string ("2026-12-13", read as that local day). */
export function toTime(iso: string | null | undefined): number {
  if (!iso) return NaN;
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00`).getTime() : new Date(iso).getTime();
}

/** True when the date falls in the window ('', today, next7, past7, past30, past90). */
export function inWindow(iso: string | null | undefined, w: string, now = new Date()): boolean {
  if (!w) return true;
  const d = toTime(iso);
  if (Number.isNaN(d)) return false;
  const day = 86_400_000;
  const start = new Date(now); start.setHours(0, 0, 0, 0);
  const st = start.getTime();
  if (w === 'today') return d >= st && d < st + day;
  if (w === 'next7') return d >= st && d < st + 8 * day;
  if (w === 'past7') return d >= st - 7 * day && d < st + day;
  if (w === 'past30') return d >= st - 30 * day && d < st + day;
  if (w === 'past90') return d >= st - 90 * day && d < st + day;
  return true;
}

/** "Dallas, TX" from a full street address. */
export function cityOf(addr: string | null | undefined): string {
  if (!addr) return '—';
  const parts = addr.split(',').map((x) => x.trim()).filter(Boolean);
  if (parts.length >= 3 && /^(USA|US|United States)$/i.test(parts[parts.length - 1])) parts.pop();
  if (parts.length >= 2) return `${parts[parts.length - 2]}, ${parts[parts.length - 1].replace(/\s*\d{5}(-\d{4})?$/, '')}`;
  return addr;
}

/** "$2.41/mi" when both numbers exist, else null. */
export function perMile(rate: number | null | undefined, miles: number | null | undefined): string | null {
  if (rate == null || !miles) return null;
  return `$${(rate / miles).toFixed(2)}/mi`;
}

/** Monday 00:00 local of the week holding `t`. */
export function weekStart(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

/** "Dec 13" */
export function dayLabel(t: number): string {
  return new Date(t).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' });
}

/** "December 2026" */
export function monthLabel(t: number): string {
  return new Date(t).toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' });
}

/** Group rows in the order given, keyed by `key`, keeping the first label seen for each key. */
export function groupBy<T>(items: T[], key: (x: T) => string, label: (x: T) => string): { key: string; label: string; items: T[] }[] {
  const out: { key: string; label: string; items: T[] }[] = [];
  const at = new Map<string, number>();
  for (const x of items) {
    const k = key(x);
    let i = at.get(k);
    if (i === undefined) { i = out.length; at.set(k, i); out.push({ key: k, label: label(x), items: [] }); }
    out[i].items.push(x);
  }
  return out;
}

const s = StyleSheet.create({
  bar: { gap: 10, marginBottom: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: touch.action, borderRadius: 14, borderWidth: 1, borderColor: colors.inputLine, backgroundColor: colors.panel, paddingHorizontal: 14 },
  searchInput: { flex: 1, color: colors.textPrimary, fontSize: textSize.body, paddingVertical: 0 },
  filterBtn: { height: touch.action, minWidth: touch.action, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  filterBtnOn: { borderColor: colors.accentLine, backgroundColor: colors.accentSoft },
  filterCount: { color: colors.accent, fontFamily: fonts.mono, fontSize: textSize.min },
  chips: { gap: 6, paddingRight: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: touch.min - 4, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel },
  chipOn: { backgroundColor: colors.accentSoft, borderColor: colors.accentLine },
  chipText: { color: colors.textMuted, fontSize: textSize.secondary, fontWeight: '500' },
  chipTextOn: { color: colors.accent, fontWeight: '600' },
  chipCount: { color: colors.textMuted, fontFamily: fonts.mono, fontSize: textSize.min },
  chipCountOn: { color: colors.accent },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  metaText: { color: colors.textMuted, fontSize: textSize.min },
  metaLink: { color: colors.accent, fontSize: textSize.min, fontWeight: '600' },
  optPanel: { backgroundColor: colors.cardFace, borderRadius: 14, borderWidth: 1, borderColor: colors.cardEdge, overflow: 'hidden' },
  opt: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, minHeight: touch.action },
  optDivider: { borderTopWidth: 1, borderTopColor: colors.border },
  optText: { color: colors.textBody, fontSize: textSize.body, flex: 1, marginRight: 10 },
  group: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 20, marginBottom: 8, paddingHorizontal: 4 },
  groupDot: { width: 8, height: 8, borderRadius: 4 },
  groupCount: { color: colors.textMuted, fontFamily: fonts.mono, fontSize: textSize.min },
  groupTrailing: { marginLeft: 'auto', color: colors.textMuted, fontFamily: fonts.mono, fontSize: textSize.min },
  skPanel: { backgroundColor: colors.cardFace, borderRadius: 16, borderWidth: 1, borderColor: colors.cardEdge, overflow: 'hidden' },
  skRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, minHeight: touch.cab + 12 },
  skBar: { backgroundColor: colors.panelPressed, borderRadius: 6 },
  error: { alignItems: 'center', paddingVertical: 40, paddingHorizontal: 24, gap: 6 },
  errorTitle: { fontFamily: fonts.display, fontSize: 22, color: colors.textPrimary, marginTop: 6, textAlign: 'center' },
  errorBody: { fontSize: textSize.secondary, color: colors.textMuted, textAlign: 'center', lineHeight: leading.secondary },
});
