import { toast } from '../../src/components/Toast';
import { colors, fonts } from '../../src/constants/theme';
import {
  Screen, BackBar, PageHeader, Segmented, Chips, Panel, ListRow, InfoRow, StatRow, SectionLabel, Button, Field, Sheet, Notice, GUTTER, TAB_SCREEN_BOTTOM,
} from '../../src/components/ui';
import { Toolbar, GroupHeader, EmptyState, ErrorRetry, ListSkeleton, optionsFrom, matches } from '../../src/components/ListKit';
import { money } from '../../src/lib/format';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { View, StyleSheet, ScrollView, TextInput, Pressable, Linking, Animated, KeyboardAvoidingView, Platform, RefreshControl } from 'react-native';
import { useTranslation } from 'react-i18next';
import Text from '../../src/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import * as SecureStore from 'expo-secure-store';
import {
  Search, Sparkles, DollarSign, CheckCircle, Phone, ExternalLink, Package, ArrowUpDown, Heart, SlidersHorizontal,
} from 'lucide-react-native';
import { getMultiModeQuotes, getMultiDestQuotes, type WarpQuote } from '../../src/services/warp';


// State → zip + city name
const STATE_DATA: Record<string, { zip: string; city: string }> = {
  MD: { zip: '21201', city: 'Baltimore' }, VA: { zip: '23219', city: 'Richmond' },
  PA: { zip: '19103', city: 'Philadelphia' }, OH: { zip: '43215', city: 'Columbus' },
  NC: { zip: '28202', city: 'Charlotte' }, NY: { zip: '10001', city: 'New York' },
  NJ: { zip: '07102', city: 'Newark' }, GA: { zip: '30303', city: 'Atlanta' },
  SC: { zip: '29201', city: 'Columbia' }, TN: { zip: '37203', city: 'Nashville' },
  IL: { zip: '60601', city: 'Chicago' }, IN: { zip: '46204', city: 'Indianapolis' },
  TX: { zip: '77002', city: 'Houston' }, FL: { zip: '33101', city: 'Miami' },
  CA: { zip: '90012', city: 'Los Angeles' },
};

const ZIP_TO_CITY: Record<string, string> = Object.fromEntries(
  Object.entries(STATE_DATA).map(([st, d]) => [d.zip, `${d.city}, ${st}`])
);

type SearchMode = 'ai' | 'market';
type SortMode = 'price_high' | 'price_low' | 'transit' | 'pickup';
type TierChip = 'all' | 'firm' | 'indicative';

/** "Dec 14" for a YYYY-MM-DD date. */
const day = (d: string | null | undefined) => (d ? new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '—');

const EQUIPMENT_TYPES = ['Van', 'Reefer', 'Flatbed', 'Step Deck', 'Power Only'];
const STATES = Object.keys(STATE_DATA);

/** Placeholder rows while quotes come back, with a line saying what is happening. */
function SearchSkeleton({ label }: { label: string }) {
  return (
    <View style={{ gap: 10, marginTop: 18 }}>
      <ListSkeleton count={4} />
      <Text style={{ fontSize: 14, color: colors.textTertiary, textAlign: 'center' }}>{label}</Text>
    </View>
  );
}

