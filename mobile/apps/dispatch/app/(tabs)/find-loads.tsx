import { toast } from '../../src/components/Toast';
import { colors, fonts } from '../../src/constants/theme';
import {
  Screen, BackBar, PageHeader, Segmented, Chips, Panel, ListRow, InfoRow, StatRow, SectionLabel, Button, Field, Sheet, EmptyState, GUTTER,
} from '../../src/components/ui';
import { money } from '../../src/lib/format';
import React, { useState, useEffect, useRef } from 'react';
import { View, StyleSheet, ScrollView, TextInput, Pressable, Linking, Animated, KeyboardAvoidingView, Platform } from 'react-native';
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
type SortMode = 'price_high' | 'price_low' | 'transit';

const EQUIPMENT_TYPES = ['Van', 'Reefer', 'Flatbed', 'Step Deck', 'Power Only'];
const STATES = Object.keys(STATE_DATA);

// Shimmer skeleton
function SearchSkeleton() {
  const opacity = useRef(new Animated.Value(0.3)).current;
  useEffect(() => {
    const anim = Animated.loop(Animated.sequence([
      Animated.timing(opacity, { toValue: 0.8, duration: 700, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 0.3, duration: 700, useNativeDriver: true }),
    ]));
    anim.start();
    return () => anim.stop();
  }, []);
  return (
    <View style={{ gap: 10, marginTop: 12 }}>
      {[1, 2, 3].map((i) => (
        <Animated.View key={i} style={{ backgroundColor: colors.panel, borderWidth: 0.5, borderColor: colors.border, borderRadius: 16, height: 76, opacity }} />
      ))}
      <View style={{ alignItems: 'center', marginTop: 8 }}>
        <Animated.View style={{ opacity }}>
          <Text style={{ fontSize: 13, color: colors.textTertiary }}>Searching across multiple destinations...</Text>
        </Animated.View>
      </View>
    </View>
  );
}

