import { toast } from '../../src/components/Toast';
import { colors, fonts, onColor } from '../../src/constants/theme';
import React, { useState, useEffect, useRef } from 'react';
import { View, StyleSheet, ScrollView, TextInput, Pressable, ActivityIndicator, Linking, Modal, Animated, Dimensions, KeyboardAvoidingView, Platform } from 'react-native';
import Text from '../../src/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import * as SecureStore from 'expo-secure-store';
import {
  Search, Sparkles, MapPin, TruckIcon, ChevronRight, DollarSign, X,
  Clock, Calendar, CheckCircle, Phone, ExternalLink, Package, Filter,
  Star, ChevronDown, ArrowUpDown, Heart, History, Zap,
} from 'lucide-react-native';
import { getMultiModeQuotes, getMultiDestQuotes, type WarpQuote } from '../../src/services/warp';

const { width: SCREEN_W } = Dimensions.get('window');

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
        <Animated.View key={i} style={{ backgroundColor: colors.border, borderRadius: 16, height: 140, opacity }} />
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

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
        {/* Header */}
        <View style={s.header}>
          <View style={s.headerIcon}><Sparkles size={20} color={colors.brandLight} /></View>
          <View style={{ flex: 1 }}>
            <Text style={s.title}>Find Loads</Text>
            <Text style={s.subtitle}>AI search + live market rates</Text>
          </View>
          {results.length >= 2 && (
            <Pressable style={[s.compareBadge, compareMode && { backgroundColor: colors.brand }]}
              onPress={() => { setCompareMode(!compareMode); if (compareMode) setCompareItems([]); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}>
              <ArrowUpDown size={14} color={compareMode ? colors.white : colors.brandLight} />
            </Pressable>
          )}
        </View>

        {/* Mode Toggle */}
        <View style={s.modeToggle}>
          <Pressable style={[s.modeBtn, mode === 'ai' && s.modeBtnActive]} onPress={() => { setMode('ai'); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}>
            <Sparkles size={14} color={mode === 'ai' ? colors.white : colors.textMuted} />
            <Text style={[s.modeBtnText, mode === 'ai' && s.modeBtnTextActive]}>AI Search</Text>
          </Pressable>
          <Pressable style={[s.modeBtn, mode === 'market' && s.modeBtnActive]} onPress={() => { setMode('market'); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}>
            <DollarSign size={14} color={mode === 'market' ? colors.white : colors.textMuted} />
            <Text style={[s.modeBtnText, mode === 'market' && s.modeBtnTextActive]}>Market Rates</Text>
          </Pressable>
        </View>

        {/* ═══ AI SEARCH ═══ */}
        {mode === 'ai' && (
          <>
            <View style={s.nlBar}>
              <Sparkles size={16} color={colors.brandLight} />
              <TextInput style={s.nlInput} placeholder='Try: "Dry van from MD to OH"' placeholderTextColor={colors.textTertiary} value={nlQuery} onChangeText={setNlQuery} />
            </View>

            {/* Recent searches */}
            {recentSearches.length > 0 && !searched && (
              <View style={s.recentSection}>
                <View style={s.recentHeader}><History size={12} color={colors.textTertiary} /><Text style={s.recentTitle}>Recent</Text></View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  {recentSearches.map((r) => (
                    <Pressable key={r} style={s.recentChip} onPress={() => {
                      const parts = r.split(' → ');
                      if (parts[0] && STATE_DATA[parts[0]]) setOriginState(parts[0]);
                      if (parts[1] && STATE_DATA[parts[1]]) setDestState(parts[1]);
                    }}>
                      <Text style={s.recentChipText}>{r}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
            )}

            {/* Filters */}
            <Pressable style={s.filterToggle} onPress={() => setShowFilters(!showFilters)}>
              <Filter size={14} color={colors.brandLight} />
              <Text style={s.filterToggleText}>{showFilters ? 'Hide Filters' : 'Advanced Filters'}</Text>
              <ChevronDown size={14} color={colors.brandLight} style={showFilters ? { transform: [{ rotate: '180deg' }] } : undefined} />
            </Pressable>

            {showFilters && (
              <View style={s.filtersCard}>
                <Text style={s.filterLabel}>Origin State</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.stateScroll}>
                  {STATES.map((st) => (
                    <Pressable key={st} style={[s.stateChip, originState === st && s.stateChipActive]} onPress={() => setOriginState(originState === st ? '' : st)}>
                      <Text style={[s.stateChipText, originState === st && s.stateChipTextActive]}>{st}</Text>
                    </Pressable>
                  ))}
                </ScrollView>

                <Text style={[s.filterLabel, { marginTop: 12 }]}>Destination State</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.stateScroll}>
                  <Pressable style={[s.stateChip, !destState && s.stateChipActive]} onPress={() => setDestState('')}>
                    <Text style={[s.stateChipText, !destState && s.stateChipTextActive]}>Any</Text>
                  </Pressable>
                  {STATES.map((st) => (
                    <Pressable key={st} style={[s.stateChip, destState === st && s.stateChipActive]} onPress={() => setDestState(destState === st ? '' : st)}>
                      <Text style={[s.stateChipText, destState === st && s.stateChipTextActive]}>{st}</Text>
                    </Pressable>
                  ))}
                </ScrollView>

                <Text style={[s.filterLabel, { marginTop: 12 }]}>Equipment</Text>
                <View style={s.chipRow}>
                  {EQUIPMENT_TYPES.map((eq) => (
                    <Pressable key={eq} style={[s.eqChip, equipment === eq && s.eqChipActive]} onPress={() => setEquipment(equipment === eq ? '' : eq)}>
                      <Text style={[s.eqChipText, equipment === eq && s.eqChipTextActive]}>{eq}</Text>
                    </Pressable>
                  ))}
                </View>

                <View style={s.filterInputRow}>
                  <View style={s.filterInputWrap}><Text style={s.filterLabel}>Min Rate $</Text>
                    <TextInput style={s.filterInput} placeholder="1000" placeholderTextColor={colors.textTertiary} keyboardType="number-pad" value={minRate} onChangeText={setMinRate} /></View>
                  <View style={s.filterInputWrap}><Text style={s.filterLabel}>Min $/mi</Text>
                    <TextInput style={s.filterInput} placeholder="2.50" placeholderTextColor={colors.textTertiary} keyboardType="decimal-pad" value={minRPM} onChangeText={setMinRPM} /></View>
                </View>

                {/* Favorite lanes */}
                {favorites.length > 0 && (
                  <View style={{ marginTop: 12 }}>
                    <View style={s.recentHeader}><Heart size={12} color={colors.error} /><Text style={s.recentTitle}>Favorites</Text></View>
                    <View style={s.chipRow}>
                      {favorites.map((f) => (
                        <Pressable key={f} style={s.favChip} onPress={() => {
                          const parts = f.split('→');
                          if (parts[0]?.trim()) setOriginState(parts[0].trim());
                          if (parts[1]?.trim()) setDestState(parts[1].trim());
                        }}>
                          <Heart size={10} color={colors.error} /><Text style={s.favChipText}>{f}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                )}
              </View>
            )}

            <Pressable style={({ pressed }) => [s.searchBtn, (pressed || searching) && { opacity: 0.85 }]} onPress={handleAISearch} disabled={searching}>
              {searching ? <ActivityIndicator color={colors.white} size="small" /> : <><Sparkles size={16} color={colors.white} /><Text style={s.searchBtnText}>Search with AI</Text></>}
            </Pressable>

            {error ? <Text style={s.errorText}>{error}</Text> : null}
          </>
        )}

        {/* ═══ MARKET RATES ═══ */}
        {mode === 'market' && (
          <>
            <View style={s.formCard}>
              <Text style={s.inputLabel}>Origin Zip</Text>
              <View style={s.inputRow}><MapPin size={14} color={colors.success} /><TextInput style={s.input} placeholder="20866" placeholderTextColor={colors.textTertiary} value={originZip} onChangeText={setOriginZip} keyboardType="number-pad" maxLength={5} /></View>
              <Text style={s.inputLabel}>Destination Zip (optional)</Text>
              <View style={s.inputRow}><MapPin size={14} color={colors.error} /><TextInput style={s.input} placeholder="Any direction" placeholderTextColor={colors.textTertiary} value={destZip} onChangeText={setDestZip} keyboardType="number-pad" maxLength={5} /></View>
              <Text style={s.inputLabel}>Pickup Date</Text>
              <View style={s.inputRow}><Calendar size={14} color={colors.warning} /><TextInput style={s.input} placeholder="YYYY-MM-DD" placeholderTextColor={colors.textTertiary} value={pickupDate} onChangeText={setPickupDate} /></View>
              <Pressable style={({ pressed }) => [s.searchBtn, { marginTop: 16 }, (pressed || searching) && { opacity: 0.85 }]} onPress={handleWarpSearch} disabled={searching}>
                {searching ? <ActivityIndicator color={colors.white} size="small" /> : <><Search size={16} color={colors.white} /><Text style={s.searchBtnText}>Get Live Rates</Text></>}
              </Pressable>
            </View>
          </>
        )}

        {/* Loading skeleton */}
        {searching && <SearchSkeleton />}

        {/* ═══ RESULTS ═══ */}
        {searched && !searching && (
          <>
            {/* AI Parsed confirmation */}
            {aiParsed && mode === 'ai' && (
              <View style={s.parsedRow}>
                <Zap size={12} color={colors.brandLight} />
                <Text style={s.parsedText}>Searched: {aiParsed.origin} → {aiParsed.destination}</Text>
                <Pressable onPress={() => saveFavorite(`${aiParsed.origin}→${aiParsed.destination}`)}>
                  <Heart size={14} color={favorites.includes(`${aiParsed.origin}→${aiParsed.destination}`) ? colors.error : colors.textTertiary} fill={favorites.includes(`${aiParsed.origin}→${aiParsed.destination}`) ? colors.error : 'none'} />
                </Pressable>
              </View>
            )}

            {/* Summary bar */}
            {results.length > 0 && (
              <View style={s.summaryBar}>
                <View style={s.summaryItem}><Text style={s.summaryValue}>{results.length}</Text><Text style={s.summaryLabel}>Loads</Text></View>
                <View style={s.summaryDivider} />
                <View style={s.summaryItem}><Text style={[s.summaryValue, { color: colors.success }]}>${bestRate.toLocaleString(undefined, { maximumFractionDigits: 0 })}</Text><Text style={s.summaryLabel}>Best</Text></View>
                <View style={s.summaryDivider} />
                <View style={s.summaryItem}><Text style={s.summaryValue}>${avgRate.toLocaleString(undefined, { maximumFractionDigits: 0 })}</Text><Text style={s.summaryLabel}>Average</Text></View>
              </View>
            )}

            {/* Sort + Compare bar */}
            {results.length > 1 && (
              <View style={s.sortBar}>
                <Text style={s.sortLabel}>Sort by:</Text>
                {([['price_high', 'Best Rate'], ['price_low', 'Lowest'], ['transit', 'Fastest']] as const).map(([key, label]) => (
                  <Pressable key={key} style={[s.sortChip, sortMode === key && s.sortChipActive]} onPress={() => setSortMode(key)}>
                    <Text style={[s.sortChipText, sortMode === key && s.sortChipTextActive]}>{label}</Text>
                  </Pressable>
                ))}
              </View>
            )}

            {/* Compare button */}
            {compareMode && compareItems.length >= 2 && (
              <Pressable style={s.compareBtn} onPress={() => setShowCompare(true)}>
                <ArrowUpDown size={14} color={colors.white} /><Text style={s.compareBtnText}>Compare {compareItems.length} Quotes</Text>
              </Pressable>
            )}

            {/* Result cards */}
            {sortedResults.length === 0 ? (
              <View style={s.noResults}><Package size={28} color={colors.border} /><Text style={s.noResultsTitle}>No loads found</Text></View>
            ) : sortedResults.map((q, i) => (
              <Pressable key={q.quote_id} style={({ pressed }) => [s.card, i === 0 && !compareMode && { borderColor: colors.success, borderWidth: 1 }, pressed && { opacity: 0.9 },
                compareMode && compareItems.find((c) => c.quote_id === q.quote_id) && { borderColor: colors.brand, borderWidth: 1.5 }]}
                onPress={() => compareMode ? toggleCompare(q) : setShowDetail(q)}>
                {i === 0 && !compareMode && <View style={s.bestBadge}><Text style={s.bestBadgeText}>BEST RATE</Text></View>}
                {compareMode && <View style={[s.checkCircle, compareItems.find((c) => c.quote_id === q.quote_id) && s.checkCircleActive]}>
                  {compareItems.find((c) => c.quote_id === q.quote_id) && <CheckCircle size={14} color={colors.white} />}
                </View>}

                {/* Route + Price */}
                <View style={s.cardTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.cardRoute}>{getCityName(q.origin_zip)} → {getCityName(q.dest_zip)}</Text>
                    <Text style={s.cardVehicle}>{q.vehicle}</Text>
                  </View>
                  <View style={s.cardPriceWrap}>
                    <Text style={s.cardPrice}>${q.price_usd.toLocaleString(undefined, { maximumFractionDigits: 0 })}</Text>
                    <View style={s.transitChip}><Clock size={10} color={colors.warning} /><Text style={s.transitText}>{q.transit_days}d</Text></View>
                  </View>
                </View>

                {/* Dates */}
                <View style={s.cardDates}>
                  <View style={s.dateChip}><Calendar size={10} color={colors.textMuted} /><Text style={s.dateText}>{q.pickup_date}</Text></View>
                  <ChevronRight size={12} color={colors.border} />
                  <View style={s.dateChip}><Calendar size={10} color={colors.textMuted} /><Text style={s.dateText}>{q.delivery_date}</Text></View>
                </View>

                {/* Included */}
                {q.included.length > 0 && (
                  <View style={s.includedRow}>
                    {q.included.slice(0, 3).map((inc) => (
                      <View key={inc} style={s.inclChip}><CheckCircle size={8} color={colors.success} /><Text style={s.inclText}>{inc}</Text></View>
                    ))}
                    {q.included.length > 3 && <Text style={s.moreIncl}>+{q.included.length - 3}</Text>}
                  </View>
                )}

                {/* Actions */}
                <View style={s.cardActions}>
                  {q.dispatch_phone ? <Pressable style={s.callBtn} onPress={(e) => { e.stopPropagation?.(); Linking.openURL(`tel:${q.dispatch_phone}`); }}><Phone size={13} color={colors.success} /><Text style={s.callText}>Call</Text></Pressable> : null}
                  <Pressable style={s.bookBtn} onPress={(e) => { e.stopPropagation?.(); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy); Linking.openURL(q.booking_url); }}>
                    <Text style={s.bookText}>Book Now</Text><ExternalLink size={13} color={colors.white} />
                  </Pressable>
                </View>
              </Pressable>
            ))}

            <View style={s.poweredBy}><Text style={s.poweredByText}>Powered by </Text><Pressable onPress={() => Linking.openURL('https://www.wearewarp.com')}><Text style={s.poweredByLink}>Warp Freight API</Text></Pressable></View>
          </>
        )}

      </ScrollView>
      </KeyboardAvoidingView>

      {/* Great rate toast — fixed at bottom, above tab bar */}
      <Animated.View style={[s.confetti, { opacity: confettiAnim, transform: [{ translateY: confettiAnim.interpolate({ inputRange: [0, 1], outputRange: [50, 0] }) }] }]} pointerEvents="none">
        <View style={s.confettiInner}>
          <Star size={16} color={colors.success} />
          <Text style={s.confettiText}>Great rates found!</Text>
        </View>
      </Animated.View>

      {/* ═══ DETAIL MODAL ═══ */}
      <Modal visible={!!showDetail} animationType="slide" transparent>
        <View style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Quote Details</Text>
              <Pressable onPress={() => setShowDetail(null)} hitSlop={12}><X size={22} color={colors.textPrimary} /></Pressable>
            </View>
            {showDetail && (
              <ScrollView style={s.modalScroll} showsVerticalScrollIndicator={false}>
                {/* Hero price */}
                <View style={s.detailHero}>
                  <Text style={s.detailPrice}>${showDetail.price_usd.toLocaleString(undefined, { maximumFractionDigits: 2 })}</Text>
                  <View style={s.detailTierBadge}>
                    <Text style={s.detailTierText}>{showDetail.quote_tier === 'firm' ? 'FIRM QUOTE' : 'INDICATIVE'}</Text>
                  </View>
                </View>

                {/* Route */}
                <View style={s.detailRouteCard}>
                  <View style={s.detailRouteRow}>
                    <View style={[s.detailRouteDot, { backgroundColor: 'rgba(16,185,129,0.12)' }]}><MapPin size={14} color={colors.success} /></View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.detailRouteLabel}>ORIGIN</Text>
                      <Text style={s.detailRouteCity}>{getCityName(showDetail.origin_zip)}</Text>
                      <Text style={s.detailRouteZip}>ZIP: {showDetail.origin_zip}</Text>
                    </View>
                  </View>
                  <View style={s.detailRouteLine} />
                  <View style={s.detailRouteRow}>
                    <View style={[s.detailRouteDot, { backgroundColor: 'rgba(239,68,68,0.12)' }]}><MapPin size={14} color={colors.error} /></View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.detailRouteLabel}>DESTINATION</Text>
                      <Text style={s.detailRouteCity}>{getCityName(showDetail.dest_zip)}</Text>
                      <Text style={s.detailRouteZip}>ZIP: {showDetail.dest_zip}</Text>
                    </View>
                  </View>
                </View>

                {/* Info grid */}
                <View style={s.detailInfoGrid}>
                  {[
                    { l: 'Vehicle', v: showDetail.vehicle, icon: TruckIcon, color: colors.brandLight },
                    { l: 'Transit', v: `${showDetail.transit_days} day${showDetail.transit_days > 1 ? 's' : ''}`, icon: Clock, color: colors.warning },
                    { l: 'Pickup', v: showDetail.pickup_date, icon: Calendar, color: colors.success },
                    { l: 'Delivery', v: showDetail.delivery_date, icon: Calendar, color: colors.info },
                  ].map((item) => (
                    <View key={item.l} style={s.detailInfoItem}>
                      <View style={[s.detailInfoIcon, { backgroundColor: `${item.color}15` }]}><item.icon size={14} color={item.color} /></View>
                      <Text style={s.detailInfoLabel}>{item.l}</Text>
                      <Text style={s.detailInfoValue}>{item.v}</Text>
                    </View>
                  ))}
                </View>

                {/* Pricing details */}
                <View style={s.detailSection}>
                  <Text style={s.detailSectionTitle}>Pricing</Text>
                  <View style={s.detailRow}><Text style={s.detailLabel}>Type</Text><Text style={s.detailValue}>{showDetail.pricing === 'all_inclusive' ? 'All-Inclusive' : showDetail.pricing}</Text></View>
                  <View style={s.detailRow}><Text style={s.detailLabel}>Currency</Text><Text style={s.detailValue}>USD</Text></View>
                  <View style={s.detailRow}><Text style={s.detailLabel}>Quote Tier</Text><Text style={[s.detailValue, { color: showDetail.quote_tier === 'firm' ? colors.success : colors.warning }]}>{showDetail.quote_tier === 'firm' ? 'Firm (guaranteed)' : 'Indicative'}</Text></View>
                  <View style={s.detailRow}><Text style={s.detailLabel}>Expires</Text><Text style={s.detailValue}>{new Date(showDetail.expires_at).toLocaleString()}</Text></View>
                </View>

                {/* Assumptions */}
                <View style={s.detailSection}>
                  <Text style={s.detailSectionTitle}>Load Assumptions</Text>
                  <View style={s.detailRow}><Text style={s.detailLabel}>Stackable</Text><Text style={s.detailValue}>{showDetail.stackable ? 'Yes' : 'No'}</Text></View>
                  <View style={s.detailRow}><Text style={s.detailLabel}>Hazmat</Text><Text style={s.detailValue}>{showDetail.hazmat ? 'Yes' : 'No'}</Text></View>
                </View>

                {/* Included services */}
                {showDetail.included.length > 0 && (
                  <View style={s.detailSection}>
                    <Text style={s.detailSectionTitle}>Included at No Charge ({showDetail.included.length})</Text>
                    {showDetail.included.map((inc) => (
                      <View key={inc} style={s.detailInclRow}>
                        <CheckCircle size={14} color={colors.success} />
                        <Text style={s.detailInclText}>{inc}</Text>
                      </View>
                    ))}
                  </View>
                )}

                {/* Quote ID */}
                <View style={s.detailSection}>
                  <Text style={s.detailSectionTitle}>Reference</Text>
                  <View style={s.detailRow}><Text style={s.detailLabel}>Quote ID</Text><Text style={[s.detailValue, { fontSize: 11 }]}>{showDetail.quote_id}</Text></View>
                  <View style={s.detailRow}><Text style={s.detailLabel}>Lane</Text><Text style={s.detailValue}>{showDetail.lane_id}</Text></View>
                </View>

                {/* Actions */}
                <View style={{ gap: 10, marginTop: 20 }}>
                  {showDetail.dispatch_phone && (
                    <Pressable style={[s.callBtn, { height: 50 }]} onPress={() => Linking.openURL(`tel:${showDetail.dispatch_phone}`)}>
                      <Phone size={16} color={colors.success} /><Text style={s.callText}>Call Dispatch: {showDetail.dispatch_phone}</Text>
                    </Pressable>
                  )}
                  <Pressable style={[s.bookBtn, { height: 54 }]} onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy); Linking.openURL(showDetail.booking_url); }}>
                    <Text style={[s.bookText, { fontSize: 16 }]}>Book This Load</Text><ExternalLink size={16} color={colors.white} />
                  </Pressable>
                </View>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* ═══ COMPARE MODAL ═══ */}
      <Modal visible={showCompare} animationType="slide" transparent>
        <View style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Compare Quotes</Text>
              <Pressable onPress={() => setShowCompare(false)} hitSlop={12}><X size={22} color={colors.textPrimary} /></Pressable>
            </View>
            <ScrollView style={s.modalScroll} horizontal showsHorizontalScrollIndicator={false}>
              {compareItems.map((q) => (
                <View key={q.quote_id} style={s.compareCard}>
                  <Text style={s.comparePrice}>${q.price_usd.toLocaleString(undefined, { maximumFractionDigits: 0 })}</Text>
                  <Text style={s.compareRoute}>{getCityName(q.dest_zip)}</Text>
                  <Text style={s.compareVehicle}>{q.vehicle}</Text>
                  <View style={s.compareDivider} />
                  <View style={s.compareRow}><Clock size={12} color={colors.warning} /><Text style={s.compareText}>{q.transit_days}d transit</Text></View>
                  <View style={s.compareRow}><Calendar size={12} color={colors.textMuted} /><Text style={s.compareText}>{q.pickup_date}</Text></View>
                  <View style={s.compareRow}><Calendar size={12} color={colors.textMuted} /><Text style={s.compareText}>{q.delivery_date}</Text></View>
                  <View style={s.compareDivider} />
                  <Text style={s.compareInclTitle}>{q.included.length} included</Text>
                  {q.included.slice(0, 4).map((inc) => (
                    <Text key={inc} style={s.compareIncl}>{inc}</Text>
                  ))}
                  <Pressable style={[s.bookBtn, { marginTop: 12 }]} onPress={() => Linking.openURL(q.booking_url)}>
                    <Text style={s.bookText}>Book</Text>
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  scroll: { paddingHorizontal: 20, paddingBottom: 120 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8, marginBottom: 16 },
  headerIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: 'rgba(124,58,237,0.12)', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 24, fontWeight: '800', color: colors.textPrimary, letterSpacing: -0.3 },
  subtitle: { fontSize: 13, color: colors.textMuted, marginTop: 2 },
  compareBadge: { width: 40, height: 40, borderRadius: 12, backgroundColor: 'rgba(124,58,237,0.12)', alignItems: 'center', justifyContent: 'center' },

  modeToggle: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: 12, padding: 3, marginBottom: 16, borderWidth: 0.5, borderColor: colors.border },
  modeBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 12, borderRadius: 10 },
  modeBtnActive: { backgroundColor: colors.brand },
  modeBtnText: { fontSize: 14, fontWeight: '700', color: colors.textMuted },
  modeBtnTextActive: { color: colors.white },

  nlBar: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderRadius: 14, paddingHorizontal: 14, gap: 10, borderWidth: 0.5, borderColor: colors.border, marginBottom: 10 },
  nlInput: { flex: 1, paddingVertical: 16, fontSize: 15, color: colors.textPrimary },

  recentSection: { marginBottom: 10 },
  recentHeader: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 6 },
  recentTitle: { fontSize: 11, fontWeight: '700', color: colors.textTertiary, letterSpacing: 0.3 },
  recentChip: { backgroundColor: colors.card, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, marginRight: 6, borderWidth: 0.5, borderColor: colors.border },
  recentChipText: { fontSize: 12, fontWeight: '600', color: colors.textSecondary },

  filterToggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 8, marginBottom: 8 },
  filterToggleText: { fontSize: 13, fontWeight: '700', color: colors.brandLight },

  filtersCard: { backgroundColor: colors.card, borderRadius: 16, padding: 14, borderWidth: 0.5, borderColor: colors.border, marginBottom: 12 },
  filterLabel: { fontSize: 11, fontWeight: '700', color: colors.textMuted, marginBottom: 6, letterSpacing: 0.3 },
  stateScroll: { flexGrow: 0, marginBottom: 4 },
  stateChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, backgroundColor: colors.bg, marginRight: 6, borderWidth: 0.5, borderColor: colors.border },
  stateChipActive: { backgroundColor: colors.brand, borderColor: colors.brand },
  stateChipText: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  stateChipTextActive: { color: colors.white },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
  eqChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, backgroundColor: colors.bg, borderWidth: 0.5, borderColor: colors.border },
  eqChipActive: { backgroundColor: colors.brand, borderColor: colors.brand },
  eqChipText: { fontSize: 13, fontWeight: '600', color: colors.textSecondary },
  eqChipTextActive: { color: colors.white },
  filterInputRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  filterInputWrap: { flex: 1 },
  filterInput: { backgroundColor: colors.bg, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 10, fontSize: 14, color: colors.textPrimary, fontWeight: '600', borderWidth: 0.5, borderColor: colors.border, textAlign: 'center' },
  favChip: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(239,68,68,0.08)', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  favChipText: { fontSize: 12, fontWeight: '600', color: colors.error },

  searchBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: colors.brand, borderRadius: 14, height: 52, marginBottom: 8 },
  searchBtnText: { fontSize: 16, fontWeight: '800', color: colors.white },
  errorText: { fontSize: 13, color: colors.error, marginBottom: 8, textAlign: 'center' },

  parsedRow: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(124,58,237,0.08)', padding: 10, borderRadius: 10, marginBottom: 12 },
  parsedText: { fontSize: 12, color: colors.brandLight, fontWeight: '600', flex: 1 },

  summaryBar: { flexDirection: 'row', backgroundColor: colors.card, borderRadius: 14, padding: 14, marginBottom: 12, borderWidth: 0.5, borderColor: colors.border },
  summaryItem: { flex: 1, alignItems: 'center' },
  summaryValue: { fontSize: 18, fontWeight: '800', color: colors.textPrimary, letterSpacing: -0.3 },
  summaryLabel: { fontSize: 11, color: colors.textMuted, fontWeight: '600', marginTop: 2 },
  summaryDivider: { width: 1, backgroundColor: colors.border },

  sortBar: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 12 },
  sortLabel: { fontSize: 12, color: colors.textTertiary, fontWeight: '600' },
  sortChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: colors.card, borderWidth: 0.5, borderColor: colors.border },
  sortChipActive: { backgroundColor: colors.brand, borderColor: colors.brand },
  sortChipText: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
  sortChipTextActive: { color: colors.white },

  compareBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: colors.brand, borderRadius: 12, height: 44, marginBottom: 12 },
  compareBtnText: { fontSize: 14, fontWeight: '700', color: colors.white },

  noResults: { alignItems: 'center', paddingVertical: 40, gap: 8 },
  noResultsTitle: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },

  // Result card
  card: { backgroundColor: colors.card, borderRadius: 16, padding: 14, borderWidth: 0.5, borderColor: colors.border, marginBottom: 10, position: 'relative' },
  bestBadge: { position: 'absolute', top: -10, right: 16, backgroundColor: colors.success, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 6, zIndex: 1 },
  bestBadgeText: { fontSize: 10, fontWeight: '800', color: onColor(colors.success), letterSpacing: 0.5 },
  checkCircle: { position: 'absolute', top: 12, right: 12, width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: colors.textTertiary, alignItems: 'center', justifyContent: 'center', zIndex: 1 },
  checkCircleActive: { backgroundColor: colors.brand, borderColor: colors.brand },

  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 },
  cardRoute: { fontSize: 15, fontWeight: '700', color: colors.textPrimary, letterSpacing: -0.2, maxWidth: '65%' },
  cardVehicle: { fontSize: 12, color: colors.textMuted, fontWeight: '600', marginTop: 2 },
  cardPriceWrap: { alignItems: 'flex-end', gap: 4 },
  cardPrice: { fontSize: 24, fontWeight: '800', color: colors.success, letterSpacing: -0.5 },
  transitChip: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(245,158,11,0.12)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  transitText: { fontSize: 11, fontWeight: '700', color: colors.warning },

  cardDates: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 },
  dateChip: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.bg, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  dateText: { fontSize: 11, color: colors.textMuted, fontWeight: '600' },

  includedRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginBottom: 10 },
  inclChip: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: 'rgba(16,185,129,0.08)', paddingHorizontal: 6, paddingVertical: 3, borderRadius: 5 },
  inclText: { fontSize: 10, color: colors.success, fontWeight: '500' },
  moreIncl: { fontSize: 10, color: colors.textTertiary, fontWeight: '600', paddingVertical: 3 },

  cardActions: { flexDirection: 'row', gap: 8 },
  callBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, height: 40, borderRadius: 10, backgroundColor: colors.surface, borderWidth: 0.5, borderColor: colors.border },
  callText: { fontSize: 13, fontWeight: '700', color: colors.success },
  bookBtn: { flex: 2, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, height: 40, borderRadius: 10, backgroundColor: colors.brand },
  bookText: { fontSize: 13, fontWeight: '700', color: colors.white },

  poweredBy: { flexDirection: 'row', justifyContent: 'center', paddingVertical: 12 },
  poweredByText: { fontSize: 12, color: colors.textTertiary },
  poweredByLink: { fontSize: 12, color: colors.brandLight, fontWeight: '600', textDecorationLine: 'underline' },

  confetti: { position: 'absolute', bottom: 100, left: 20, right: 20, alignItems: 'center', zIndex: 100 },
  confettiInner: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.card, paddingHorizontal: 20, paddingVertical: 14, borderRadius: 16, borderWidth: 1, borderColor: colors.success, shadowColor: colors.success, shadowOpacity: 0.3, shadowRadius: 16, elevation: 8 },
  confettiText: { fontSize: 16, fontWeight: '800', color: colors.success },

  // Form card
  formCard: { backgroundColor: colors.card, borderRadius: 16, padding: 16, borderWidth: 0.5, borderColor: colors.border, marginBottom: 12 },
  inputLabel: { fontSize: 11, fontWeight: '700', color: colors.textMuted, marginBottom: 6, marginTop: 10, letterSpacing: 0.3 },
  inputRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.bg, borderRadius: 12, paddingHorizontal: 12, gap: 8, borderWidth: 0.5, borderColor: colors.border },
  input: { flex: 1, paddingVertical: 14, fontSize: 16, color: colors.textPrimary, fontWeight: '600' },

  // Modals
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.85)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '85%', paddingBottom: 40 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 20, borderBottomWidth: 0.5, borderBottomColor: colors.border },
  modalTitle: { fontSize: 20, fontWeight: '800', color: colors.textPrimary },
  modalScroll: { padding: 20 },

  detailHero: { alignItems: 'center', marginBottom: 20 },
  detailPrice: { fontSize: 42, fontFamily: fonts.display, color: colors.success, letterSpacing: -0.2 },
  detailTierBadge: { backgroundColor: 'rgba(16,185,129,0.12)', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 8, marginTop: 6 },
  detailTierText: { fontSize: 11, fontWeight: '700', color: colors.success, letterSpacing: 0.5 },

  detailRouteCard: { backgroundColor: colors.bg, borderRadius: 14, padding: 14, marginBottom: 16 },
  detailRouteRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  detailRouteDot: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  detailRouteLabel: { fontSize: 10, fontWeight: '700', color: colors.textMuted, letterSpacing: 0.8 },
  detailRouteCity: { fontSize: 16, fontWeight: '700', color: colors.textPrimary, marginTop: 2 },
  detailRouteZip: { fontSize: 12, color: colors.textTertiary, marginTop: 1 },
  detailRouteLine: { width: 2, height: 16, backgroundColor: colors.border, marginLeft: 15, marginVertical: 4, borderRadius: 1 },

  detailInfoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  detailInfoItem: { width: '47%' as unknown as number, backgroundColor: colors.bg, borderRadius: 12, padding: 12, flexGrow: 1 },
  detailInfoIcon: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  detailInfoLabel: { fontSize: 11, color: colors.textMuted, fontWeight: '600', letterSpacing: 0.3 },
  detailInfoValue: { fontSize: 14, fontWeight: '700', color: colors.textPrimary, marginTop: 2 },

  detailSection: { marginBottom: 16 },
  detailSectionTitle: { fontSize: 14, fontWeight: '800', color: colors.textPrimary, marginBottom: 8, letterSpacing: -0.2 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 0.5, borderBottomColor: colors.border },
  detailLabel: { fontSize: 14, color: colors.textMuted },
  detailValue: { fontSize: 14, fontWeight: '600', color: colors.textBody },
  detailInclRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  detailInclText: { fontSize: 14, color: colors.textBody, textTransform: 'capitalize' },

  // Compare
  compareCard: { width: SCREEN_W * 0.65, backgroundColor: colors.card, borderRadius: 16, padding: 16, marginRight: 12, borderWidth: 0.5, borderColor: colors.border },
  comparePrice: { fontSize: 28, fontWeight: '800', color: colors.success, letterSpacing: -0.5 },
  compareRoute: { fontSize: 15, fontWeight: '700', color: colors.textPrimary, marginTop: 4 },
  compareVehicle: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
  compareDivider: { height: 1, backgroundColor: colors.border, marginVertical: 10 },
  compareRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 3 },
  compareText: { fontSize: 13, color: colors.textSecondary },
  compareInclTitle: { fontSize: 12, fontWeight: '700', color: colors.textMuted, marginBottom: 4 },
  compareIncl: { fontSize: 12, color: colors.textTertiary, paddingVertical: 1, textTransform: 'capitalize' },
});
