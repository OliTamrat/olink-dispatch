/**
 * Find Loads Tab — AI Hub with NL search, ranked results, bid flow.
 */

import { useState } from 'react'
import { View, Text, ScrollView, Pressable, TextInput, useColorScheme, ActivityIndicator, Alert } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import {
  Search, MapPin, ArrowRight, DollarSign, Star, TrendingUp,
  TrendingDown, Send, Loader2, Zap, Filter, Mail,
} from 'lucide-react-native'
import { Card, Badge, ScoreRing, StatusPill, Button, palette, spacing, typography, radius, light, dark } from '@olink/ui'
import { api } from '@olink/shared'

const QUICK = [
  'Flatbeds from Dallas',
  'Reefer from Chicago, high RPM',
  'Dry van from Atlanta to FL',
  'All loads from MD, $3+ per mile',
]

const VERDICT_COLORS: Record<string, string> = {
  premium: palette.success,
  recommended: palette.info,
  below_market: palette.warning,
  skip: '#52525b',
}

interface LoadResult {
  cache_id: string
  source: string
  origin: string
  destination: string
  rate: number | null
  rate_per_mile: number | null
  miles: number | null
  equipment_type: string | null
  broker_name: string | null
  broker_email: string | null
  ai_score: number
  ai_verdict: string
  market_rate_avg: number | null
  pickup_date: string | null
}

interface SearchResponse {
  total: number
  sources: string[]
  results: LoadResult[]
  parsed_params: any
}