export default function FindLoadsScreen() {
  const insets = useSafeAreaInsets();
  const { t, i18n } = useTranslation();
  const [mode, setMode] = useState<SearchMode>('ai');
  const [sortMode, setSortMode] = useState<SortMode>('price_high');

  // AI Search state
  const [nlQuery, setNlQuery] = useState('');
  const [originState, setOriginState] = useState('');
  const [destState, setDestState] = useState('');
  const [equipment, setEquipment] = useState('');
  const [minRPM, setMinRPM] = useState('');
  const [minRate, setMinRate] = useState('');
  const [maxDeadhead, setMaxDeadhead] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [aiParsed, setAiParsed] = useState<{ origin: string; destination: string } | null>(null);

  // Market rate state
  const [originZip, setOriginZip] = useState('');
  const [destZip, setDestZip] = useState('');
  const [pickupDate, setPickupDate] = useState(() => {
    const d = new Date(); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10);
  });

  // Shared results
  const [results, setResults] = useState<WarpQuote[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState('');
  const [showDetail, setShowDetail] = useState<WarpQuote | null>(null);
  const [lastRun, setLastRun] = useState<'ai' | 'market' | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Narrowing the quotes that came back
  const [q, setQ] = useState('');
  const [tier, setTier] = useState<TierChip>('all');
  const [vehicle, setVehicle] = useState('');
  const [dest, setDest] = useState('');

  // Favorites & Recent
  const [favorites, setFavorites] = useState<string[]>([]);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  // Compare mode
  const [compareMode, setCompareMode] = useState(false);
  const [compareItems, setCompareItems] = useState<WarpQuote[]>([]);
  const [showCompare, setShowCompare] = useState(false);

  // Great rate animation
  const confettiAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    SecureStore.getItemAsync('fav_lanes').then((v) => { if (v) setFavorites(JSON.parse(v)); });
    SecureStore.getItemAsync('recent_searches').then((v) => { if (v) setRecentSearches(JSON.parse(v)); });
  }, []);

  const saveFavorite = async (lane: string) => {
    const updated = favorites.includes(lane) ? favorites.filter((f) => f !== lane) : [...favorites, lane].slice(-10);
    setFavorites(updated);
    await SecureStore.setItemAsync('fav_lanes', JSON.stringify(updated));
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const saveRecentSearch = async (search: string) => {
    const updated = [search, ...recentSearches.filter((r) => r !== search)].slice(0, 5);
    setRecentSearches(updated);
    await SecureStore.setItemAsync('recent_searches', JSON.stringify(updated));
  };

  const triggerGreatRate = () => {
    confettiAnim.setValue(0);
    Animated.timing(confettiAnim, { toValue: 1, duration: 1500, useNativeDriver: true }).start();
  };

  const getCityName = (zip: string) => ZIP_TO_CITY[zip] || zip;

  // Everything but the tier chip, so the chip counts and the numbers above agree.
  const narrowed = useMemo(() => results.filter((r) =>
    (!vehicle || r.vehicle === vehicle) &&
    (!dest || getCityName(r.dest_zip) === dest) &&
    matches(q, getCityName(r.origin_zip), getCityName(r.dest_zip), r.origin_zip, r.dest_zip, r.vehicle),
  ), [results, vehicle, dest, q]);
  const tierCounts = {
    all: narrowed.length,
    firm: narrowed.filter((r) => r.quote_tier === 'firm').length,
    indicative: narrowed.filter((r) => r.quote_tier !== 'firm').length,
  };

  // Sort results
  const sortedResults = useMemo(() => narrowed
    .filter((r) => tier === 'all' || (tier === 'firm' ? r.quote_tier === 'firm' : r.quote_tier !== 'firm'))
    .sort((a, b) => {
      if (sortMode === 'price_high') return b.price_usd - a.price_usd;
      if (sortMode === 'price_low') return a.price_usd - b.price_usd;
      if (sortMode === 'pickup') return a.pickup_date.localeCompare(b.pickup_date) || b.price_usd - a.price_usd;
      return a.transit_days - b.transit_days;
    }), [narrowed, tier, sortMode]);

  // Grouped by where the load goes; groups follow the sort (best first by default).
  const groups = useMemo(() => {
    const m = new Map<string, WarpQuote[]>();
    for (const r of sortedResults) {
      const k = getCityName(r.dest_zip);
      m.set(k, [...(m.get(k) ?? []), r]);
    }
    return Array.from(m.entries());
  }, [sortedResults]);
  const bestId = sortMode === 'price_high' ? sortedResults[0]?.quote_id : undefined;

  // Stats (over what the filters show, so they match the chips)
  const avgRate = narrowed.length > 0 ? narrowed.reduce((sum, r) => sum + r.price_usd, 0) / narrowed.length : 0;
  const bestRate = narrowed.length > 0 ? Math.max(...narrowed.map((r) => r.price_usd)) : 0;
  const clearFilters = () => { setQ(''); setTier('all'); setVehicle(''); setDest(''); };

  // AI Search handler
  const handleAISearch = async () => {
    setError('');
    setSearching(true);
    setSearched(false);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);

    try {
      let oZip = originState ? STATE_DATA[originState]?.zip : undefined;
      let dZip = destState ? STATE_DATA[destState]?.zip : undefined;

      // Parse NL query
      if (!oZip && nlQuery.trim()) {
        const q = nlQuery.toUpperCase();
        for (const [st, data] of Object.entries(STATE_DATA)) {
          if (q.includes(`FROM ${st}`) || q.includes(`${st} TO`)) { oZip = data.zip; originState || undefined; break; }
        }
        if (!dZip) {
          for (const [st, data] of Object.entries(STATE_DATA)) {
            if (q.includes(`TO ${st}`) || q.endsWith(` ${st}`)) { dZip = data.zip; break; }
          }
        }
      }

      if (!oZip) { setError(t('v5more.find.needOrigin', 'Select an origin state or mention it (e.g. "from MD to OH").')); setSearching(false); return; }

      const searchLabel = `${originState || '?'} → ${destState || 'Any'}`;
      saveRecentSearch(searchLabel);

      const destZips = dZip ? [dZip] : Object.entries(STATE_DATA)
        .filter(([st]) => st !== originState)
        .slice(0, 10)
        .map(([, d]) => d.zip);

      const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);

      const quotes = await getMultiDestQuotes(oZip, destZips, tomorrow.toISOString().slice(0, 10));

      // Apply filters
      const minRateNum = minRate ? parseFloat(minRate) : 0;
      const filtered = quotes.filter((q) => {
        if (minRateNum > 0 && q.price_usd < minRateNum) return false;
        return true;
      });

      setResults(filtered);
      setLastRun('ai');
      clearFilters();
      setAiParsed({ origin: originState || oZip, destination: destState || 'Any direction' });
      setSearched(true);

      if (filtered.length > 0) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        if (filtered.some((q) => q.price_usd > 2000)) triggerGreatRate();
      }
    } catch {
      setLastRun('ai');
      setError(t('v5more.find.failed', 'Search failed. Please try again.'));
    } finally { setSearching(false); }
  };

  // Market rate search
  const handleWarpSearch = async () => {
    if (!originZip.trim()) { toast.error(t('v5more.find.needZip', 'Enter an origin zip code.')); return; }
    if (!/^\d{5}$/.test(originZip.trim())) { toast.error(t('v5more.find.zip5', 'Origin zip must be 5 digits.')); return; }
    if (destZip.trim() && !/^\d{5}$/.test(destZip.trim())) { toast.error(t('v5more.find.destZip5', 'Destination zip must be 5 digits.')); return; }
    setSearching(true); setSearched(false); setError('');
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    try {
      const quotes = await getMultiModeQuotes(originZip.trim(), destZip.trim() || undefined, pickupDate);
      setResults(quotes); setSearched(true); setLastRun('market'); setAiParsed(null);
      clearFilters();
      if (quotes.length > 0) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
      setLastRun('market');
      setError(t('v5more.find.ratesFailed', 'Could not fetch rates. Try again.'));
    } finally { setSearching(false); }
  };

  const toggleCompare = (q: WarpQuote) => {
    if (compareItems.find((c) => c.quote_id === q.quote_id)) {
      setCompareItems(compareItems.filter((c) => c.quote_id !== q.quote_id));
    } else if (compareItems.length < 3) {
      setCompareItems([...compareItems, q]);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } else {
      toast.info(t('v5more.find.max3', 'You can compare up to 3 quotes.'));
    }
  };

  const rerun = () => (lastRun === 'market' ? handleWarpSearch() : handleAISearch());
  const onRefresh = async () => {
    if (!lastRun) return;
    setRefreshing(true);
    try { await rerun(); } finally { setRefreshing(false); }
  };

  const fav = aiParsed ? `${aiParsed.origin}→${aiParsed.destination}` : '';
  const isPicked = (id: string) => !!compareItems.find((c) => c.quote_id === id);

  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: TAB_SCREEN_BOTTOM }}
          showsVerticalScrollIndicator={false}
          refreshControl={lastRun ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} /> : undefined}
        >
          <BackBar label={t('v5more.find.back', 'Business')} />
          <PageHeader eyebrow={t('v5more.find.eyebrow', 'Load board')} title={t('v5more.find.title', 'Find loads')} subtitle={t('v5more.find.subtitle', 'Ask in plain words, or check live market rates for a lane.')} />
          <Segmented
            style={{ marginBottom: 16 }}
            value={mode}
            onChange={setMode}
            options={[{ key: 'ai', label: t('v5more.find.ai', 'AI search'), icon: Sparkles }, { key: 'market', label: t('v5more.find.market', 'Market rates'), icon: DollarSign }]}
          />

          {mode === 'ai' ? (
            <>
              <View style={s.ask}>
                <Sparkles size={16} color={colors.accent} />
                <TextInput
                  style={s.askInput}
                  placeholder={t('v5more.find.askPlaceholder', 'Dry van from MD to OH this week')}
                  placeholderTextColor={colors.textTertiary}
                  value={nlQuery}
                  onChangeText={setNlQuery}
                  onSubmitEditing={handleAISearch}
                  returnKeyType="search"
                  accessibilityLabel={t('v5more.find.askLabel', 'Describe the load you want')}
                />
              </View>

              {recentSearches.length > 0 && !searched ? (
                <>
                  <SectionLabel>{t('v5more.find.recent', 'Recent')}</SectionLabel>
                  <Chips
                    value=""
                    onChange={(r) => {
                      const parts = r.split(' → ');
                      if (parts[0] && STATE_DATA[parts[0]]) setOriginState(parts[0]);
                      if (parts[1] && STATE_DATA[parts[1]]) setDestState(parts[1]);
                    }}
                    options={recentSearches.map((r) => ({ key: r, label: r }))}
                  />
                </>
              ) : null}

              <Pressable accessibilityRole="button" style={s.filterToggle} onPress={() => setShowFilters(!showFilters)}>
                <SlidersHorizontal size={14} color={colors.accent} />
                <Text style={s.filterToggleText}>{showFilters ? t('v5more.find.hideFilters', 'Hide filters') : t('v5more.find.filters', 'Search filters')}</Text>
              </Pressable>

              {showFilters ? (
                <Panel style={{ padding: 16, paddingTop: 6 }}>
                  <Text style={s.label}>{t('v5more.find.from', 'From')}</Text>
                  <Chips value={originState} onChange={(st) => setOriginState(originState === st ? '' : st)} options={STATES.map((st) => ({ key: st, label: st }))} />
                  <Text style={s.label}>{t('v5more.find.to', 'To')}</Text>
                  <Chips value={destState || 'any'} onChange={(st) => setDestState(st === 'any' || destState === st ? '' : st)} options={[{ key: 'any', label: t('v5more.find.anywhere', 'Anywhere') }, ...STATES.map((st) => ({ key: st, label: st }))]} />
                  <Text style={s.label}>{t('v5more.find.equipment', 'Equipment')}</Text>
                  <Chips value={equipment} onChange={(eq) => setEquipment(equipment === eq ? '' : eq)} options={EQUIPMENT_TYPES.map((eq) => ({ key: eq, label: eq }))} />
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <Field style={{ flex: 1 }} label={t('v5more.find.minRate', 'Minimum rate')} prefix="$" placeholder="1000" keyboardType="number-pad" value={minRate} onChangeText={setMinRate} />
                    <Field style={{ flex: 1 }} label={t('v5more.find.minRpm', 'Minimum per mile')} prefix="$" placeholder="2.50" keyboardType="decimal-pad" value={minRPM} onChangeText={setMinRPM} />
                  </View>
                  {favorites.length ? (
                    <>
                      <Text style={s.label}>{t('v5more.find.saved', 'Saved lanes')}</Text>
                      <Chips
                        value=""
                        onChange={(f) => {
                          const parts = f.split('→');
                          if (parts[0]?.trim()) setOriginState(parts[0].trim());
                          if (parts[1]?.trim()) setDestState(parts[1].trim());
                        }}
                        options={favorites.map((f) => ({ key: f, label: f.replace('→', ' → ') }))}
                      />
                    </>
                  ) : null}
                </Panel>
              ) : null}

              <Button size="lg" icon={Sparkles} label={t('v5more.find.searchAi', 'Search with AI')} loading={searching} onPress={handleAISearch} style={{ marginTop: 14 }} />
              {error && !lastRun ? <Text style={s.error}>{error}</Text> : null}
            </>
          ) : (
            <Panel style={{ padding: 16, paddingTop: 4 }}>
              <Field label={t('v5more.find.originZip', 'Origin ZIP')} placeholder="20866" value={originZip} onChangeText={setOriginZip} keyboardType="number-pad" maxLength={5} />
              <Field label={t('v5more.find.destZip', 'Destination ZIP (optional)')} placeholder={t('v5more.find.anyDirection', 'Any direction')} value={destZip} onChangeText={setDestZip} keyboardType="number-pad" maxLength={5} />
              <Field label={t('v5more.find.pickupDate', 'Pickup date')} placeholder="YYYY-MM-DD" value={pickupDate} onChangeText={setPickupDate} />
              <Button size="lg" icon={Search} label={t('v5more.find.getRates', 'Get live rates')} loading={searching} onPress={handleWarpSearch} style={{ marginTop: 16 }} />
            </Panel>
          )}

          {searching && !refreshing ? <SearchSkeleton label={t('v5more.find.searching', 'Searching across destinations…')} /> : null}

          {!searching && !searched && !(error && lastRun) ? (
            <Panel style={{ marginTop: 22 }}>
              <EmptyState
                icon={Search}
                title={t('v5more.find.noneYet', 'No search yet')}
                body={mode === 'ai'
                  ? t('v5more.find.noneYetAi', 'Pick an origin state, or describe the lane, and quotes show up here.')
                  : t('v5more.find.noneYetMarket', 'Enter an origin ZIP to see live market rates.')}
              />
            </Panel>
          ) : null}

          {!searching && error && lastRun && !results.length ? (
            <ErrorRetry message={error} onRetry={rerun} />
          ) : null}

          {searched && !searching ? (
            <>
              {error && lastRun && results.length ? <View style={{ marginTop: 14 }}><Notice>{t('v5more.find.staleResults', 'That search failed. Showing the last results.')}</Notice></View> : null}
              {aiParsed && mode === 'ai' ? (
                <View style={s.parsed}>
                  <Text style={s.parsedText}>{t('v5more.find.searched', { from: aiParsed.origin, to: aiParsed.destination, defaultValue: 'Searched {{from}} → {{to}}' })}</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel={t('v5more.find.saveLane', 'Save this lane')} hitSlop={8} onPress={() => saveFavorite(fav)}>
                    <Heart size={16} color={favorites.includes(fav) ? colors.accent : colors.textTertiary} fill={favorites.includes(fav) ? colors.accent : 'none'} />
                  </Pressable>
                </View>
              ) : null}

              {results.length > 0 ? (
                <View style={{ marginTop: 18 }}>
                  <StatRow items={[
                    { value: narrowed.length, label: t('v5more.find.quotes', 'quotes') },
                    { value: narrowed.length ? money(bestRate) : '—', label: t('v5more.find.best', 'best'), color: colors.success },
                    { value: narrowed.length ? money(avgRate) : '—', label: t('v5more.find.average', 'average') },
                  ]} />
                </View>
              ) : null}

              {results.length > 0 ? (
                <View style={s.sortRow}>
                  <View style={{ flex: 1 }}>
                    <Toolbar
                      search={{ value: q, onChange: setQ, placeholder: t('v5more.find.searchQuotes', 'Search city, ZIP or vehicle') }}
                      chips={{
                        value: tier,
                        onChange: (k) => setTier(k as TierChip),
                        items: [
                          { key: 'all', label: t('v5more.common.all', 'All'), count: tierCounts.all },
                          { key: 'firm', label: t('v5more.find.firm', 'Firm'), count: tierCounts.firm },
                          { key: 'indicative', label: t('v5more.find.indicative', 'Indicative'), count: tierCounts.indicative },
                        ],
                      }}
                      filters={[
                        { key: 'vehicle', label: t('v5more.find.vehicle', 'Vehicle'), value: vehicle, onChange: setVehicle, options: optionsFrom(results, (r) => r.vehicle, t('v5more.find.anyVehicle', 'Any vehicle')) },
                        { key: 'dest', label: t('v5more.find.destination', 'Destination'), value: dest, onChange: setDest, options: optionsFrom(results, (r) => getCityName(r.dest_zip), t('v5more.find.anyDest', 'Anywhere')) },
                      ]}
                      sort={{
                        value: sortMode,
                        onChange: (v) => setSortMode(v as SortMode),
                        options: [
                          { value: 'price_high', label: t('v5more.find.sortBest', 'Best rate') },
                          { value: 'price_low', label: t('v5more.find.sortLow', 'Lowest rate') },
                          { value: 'transit', label: t('v5more.find.sortFast', 'Fastest transit') },
                          { value: 'pickup', label: t('v5more.find.sortPickup', 'Soonest pickup') },
                        ],
                      }}
                      onClear={clearFilters}
                      shown={sortedResults.length}
                      total={results.length}
                    />
                  </View>
                </View>
              ) : null}

              {results.length > 1 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: compareMode }}
                  accessibilityLabel={t('v5more.find.compare', 'Compare quotes')}
                  style={[s.compareToggle, compareMode && s.compareToggleOn]}
                  hitSlop={{ top: 5, bottom: 5 }}
                  onPress={() => { setCompareMode(!compareMode); if (compareMode) setCompareItems([]); Haptics.selectionAsync(); }}
                >
                  <ArrowUpDown size={14} color={colors.accent} />
                  <Text style={s.compareText}>{compareMode ? t('v5more.find.compareOn', 'Pick up to 3 to compare') : t('v5more.find.compare', 'Compare quotes')}</Text>
                </Pressable>
              ) : null}

              {compareMode && compareItems.length >= 2 ? (
                <Button label={t('v5more.find.compareN', { n: compareItems.length, defaultValue: 'Compare {{n}} quotes' })} variant="ghost" icon={ArrowUpDown} onPress={() => setShowCompare(true)} style={{ marginBottom: 12 }} />
              ) : null}

              {results.length === 0 ? (
                <Panel style={{ marginTop: 18 }}>
                  <EmptyState icon={Package} title={t('v5more.find.noLoads', 'No loads found')} body={t('v5more.find.noLoadsBody', 'Try a wider lane, another day, or fewer filters.')} />
                </Panel>
              ) : sortedResults.length === 0 ? (
                <Panel>
                  <EmptyState
                    icon={Package}
                    title={t('v5more.common.noMatch', 'Nothing matches')}
                    body={t('v5more.common.noMatchBody', 'Try another search or clear the filters.')}
                    action={<Button label={t('list.clearFilters', 'Clear filters')} variant="secondary" onPress={clearFilters} style={{ marginTop: 10 }} />}
                  />
                </Panel>
              ) : groups.map(([city, list]) => (
                <View key={city}>
                  <GroupHeader label={city} count={list.length} />
                  <Panel>
                    {list.map((qt) => (
                      <ListRow
                        key={qt.quote_id}
                        leading={compareMode ? (
                          <View style={[s.pick, isPicked(qt.quote_id) && s.pickOn]}>
                            {isPicked(qt.quote_id) ? <CheckCircle size={14} color={colors.accentInk} /> : null}
                          </View>
                        ) : undefined}
                        title={`${getCityName(qt.origin_zip)} → ${getCityName(qt.dest_zip)}`}
                        trailing={<Text style={[s.price, qt.quote_id === bestId && !compareMode && { color: colors.success }]}>{money(qt.price_usd)}</Text>}
                        subtitle={t('v5more.find.rowSub', { vehicle: qt.vehicle, date: day(qt.pickup_date), n: qt.transit_days, defaultValue: '{{vehicle}} · {{date}} · {{n}}d transit' })}
                        trailingSub={qt.quote_id === bestId && !compareMode
                          ? <Text style={s.best}>{t('v5more.find.sortBest', 'Best rate')}</Text>
                          : <Text style={s.tier}>{qt.quote_tier === 'firm' ? t('v5more.find.firm', 'Firm') : t('v5more.find.indicative', 'Indicative')}</Text>}
                        chevron={!compareMode}
                        onPress={() => (compareMode ? toggleCompare(qt) : setShowDetail(qt))}
                      />
                    ))}
                  </Panel>
                </View>
              ))}

              <Pressable accessibilityRole="link" onPress={() => Linking.openURL('https://www.wearewarp.com')} style={{ alignSelf: 'center', marginTop: 16 }}>
                <Text style={s.powered}>{t('v5more.find.powered', 'Rates from Warp Freight')}</Text>
              </Pressable>
            </>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>

      <Animated.View
        pointerEvents="none"
        style={[s.toast, { opacity: confettiAnim, transform: [{ translateY: confettiAnim.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) }] }]}
      >
        <Text style={s.toastText}>{t('v5more.find.goodRates', 'Good rates on this lane')}</Text>
      </Animated.View>

      <Sheet
        visible={!!showDetail}
        eyebrow={showDetail?.quote_tier === 'firm' ? t('findDetail.firmQuote') : t('findDetail.indicativeQuote')}
        title={showDetail ? money(showDetail.price_usd) : ''}
        onClose={() => setShowDetail(null)}
        footer={showDetail ? (
          <View style={{ gap: 8 }}>
            {showDetail.dispatch_phone ? (
              <Button label={t('findDetail.call', { phone: showDetail.dispatch_phone })} variant="secondary" icon={Phone} onPress={() => Linking.openURL(`tel:${showDetail.dispatch_phone}`)} />
            ) : null}
            <Button size="lg" label={t('findDetail.book')} icon={ExternalLink} onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy); Linking.openURL(showDetail.booking_url); }} />
          </View>
        ) : undefined}
      >
        {showDetail ? (
          <>
            <Panel style={{ marginTop: 4 }}>
              <InfoRow label={t('findDetail.from')} value={`${getCityName(showDetail.origin_zip)} · ${showDetail.origin_zip}`} />
              <InfoRow label={t('findDetail.to')} value={`${getCityName(showDetail.dest_zip)} · ${showDetail.dest_zip}`} />
              <InfoRow label={t('findDetail.vehicle')} value={showDetail.vehicle} />
              <InfoRow label={t('findDetail.pickup')} value={showDetail.pickup_date} />
              <InfoRow label={t('findDetail.delivery')} value={showDetail.delivery_date} />
              <InfoRow label={t('findDetail.transit')} value={t('findDetail.days', { count: showDetail.transit_days })} />
            </Panel>
            <SectionLabel>{t('findDetail.pricing')}</SectionLabel>
            <Panel>
              <InfoRow label={t('findDetail.type')} value={showDetail.pricing === 'all_inclusive' ? t('findDetail.allInclusive') : showDetail.pricing} />
              <InfoRow label={t('findDetail.quote')} value={showDetail.quote_tier === 'firm' ? t('findDetail.firm') : t('findDetail.indicative')} valueColor={showDetail.quote_tier === 'firm' ? colors.success : colors.warning} />
              <InfoRow label={t('findDetail.expires')} value={new Date(showDetail.expires_at).toLocaleString(i18n.language === 'es' ? 'es-US' : 'en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} />
              <InfoRow label={t('findDetail.stackable')} value={showDetail.stackable ? t('common.yes') : t('common.no')} />
              <InfoRow label={t('findDetail.hazmat')} value={showDetail.hazmat ? t('common.yes') : t('common.no')} />
            </Panel>
            {showDetail.included.length ? (
              <>
                <SectionLabel>{t('findDetail.includedN', { count: showDetail.included.length })}</SectionLabel>
                <Panel>
                  {showDetail.included.map((inc) => <InfoRow key={inc} label={inc} value={t('findDetail.included')} valueColor={colors.success} />)}
                </Panel>
              </>
            ) : null}
            <SectionLabel>{t('findDetail.reference')}</SectionLabel>
            <Panel>
              <InfoRow label={t('findDetail.quote')} value={showDetail.quote_id} mono />
              <InfoRow label={t('findDetail.lane')} value={showDetail.lane_id} mono />
            </Panel>
          </>
        ) : null}
      </Sheet>

      <Sheet visible={showCompare} eyebrow={t('findDetail.compareEyebrow')} title={t('findDetail.compareTitle')} onClose={() => setShowCompare(false)}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingVertical: 4 }}>
          {compareItems.map((q) => (
            <View key={q.quote_id} style={s.compareCard}>
              <Text style={s.comparePrice}>{money(q.price_usd)}</Text>
              <Text style={s.compareTo}>{getCityName(q.dest_zip)}</Text>
              <Text style={s.compareMeta}>{q.vehicle}</Text>
              <Text style={s.compareMeta}>{t('findDetail.transitPickup', { count: q.transit_days, date: q.pickup_date })}</Text>
              <Text style={s.compareMeta}>{t('findDetail.includedCount', { count: q.included.length })}</Text>
              <Button label={t('findDetail.bookShort')} onPress={() => Linking.openURL(q.booking_url)} style={{ marginTop: 12 }} />
            </View>
          ))}
        </ScrollView>
      </Sheet>
    </Screen>
  );
}