export default function FindLoadsScreen() {
  const insets = useSafeAreaInsets();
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

  // Sort results
  const sortedResults = [...results].sort((a, b) => {
    if (sortMode === 'price_high') return b.price_usd - a.price_usd;
    if (sortMode === 'price_low') return a.price_usd - b.price_usd;
    return a.transit_days - b.transit_days;
  });

  // Stats
  const avgRate = results.length > 0 ? results.reduce((s, r) => s + r.price_usd, 0) / results.length : 0;
  const bestRate = results.length > 0 ? Math.max(...results.map((r) => r.price_usd)) : 0;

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

      if (!oZip) { setError('Select an origin state or mention it (e.g. "from MD to OH").'); setSearching(false); return; }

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
      setAiParsed({ origin: originState || oZip, destination: destState || 'Any direction' });
      setSearched(true);

      if (filtered.length > 0) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        if (filtered.some((q) => q.price_usd > 2000)) triggerGreatRate();
      }
    } catch {
      setError('Search failed. Please try again.');
    } finally { setSearching(false); }
  };

  // Market rate search
  const handleWarpSearch = async () => {
    if (!originZip.trim()) { toast.error('Enter an origin zip code.'); return; }
    if (!/^\d{5}$/.test(originZip.trim())) { toast.error('Origin zip must be 5 digits.'); return; }
    if (destZip.trim() && !/^\d{5}$/.test(destZip.trim())) { toast.error('Destination zip must be 5 digits.'); return; }
    setSearching(true); setSearched(false); setError('');
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    try {
      const quotes = await getMultiModeQuotes(originZip.trim(), destZip.trim() || undefined, pickupDate);
      setResults(quotes); setSearched(true);
      if (quotes.length > 0) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
      toast.error('Failed to fetch rates.');
    } finally { setSearching(false); }
  };

  const toggleCompare = (q: WarpQuote) => {
    if (compareItems.find((c) => c.quote_id === q.quote_id)) {
      setCompareItems(compareItems.filter((c) => c.quote_id !== q.quote_id));
    } else if (compareItems.length < 3) {
      setCompareItems([...compareItems, q]);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } else {
      toast.info('Max 3: ' + 'You can compare up to 3 quotes.');
    }
  };

  const getCityName = (zip: string) => ZIP_TO_CITY[zip] || zip;

  const fav = aiParsed ? `${aiParsed.origin}→${aiParsed.destination}` : '';
  const isPicked = (id: string) => !!compareItems.find((c) => c.quote_id === id);

  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: 120 }} showsVerticalScrollIndicator={false}>
          <BackBar label="Home" />
          <PageHeader eyebrow="Load board" title="Find loads" subtitle="Ask in plain words, or check live market rates for a lane." />
          <Segmented
            style={{ marginBottom: 16 }}
            value={mode}
            onChange={setMode}
            options={[{ key: 'ai', label: 'AI search', icon: Sparkles }, { key: 'market', label: 'Market rates', icon: DollarSign }]}
          />

          {mode === 'ai' ? (
            <>
              <View style={s.ask}>
                <Sparkles size={16} color={colors.accent} />
                <TextInput
                  style={s.askInput}
                  placeholder="Dry van from MD to OH this week"
                  placeholderTextColor={colors.textTertiary}
                  value={nlQuery}
                  onChangeText={setNlQuery}
                  onSubmitEditing={handleAISearch}
                  returnKeyType="search"
                  accessibilityLabel="Describe the load you want"
                />
              </View>

              {recentSearches.length > 0 && !searched ? (
                <>
                  <SectionLabel>Recent</SectionLabel>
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
                <Text style={s.filterToggleText}>{showFilters ? 'Hide filters' : 'Filters'}</Text>
              </Pressable>

              {showFilters ? (
                <Panel style={{ padding: 16, paddingTop: 6 }}>
                  <Text style={s.label}>From</Text>
                  <Chips value={originState} onChange={(st) => setOriginState(originState === st ? '' : st)} options={STATES.map((st) => ({ key: st, label: st }))} />
                  <Text style={s.label}>To</Text>
                  <Chips value={destState || 'any'} onChange={(st) => setDestState(st === 'any' || destState === st ? '' : st)} options={[{ key: 'any', label: 'Anywhere' }, ...STATES.map((st) => ({ key: st, label: st }))]} />
                  <Text style={s.label}>Equipment</Text>
                  <Chips value={equipment} onChange={(eq) => setEquipment(equipment === eq ? '' : eq)} options={EQUIPMENT_TYPES.map((eq) => ({ key: eq, label: eq }))} />
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <Field style={{ flex: 1 }} label="Minimum rate" prefix="$" placeholder="1000" keyboardType="number-pad" value={minRate} onChangeText={setMinRate} />
                    <Field style={{ flex: 1 }} label="Minimum per mile" prefix="$" placeholder="2.50" keyboardType="decimal-pad" value={minRPM} onChangeText={setMinRPM} />
                  </View>
                  {favorites.length ? (
                    <>
                      <Text style={s.label}>Saved lanes</Text>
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

              <Button size="lg" icon={Sparkles} label="Search with AI" loading={searching} onPress={handleAISearch} style={{ marginTop: 14 }} />
              {error ? <Text style={s.error}>{error}</Text> : null}
            </>
          ) : (
            <Panel style={{ padding: 16, paddingTop: 4 }}>
              <Field label="Origin ZIP" placeholder="20866" value={originZip} onChangeText={setOriginZip} keyboardType="number-pad" maxLength={5} />
              <Field label="Destination ZIP (optional)" placeholder="Any direction" value={destZip} onChangeText={setDestZip} keyboardType="number-pad" maxLength={5} />
              <Field label="Pickup date" placeholder="YYYY-MM-DD" value={pickupDate} onChangeText={setPickupDate} />
              <Button size="lg" icon={Search} label="Get live rates" loading={searching} onPress={handleWarpSearch} style={{ marginTop: 16 }} />
            </Panel>
          )}

          {searching ? <SearchSkeleton /> : null}

          {searched && !searching ? (
            <>
              {aiParsed && mode === 'ai' ? (
                <View style={s.parsed}>
                  <Text style={s.parsedText}>Searched {aiParsed.origin} → {aiParsed.destination}</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel="Save this lane" hitSlop={8} onPress={() => saveFavorite(fav)}>
                    <Heart size={16} color={favorites.includes(fav) ? colors.accent : colors.textTertiary} fill={favorites.includes(fav) ? colors.accent : 'none'} />
                  </Pressable>
                </View>
              ) : null}

              {results.length > 0 ? (
                <View style={{ marginTop: 18 }}>
                  <StatRow items={[
                    { value: results.length, label: 'quotes' },
                    { value: money(bestRate), label: 'best', color: colors.success },
                    { value: money(avgRate), label: 'average' },
                  ]} />
                </View>
              ) : null}

              {results.length > 1 ? (
                <View style={s.sortRow}>
                  <View style={{ flex: 1 }}>
                    <Chips
                      value={sortMode}
                      onChange={setSortMode}
                      options={[{ key: 'price_high', label: 'Best rate' }, { key: 'price_low', label: 'Lowest' }, { key: 'transit', label: 'Fastest' }]}
                    />
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: compareMode }}
                    accessibilityLabel="Compare quotes"
                    style={[s.compareToggle, compareMode && s.compareToggleOn]}
                    onPress={() => { setCompareMode(!compareMode); if (compareMode) setCompareItems([]); Haptics.selectionAsync(); }}
                  >
                    <ArrowUpDown size={14} color={colors.accent} />
                  </Pressable>
                </View>
              ) : null}

              {compareMode && compareItems.length >= 2 ? (
                <Button label={`Compare ${compareItems.length} quotes`} variant="ghost" icon={ArrowUpDown} onPress={() => setShowCompare(true)} style={{ marginBottom: 12 }} />
              ) : null}

              {sortedResults.length === 0 ? (
                <EmptyState icon={Package} title="No loads found" body="Try a wider lane, another day, or fewer filters." />
              ) : (
                <Panel>
                  {sortedResults.map((q, i) => (
                    <ListRow
                      key={q.quote_id}
                      leading={compareMode ? (
                        <View style={[s.pick, isPicked(q.quote_id) && s.pickOn]}>
                          {isPicked(q.quote_id) ? <CheckCircle size={14} color={colors.accentInk} /> : null}
                        </View>
                      ) : undefined}
                      title={`${getCityName(q.origin_zip)} → ${getCityName(q.dest_zip)}`}
                      trailing={<Text style={[s.price, i === 0 && !compareMode && { color: colors.success }]}>{money(q.price_usd)}</Text>}
                      subtitle={`${q.vehicle} · ${q.pickup_date} · ${q.transit_days}d transit`}
                      trailingSub={i === 0 && !compareMode ? <Text style={s.best}>Best rate</Text> : undefined}
                      onPress={() => (compareMode ? toggleCompare(q) : setShowDetail(q))}
                    />
                  ))}
                </Panel>
              )}

              <Pressable accessibilityRole="link" onPress={() => Linking.openURL('https://www.wearewarp.com')} style={{ alignSelf: 'center', marginTop: 16 }}>
                <Text style={s.powered}>Rates from Warp Freight</Text>
              </Pressable>
            </>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>

      <Animated.View
        pointerEvents="none"
        style={[s.toast, { opacity: confettiAnim, transform: [{ translateY: confettiAnim.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) }] }]}
      >
        <Text style={s.toastText}>Good rates on this lane</Text>
      </Animated.View>

      <Sheet
        visible={!!showDetail}
        eyebrow={showDetail?.quote_tier === 'firm' ? 'Firm quote' : 'Indicative quote'}
        title={showDetail ? money(showDetail.price_usd) : ''}
        onClose={() => setShowDetail(null)}
        footer={showDetail ? (
          <View style={{ gap: 8 }}>
            {showDetail.dispatch_phone ? (
              <Button label={`Call ${showDetail.dispatch_phone}`} variant="secondary" icon={Phone} onPress={() => Linking.openURL(`tel:${showDetail.dispatch_phone}`)} />
            ) : null}
            <Button size="lg" label="Book this load" icon={ExternalLink} onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy); Linking.openURL(showDetail.booking_url); }} />
          </View>
        ) : undefined}
      >
        {showDetail ? (
          <>
            <Panel style={{ marginTop: 4 }}>
              <InfoRow label="From" value={`${getCityName(showDetail.origin_zip)} · ${showDetail.origin_zip}`} />
              <InfoRow label="To" value={`${getCityName(showDetail.dest_zip)} · ${showDetail.dest_zip}`} />
              <InfoRow label="Vehicle" value={showDetail.vehicle} />
              <InfoRow label="Pickup" value={showDetail.pickup_date} />
              <InfoRow label="Delivery" value={showDetail.delivery_date} />
              <InfoRow label="Transit" value={`${showDetail.transit_days} ${showDetail.transit_days === 1 ? 'day' : 'days'}`} />
            </Panel>
            <SectionLabel>Pricing</SectionLabel>
            <Panel>
              <InfoRow label="Type" value={showDetail.pricing === 'all_inclusive' ? 'All-inclusive' : showDetail.pricing} />
              <InfoRow label="Quote" value={showDetail.quote_tier === 'firm' ? 'Firm (guaranteed)' : 'Indicative'} valueColor={showDetail.quote_tier === 'firm' ? colors.success : colors.warning} />
              <InfoRow label="Expires" value={new Date(showDetail.expires_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} />
              <InfoRow label="Stackable" value={showDetail.stackable ? 'Yes' : 'No'} />
              <InfoRow label="Hazmat" value={showDetail.hazmat ? 'Yes' : 'No'} />
            </Panel>
            {showDetail.included.length ? (
              <>
                <SectionLabel>{`Included · ${showDetail.included.length}`}</SectionLabel>
                <Panel>
                  {showDetail.included.map((inc) => <InfoRow key={inc} label={inc} value="Included" valueColor={colors.success} />)}
                </Panel>
              </>
            ) : null}
            <SectionLabel>Reference</SectionLabel>
            <Panel>
              <InfoRow label="Quote" value={showDetail.quote_id} mono />
              <InfoRow label="Lane" value={showDetail.lane_id} mono />
            </Panel>
          </>
        ) : null}
      </Sheet>

      <Sheet visible={showCompare} eyebrow="Side by side" title="Compare quotes" onClose={() => setShowCompare(false)}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingVertical: 4 }}>
          {compareItems.map((q) => (
            <View key={q.quote_id} style={s.compareCard}>
              <Text style={s.comparePrice}>{money(q.price_usd)}</Text>
              <Text style={s.compareTo}>{getCityName(q.dest_zip)}</Text>
              <Text style={s.compareMeta}>{q.vehicle}</Text>
              <Text style={s.compareMeta}>{q.transit_days}d transit · {q.pickup_date}</Text>
              <Text style={s.compareMeta}>{q.included.length} included</Text>
              <Button label="Book" onPress={() => Linking.openURL(q.booking_url)} style={{ marginTop: 12 }} />
            </View>
          ))}
        </ScrollView>
      </Sheet>
    </Screen>
  );
}

