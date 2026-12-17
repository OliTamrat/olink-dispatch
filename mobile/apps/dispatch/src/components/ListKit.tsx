/**
 * One way to organise every list in the Dispatch app (v5), matching the web
 * console: a search field, status chips that carry their counts, a "Sort and
 * filter" sheet, group headers inside the list, and the same empty, error and
 * loading states. Screens keep their own rows; this file keeps them consistent.
 */
import React, { useState } from 'react';
import { View, StyleSheet, Pressable, ScrollView, TextInput } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';
import { Search, X, SlidersHorizontal, Check } from 'lucide-react-native';
import Text from './AppText';
import { Eyebrow, Sheet, Button, EmptyState } from './ui';
import ErrorRetry from './ErrorRetry';
import { ListSkeleton } from './LoadingSkeleton';
import { colors, fonts } from '../constants/theme';

export { EmptyState, ErrorRetry, ListSkeleton };

export type Option = { value: string; label: string };
export type CountChip = { key: string; label: string; count?: number };
export type FilterGroup = { key: string; label: string; value: string; onChange: (v: string) => void; options: Option[] };

/** Search box with a clear button. */
export function SearchField({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const { t } = useTranslation();
  return (
    <View style={s.search}>
      <Search size={16} color={colors.textTertiary} />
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
        <Pressable accessibilityRole="button" accessibilityLabel={t('list.clearSearch', 'Clear search')} hitSlop={10} onPress={() => onChange('')}>
          <X size={15} color={colors.textMuted} />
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
            onPress={() => { Haptics.selectionAsync(); onChange(c.key); }}
            hitSlop={{ top: 4, bottom: 4 }}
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
      <View style={s.row}>
        {search ? <View style={{ flex: 1 }}><SearchField {...search} /></View> : <View style={{ flex: 1 }} />}
        {hasSheet ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('list.sortFilter', 'Sort and filter')}
            onPress={() => setOpen(true)}
            style={[s.filterBtn, active > 0 && s.filterBtnOn]}
          >
            <SlidersHorizontal size={16} color={active > 0 ? colors.accent : colors.textSecondary} />
            {active > 0 ? <Text style={s.filterCount}>{active}</Text> : null}
          </Pressable>
        ) : null}
      </View>
      {chips ? <CountChips {...chips} /> : null}
      {(narrowed && onClear) || (shown !== undefined && total !== undefined) ? (
        <View style={s.meta}>
          {shown !== undefined && total !== undefined ? (
            <Text style={s.metaText}>
              {shown === total ? t('list.shown', { n: total, defaultValue: '{{n}} shown' }) : t('list.shownOf', { shown, n: total, defaultValue: '{{shown}} of {{n}} shown' })}
            </Text>
          ) : null}
          {narrowed && onClear ? (
            <Pressable accessibilityRole="button" onPress={onClear} hitSlop={8}>
              <Text style={s.metaLink}>{t('list.clearFilters', 'Clear filters')}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {hasSheet ? (
        <Sheet
          visible={open}
          onClose={() => setOpen(false)}
          title={t('list.sortFilter', 'Sort and filter')}
          footer={
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {onClear ? <Button label={t('list.clearFilters', 'Clear filters')} variant="secondary" onPress={() => { onClear(); }} style={{ flex: 1 }} /> : null}
              <Button label={t('list.done', 'Done')} onPress={() => setOpen(false)} style={{ flex: 1 }} />
            </View>
          }
        >
          {sort ? <OptionGroup label={t('list.sort', 'Sort')} value={sort.value} onChange={sort.onChange} options={sort.options} /> : null}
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
              {on ? <Check size={16} color={colors.accent} /> : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** A divider inside a list naming the group below it, with its count. */
export function GroupHeader({ label, count, color }: { label: string; count?: number; color?: string }) {
  return (
    <View style={s.group}>
      {color ? <View style={[s.groupDot, { backgroundColor: color }]} /> : null}
      <Eyebrow>{label}</Eyebrow>
      {count !== undefined ? <Text style={s.groupCount}>{count}</Text> : null}
    </View>
  );
}

/* ── helpers ── */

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

/** True when the date falls in the window ('', today, next7, past7, past30). */
export function inWindow(iso: string | null | undefined, w: string, now = new Date()): boolean {
  if (!w) return true;
  if (!iso) return false;
  const d = new Date(iso).getTime();
  if (Number.isNaN(d)) return false;
  const day = 86_400_000;
  const start = new Date(now); start.setHours(0, 0, 0, 0);
  const st = start.getTime();
  if (w === 'today') return d >= st && d < st + day;
  if (w === 'next7') return d >= st && d < st + 8 * day;
  if (w === 'past7') return d >= st - 7 * day && d < st + day;
  if (w === 'past30') return d >= st - 30 * day && d < st + day;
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

const s = StyleSheet.create({
  bar: { gap: 10, marginBottom: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, borderRadius: 12, borderWidth: 1, borderColor: colors.inputLine, backgroundColor: colors.panel, paddingHorizontal: 12 },
  searchInput: { flex: 1, color: colors.textPrimary, fontSize: 15, paddingVertical: 0 },
  filterBtn: { height: 44, minWidth: 44, paddingHorizontal: 11, borderRadius: 12, borderWidth: 0.5, borderColor: colors.border, backgroundColor: colors.panel, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  filterBtnOn: { borderColor: colors.accentLine, backgroundColor: colors.accentSoft },
  filterCount: { color: colors.accent, fontFamily: fonts.mono, fontSize: 13 },
  chips: { gap: 6, paddingRight: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 12, borderRadius: 10, borderWidth: 0.5, borderColor: colors.border, backgroundColor: colors.panel },
  chipOn: { backgroundColor: colors.accentSoft, borderColor: colors.accentLine },
  chipText: { color: colors.textMuted, fontSize: 14 },
  chipTextOn: { color: colors.accent, fontWeight: '600' },
  chipCount: { color: colors.textTertiary, fontFamily: fonts.mono, fontSize: 13 },
  chipCountOn: { color: colors.accent },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  metaText: { color: colors.textTertiary, fontSize: 13 },
  metaLink: { color: colors.accent, fontSize: 13 },
  optPanel: { backgroundColor: colors.panel, borderRadius: 14, borderWidth: 0.5, borderColor: colors.border, overflow: 'hidden' },
  opt: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 13 },
  optDivider: { borderTopWidth: 0.5, borderTopColor: colors.border },
  optText: { color: colors.textBody, fontSize: 15, flex: 1, marginRight: 10 },
  group: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 18, marginBottom: 8 },
  groupDot: { width: 7, height: 7, borderRadius: 4 },
  groupCount: { color: colors.textTertiary, fontFamily: fonts.mono, fontSize: 13 },
});