const s = StyleSheet.create({
  ask: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.panel, borderRadius: 14, borderWidth: 0.5, borderColor: colors.accentLine, paddingHorizontal: 14 },
  askInput: { flex: 1, paddingVertical: 14, fontSize: 16.5, color: colors.textPrimary },
  filterToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingVertical: 12, paddingHorizontal: 4 },
  filterToggleText: { fontSize: 14.5, color: colors.accent, fontWeight: '500' },
  label: { fontSize: 13.5, color: colors.textMuted, marginTop: 12, marginBottom: 6 },
  error: { fontSize: 14, color: colors.error, marginTop: 10, textAlign: 'center' },
  parsed: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 18, paddingHorizontal: 4 },
  parsedText: { fontSize: 14.5, color: colors.textMuted },
  sortRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 18 },
  compareToggle: { flexDirection: 'row', alignSelf: 'flex-start', alignItems: 'center', gap: 6, minHeight: 34, paddingHorizontal: 12, borderRadius: 10, borderWidth: 0.5, borderColor: colors.border, backgroundColor: colors.panel, marginBottom: 4 },
  compareText: { fontSize: 14, color: colors.accent },
  tier: { fontSize: 13, color: colors.textTertiary },
  compareToggleOn: { borderColor: colors.accentLine, backgroundColor: colors.accentSoft },
  pick: { width: 22, height: 22, borderRadius: 11, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  pickOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  price: { fontSize: 16.5, fontWeight: '600', color: colors.textPrimary, fontVariant: ['lining-nums'] },
  best: { fontSize: 13, color: colors.success },
  powered: { fontSize: 13, color: colors.textTertiary },
  toast: { position: 'absolute', bottom: 24, alignSelf: 'center', backgroundColor: colors.card, borderRadius: 999, borderWidth: 0.5, borderColor: colors.accentLine, paddingHorizontal: 16, paddingVertical: 9 },
  toastText: { fontSize: 14.5, color: colors.accent, fontWeight: '500' },
  compareCard: { width: 200, backgroundColor: colors.panel, borderRadius: 16, borderWidth: 0.5, borderColor: colors.border, padding: 16, gap: 4 },
  comparePrice: { fontFamily: fonts.display, fontSize: 30, color: colors.textPrimary },
  compareTo: { fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  compareMeta: { fontSize: 13.5, color: colors.textMuted },
});