const s = StyleSheet.create({
  ask: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.panel, borderRadius: 14, borderWidth: 0.5, borderColor: colors.accentLine, paddingHorizontal: 14 },
  askInput: { flex: 1, paddingVertical: 14, fontSize: 15.5, color: colors.textPrimary },
  filterToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingVertical: 12, paddingHorizontal: 4 },
  filterToggleText: { fontSize: 13.5, color: colors.accent, fontWeight: '500' },
  label: { fontSize: 12.5, color: colors.textMuted, marginTop: 12, marginBottom: 6 },
  error: { fontSize: 13, color: colors.error, marginTop: 10, textAlign: 'center' },
  parsed: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 18, paddingHorizontal: 4 },
  parsedText: { fontSize: 13.5, color: colors.textMuted },
  sortRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 18, marginBottom: 12 },
  compareToggle: { width: 36, height: 36, borderRadius: 18, borderWidth: 0.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  compareToggleOn: { borderColor: colors.accentLine, backgroundColor: colors.accentSoft },
  pick: { width: 22, height: 22, borderRadius: 11, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  pickOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  price: { fontSize: 15.5, fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  best: { fontSize: 12, color: colors.success },
  powered: { fontSize: 12, color: colors.textTertiary },
  toast: { position: 'absolute', bottom: 110, alignSelf: 'center', backgroundColor: colors.card, borderRadius: 999, borderWidth: 0.5, borderColor: colors.accentLine, paddingHorizontal: 16, paddingVertical: 9 },
  toastText: { fontSize: 13.5, color: colors.accent, fontWeight: '500' },
  compareCard: { width: 200, backgroundColor: colors.panel, borderRadius: 16, borderWidth: 0.5, borderColor: colors.border, padding: 16, gap: 4 },
  comparePrice: { fontFamily: fonts.display, fontSize: 30, color: colors.textPrimary },
  compareTo: { fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  compareMeta: { fontSize: 12.5, color: colors.textMuted },
});