export default function FindLoadsScreen() {
  const insets = useSafeAreaInsets()
  const scheme = useColorScheme()
  const t = scheme === 'dark' ? dark : light

  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [response, setResponse] = useState<SearchResponse | null>(null)
  const [selected, setSelected] = useState<LoadResult | null>(null)
  const [bidRate, setBidRate] = useState('')
  const [bidding, setBidding] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSearch(q?: string) {
    const searchQuery = q || query
    if (!searchQuery.trim()) return
    setSearching(true)
    setError(null)
    setSelected(null)
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    try {
      const res = await api.searchLoads(searchQuery)
      setResponse(res)
    } catch (e: any) {
      setError(e?.message || 'Search failed')
    } finally {
      setSearching(false)
    }
  }

  async function handleBid() {
    if (!selected) return
    setBidding(true)
    try {
      const res = await api.searchBid(selected.cache_id, bidRate ? parseFloat(bidRate) : undefined, false)
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      Alert.alert('Draft Ready', `Email drafted for ${selected.broker_name || 'broker'}. Review and send from the web dashboard.`)
      setSelected(null)
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Failed to create bid')
    } finally {
      setBidding(false)
    }
  }

  const results = response?.results || []

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top }}>
      {/* Header + Search */}
      <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.md, gap: spacing.md }}>
        <Text style={{ ...typography.largeTitle, color: t.textPrimary }}>Find Loads</Text>

        {/* Search bar */}
        <View style={{
          flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
          backgroundColor: t.surface, borderRadius: radius.lg,
          paddingHorizontal: spacing.lg, height: 48,
          borderWidth: 1, borderColor: t.border,
        }}>
          <Search size={16} color={t.textTertiary} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => handleSearch()}
            placeholder="Reefer from Chicago, $3+ per mile..."
            placeholderTextColor={t.textTertiary}
            returnKeyType="search"
            style={{ flex: 1, fontSize: 15, color: t.textPrimary }}
          />
          {searching && <ActivityIndicator size="small" color={palette.brand} />}
        </View>

        {/* Quick searches */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -spacing.lg, paddingHorizontal: spacing.lg }}>
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            {QUICK.map(q => (
              <Pressable
                key={q}
                onPress={() => { setQuery(q); handleSearch(q) }}
                style={{
                  paddingHorizontal: 14, paddingVertical: 8,
                  backgroundColor: t.surface, borderRadius: radius.pill,
                  borderWidth: 0.5, borderColor: t.border,
                }}
              >
                <Text style={{ ...typography.caption1, color: t.textSecondary }}>{q}</Text>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      </View>

      {/* Results info bar */}
      {response && !searching && (
        <View style={{
          flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
          paddingHorizontal: spacing.lg, paddingVertical: spacing.sm,
          borderBottomWidth: 0.5, borderBottomColor: t.border,
        }}>
          <Text style={{ ...typography.footnote, color: t.textSecondary }}>
            {response.total} loads from {response.sources.join(', ')}
          </Text>
        </View>
      )}

      {/* Content */}
      <ScrollView contentContainerStyle={{ paddingBottom: 100 }}>
        {/* Error */}
        {error && (
          <View style={{ margin: spacing.lg, padding: spacing.lg, backgroundColor: `${palette.error}10`, borderRadius: radius.md }}>
            <Text style={{ ...typography.subhead, color: palette.error }}>{error}</Text>
          </View>
        )}

        {/* Empty state */}
        {!response && !searching && (
          <View style={{ alignItems: 'center', justifyContent: 'center', paddingTop: 100, gap: spacing.md }}>
            <Zap size={48} color={t.textTertiary} style={{ opacity: 0.3 }} />
            <Text style={{ ...typography.headline, color: t.textSecondary }}>AI Load Finder</Text>
            <Text style={{ ...typography.footnote, color: t.textTertiary, textAlign: 'center', paddingHorizontal: spacing.xxxl }}>
              Search load boards using natural language. AI ranks by profitability and drafts broker emails.
            </Text>
          </View>
        )}

        {/* Searching */}
        {searching && (
          <View style={{ alignItems: 'center', paddingTop: 80, gap: spacing.md }}>
            <ActivityIndicator size="large" color={palette.brand} />
            <Text style={{ ...typography.subhead, color: t.textSecondary }}>Searching load boards...</Text>
          </View>
        )}

        {/* Results list */}
        {!searching && results.map((ld, i) => {
          const verdictColor = VERDICT_COLORS[ld.ai_verdict] || palette.info
          const isSelected = selected?.cache_id === ld.cache_id

          return (
            <Pressable
              key={ld.cache_id}
              onPress={() => { setSelected(isSelected ? null : ld); setBidRate(''); Haptics.selectionAsync() }}
              style={{
                paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
                borderBottomWidth: 0.5, borderBottomColor: t.border,
                backgroundColor: isSelected ? `${palette.brand}08` : 'transparent',
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                {/* Score */}
                <ScoreRing score={ld.ai_score} size={44} color={verdictColor} />

                {/* Route + details */}
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Text style={{ ...typography.subhead, fontWeight: '600', color: t.textPrimary }} numberOfLines={1}>
                      {ld.origin}
                    </Text>
                    <ArrowRight size={10} color={t.textTertiary} />
                    <Text style={{ ...typography.subhead, fontWeight: '600', color: t.textPrimary }} numberOfLines={1}>
                      {ld.destination}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 3 }}>
                    {ld.rate && <Text style={{ ...typography.caption1, fontWeight: '700', color: palette.success }}>${ld.rate.toLocaleString()}</Text>}
                    {ld.rate_per_mile && <Text style={{ ...typography.caption2, color: t.textTertiary }}>${ld.rate_per_mile.toFixed(2)}/mi</Text>}
                    {ld.miles && <Text style={{ ...typography.caption2, color: t.textTertiary }}>{ld.miles} mi</Text>}
                    {ld.equipment_type && <Text style={{ ...typography.caption2, color: t.textTertiary }}>{ld.equipment_type.replace(/_/g, ' ')}</Text>}
                  </View>
                </View>

                {/* Broker */}
                {ld.broker_email && <Mail size={12} color={t.textTertiary} />}
              </View>

              {/* Expanded detail + bid */}
              {isSelected && (
                <View style={{ marginTop: spacing.md, gap: spacing.md }}>
                  {/* Market context */}
                  {ld.market_rate_avg && ld.rate && (
                    <View style={{
                      flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
                      backgroundColor: t.surface, borderRadius: radius.sm, padding: spacing.md,
                    }}>
                      {ld.rate >= ld.market_rate_avg
                        ? <TrendingUp size={14} color={palette.success} />
                        : <TrendingDown size={14} color={palette.warning} />
                      }
                      <Text style={{ ...typography.caption1, color: t.textSecondary }}>
                        Market avg: ${ld.market_rate_avg.toLocaleString()} ·{' '}
                        {ld.rate >= ld.market_rate_avg ? 'Above market' : 'Below market'}
                      </Text>
                    </View>
                  )}

                  {/* Broker info */}
                  {ld.broker_name && (
                    <Text style={{ ...typography.caption1, color: t.textTertiary }}>
                      Broker: {ld.broker_name} {ld.broker_email ? `· ${ld.broker_email}` : ''}
                    </Text>
                  )}

                  {/* Bid input */}
                  <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                    <View style={{
                      flex: 1, flexDirection: 'row', alignItems: 'center',
                      backgroundColor: t.surface, borderRadius: radius.sm,
                      paddingHorizontal: spacing.md, height: 44,
                      borderWidth: 1, borderColor: t.border,
                    }}>
                      <DollarSign size={14} color={t.textTertiary} />
                      <TextInput
                        value={bidRate}
                        onChangeText={setBidRate}
                        placeholder={ld.rate ? String(ld.rate) : 'Rate'}
                        placeholderTextColor={t.textTertiary}
                        keyboardType="numeric"
                        style={{ flex: 1, fontSize: 15, color: t.textPrimary, marginLeft: 4 }}
                      />
                    </View>
                    <Button
                      label={bidding ? 'Drafting...' : 'Email Broker'}
                      onPress={handleBid}
                      loading={bidding}
                      size="md"
                      icon={<Send size={14} color="#fff" />}
                    />
                  </View>
                </View>
              )}
            </Pressable>
          )
        })}
      </ScrollView>
    </View>
  )
}
