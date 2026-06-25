/**
 * Activity Tab — Inbox / Approvals / Loads via segment control + Settings.
 */

import { useEffect, useState, useCallback } from 'react'
import {
  View, Text, ScrollView, Pressable, RefreshControl, useColorScheme, Alert,
  TextInput, Modal, KeyboardAvoidingView, Platform, Linking,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import {
  Mail, CheckSquare, Package, Settings, ChevronRight, Bot,
  Check, X, Edit3, Truck, Clock, MapPin, ArrowRight,
  LogOut, Bell, User, Globe, Send, Sparkles, TrendingDown, TrendingUp, DollarSign, RefreshCw,
  Phone, Users, AlertTriangle,
} from 'lucide-react-native'
import { Card, Badge, CountBadge, StatusPill, Button, SwipeableRow, palette, spacing, typography, radius, light, dark } from '@olink/ui'
import { api, useAuthStore, useLivePoll, type Approval, type ApprovalLaneHistory } from '@olink/shared'

type Segment = 'inbox' | 'approvals' | 'loads'

interface EmailThread {
  id: string
  subject: string | null
  broker_email: string | null
  status: string
  last_message_at: string | null
}

interface Load {
  id: string
  load_number: string | null
  status: string
  pickup_location: string | null
  delivery_location: string | null
  rate: number | null
}

function money(n: number) {
  return `$${Math.round(n).toLocaleString()}`
}

/** Compact rate verdict: offered vs lane average, with a counter recommendation. */
function RateVerdict({ offered, lane, colors }: {
  offered?: number; lane?: ApprovalLaneHistory; colors: typeof light
}) {
  const avg = lane?.avg_rate
  if (!offered && !avg) return null

  if (!avg || !lane || lane.load_count === 0) {
    return (
      <View style={{
        backgroundColor: colors.surface, borderRadius: radius.sm, padding: spacing.md,
        flexDirection: 'row', alignItems: 'center', gap: 6,
      }}>
        <DollarSign size={13} color={colors.textTertiary} />
        <Text style={{ ...typography.caption1, color: colors.textTertiary, flex: 1 }}>
          {offered ? `Offered ${money(offered)} · ` : ''}No prior loads on this lane — no benchmark
        </Text>
      </View>
    )
  }

  const pct = offered ? Math.round(((offered - avg) / avg) * 100) : 0
  const below = offered ? offered < avg : false
  const counterRec = below && pct < -10
  const tone = counterRec ? palette.error : below ? palette.warning : palette.success
  const Icon = below ? TrendingDown : TrendingUp

  return (
    <View style={{
      backgroundColor: colors.surface, borderRadius: radius.sm, padding: spacing.md, gap: 6,
    }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Text style={{ ...typography.caption2, color: colors.textTertiary, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase' }}>
          Rate Analysis
        </Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        {offered != null && (
          <View>
            <Text style={{ ...typography.caption2, color: colors.textTertiary }}>Offered</Text>
            <Text style={{ ...typography.headline, color: colors.textPrimary }}>{money(offered)}</Text>
          </View>
        )}
        <View>
          <Text style={{ ...typography.caption2, color: colors.textTertiary }}>Lane avg ({lane.load_count})</Text>
          <Text style={{ ...typography.headline, color: colors.textSecondary }}>{money(avg)}</Text>
        </View>
        {offered != null && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, marginLeft: 'auto' }}>
            <Icon size={14} color={tone} />
            <Text style={{ ...typography.subhead, fontWeight: '700', color: tone }}>
              {pct > 0 ? '+' : ''}{pct}%
            </Text>
          </View>
        )}
      </View>
      <Text style={{ ...typography.caption1, color: counterRec ? palette.error : colors.textTertiary }}>
        {counterRec ? 'Well below lane average — counter recommended' : below ? 'Slightly below lane average' : 'At or above lane average'}
        {lane.min_rate && lane.max_rate ? ` · range ${money(lane.min_rate)}–${money(lane.max_rate)}` : ''}
      </Text>
    </View>
  )
}

/** Driver coverage for this load — drivers free of scheduling conflicts in the
 *  pickup/delivery window. Turns "is the rate good?" into "...and can I cover it?" */
function Coverage({ item, colors }: { item: Approval; colors: typeof light }) {
  const drivers = item.context?.available_drivers
  if (!drivers) return null  // not a load offer / availability not computed

  if (drivers.length === 0) {
    return (
      <View style={{
        flexDirection: 'row', alignItems: 'center', gap: 6,
        backgroundColor: `${palette.warning}12`, borderRadius: radius.sm, padding: spacing.md,
      }}>
        <AlertTriangle size={13} color={palette.warning} />
        <Text style={{ ...typography.caption1, color: palette.warning, flex: 1 }}>
          No drivers free for this window — coverage risk before you commit
        </Text>
      </View>
    )
  }

  return (
    <View style={{ backgroundColor: colors.surface, borderRadius: radius.sm, padding: spacing.md, gap: spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
        <Users size={12} color={palette.success} />
        <Text style={{ ...typography.caption2, color: colors.textTertiary, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase' }}>
          Coverage · {drivers.length} free for this window
        </Text>
      </View>
      {drivers.slice(0, 4).map((d) => {
        const initials = d.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()
        return (
          <View key={d.id} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <View style={{
              width: 28, height: 28, borderRadius: 14,
              backgroundColor: `${palette.success}15`,
              alignItems: 'center', justifyContent: 'center',
            }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: palette.success }}>{initials}</Text>
            </View>
            <Text style={{ ...typography.subhead, color: colors.textPrimary, flex: 1 }} numberOfLines={1}>{d.name}</Text>
            {!!d.phone && (
              <Pressable
                onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); Linking.openURL(`tel:${d.phone}`) }}
                hitSlop={8}
                style={{
                  width: 30, height: 30, borderRadius: 15,
                  backgroundColor: `${palette.success}12`,
                  alignItems: 'center', justifyContent: 'center',
                }}
              >
                <Phone size={13} color={palette.success} />
              </Pressable>
            )}
          </View>
        )
      })}
    </View>
  )
}

/** Lane + key load facts in a compact strip. */
function LoadDetails({ item, colors }: { item: Approval; colors: typeof light }) {
  const d = item.context?.load_data
  if (!d) return null
  const lane = [d.origin_city, d.destination_city].filter(Boolean)
  const facts = [
    d.miles ? `${d.miles.toLocaleString()} mi` : null,
    d.rate_per_mile ? `$${d.rate_per_mile.toFixed(2)}/mi` : null,
    d.commodity || null,
    d.trailer_type ? d.trailer_type.replace(/_/g, ' ') : null,
    d.weight_lbs ? `${d.weight_lbs.toLocaleString()} lbs` : null,
  ].filter(Boolean) as string[]

  if (lane.length === 0 && facts.length === 0) return null

  return (
    <View style={{ gap: 4 }}>
      {lane.length > 0 && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <MapPin size={12} color={palette.brand} />
          <Text style={{ ...typography.subhead, fontWeight: '600', color: colors.textPrimary }} numberOfLines={1}>
            {lane[0]}{lane[1] ? ` → ${lane[1]}` : ''}
          </Text>
        </View>
      )}
      {facts.length > 0 && (
        <Text style={{ ...typography.caption1, color: colors.textTertiary }} numberOfLines={1}>
          {facts.join('  ·  ')}
        </Text>
      )}
    </View>
  )
}

function ApprovalCard({ item, colors, onApprove, onReject, onEdit }: {
  item: Approval; colors: typeof light
  onApprove: () => void; onReject: () => void; onEdit: () => void
}) {
  return (
    <SwipeableRow
      borderRadius={radius.lg}
      backgroundColor={colors.bg}
      left={{
        icon: <Check size={20} color="#fff" />,
        label: 'Approve',
        color: palette.success,
        onTrigger: onApprove,
      }}
      right={{
        icon: <X size={20} color="#fff" />,
        label: 'Reject',
        color: palette.error,
        onTrigger: onReject,
      }}
    >
    <Card bg={colors.card} variant="outlined" borderColor={colors.border} padding={16}>
      <View style={{ gap: spacing.sm }}>
        {/* Header */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <View style={{
            width: 32, height: 32, borderRadius: radius.sm,
            backgroundColor: `${palette.brand}15`,
            alignItems: 'center', justifyContent: 'center',
          }}>
            <Bot size={14} color={palette.brand} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ ...typography.subhead, fontWeight: '600', color: colors.textPrimary }} numberOfLines={1}>
              {item.subject || 'AI Draft Ready'}
            </Text>
            <Text style={{ ...typography.caption1, color: colors.textTertiary }} numberOfLines={1}>
              {item.broker_email || 'Unknown broker'}
            </Text>
          </View>
          <StatusPill status="pending" />
        </View>

        {/* Load details + rate intelligence + coverage (load offers only) */}
        <LoadDetails item={item} colors={colors} />
        {item.context?.load_data && (
          <RateVerdict
            offered={item.context.load_data.rate_usd}
            lane={item.context.lane_history}
            colors={colors}
          />
        )}
        <Coverage item={item} colors={colors} />

        {/* Draft preview — tap to edit before sending */}
        {item.draft_reply && (
          <Pressable
            onPress={() => { Haptics.selectionAsync(); onEdit() }}
            style={{
              backgroundColor: colors.surface, borderRadius: radius.sm,
              padding: spacing.md, gap: 6,
            }}
          >
            <Text style={{ ...typography.caption1, color: colors.textSecondary, lineHeight: 18 }} numberOfLines={4}>
              {item.draft_reply}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Edit3 size={11} color={palette.brand} />
              <Text style={{ ...typography.caption2, color: palette.brand, fontWeight: '600' }}>Tap to edit before sending</Text>
            </View>
          </Pressable>
        )}

        {/* Actions */}
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <Pressable
            onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); onReject() }}
            style={{
              flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
              gap: 4, paddingVertical: 10, paddingHorizontal: spacing.md, borderRadius: radius.sm,
              borderWidth: 1, borderColor: colors.border,
            }}
          >
            <X size={14} color={palette.error} />
            <Text style={{ ...typography.subhead, fontWeight: '600', color: palette.error }}>Reject</Text>
          </Pressable>
          <Pressable
            onPress={() => { Haptics.selectionAsync(); onEdit() }}
            style={{
              flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
              gap: 4, paddingVertical: 10, paddingHorizontal: spacing.md, borderRadius: radius.sm,
              borderWidth: 1, borderColor: palette.brand,
            }}
          >
            <Edit3 size={14} color={palette.brand} />
            <Text style={{ ...typography.subhead, fontWeight: '600', color: palette.brand }}>Edit</Text>
          </Pressable>
          <Pressable
            onPress={() => { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); onApprove() }}
            style={{
              flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
              gap: 4, paddingVertical: 10, borderRadius: radius.sm,
              backgroundColor: palette.success,
            }}
          >
            <Check size={14} color="#fff" />
            <Text style={{ ...typography.subhead, fontWeight: '600', color: '#fff' }}>Approve</Text>
          </Pressable>
        </View>

        {/* Gesture hint */}
        <Text style={{ ...typography.caption2, color: colors.textTertiary, textAlign: 'center' }}>
          Swipe right to approve · left to reject
        </Text>
      </View>
    </Card>
    </SwipeableRow>
  )
}

export default function ActivityScreen() {
  const insets = useSafeAreaInsets()
  const scheme = useColorScheme()
  const t = scheme === 'dark' ? dark : light
  const router = useRouter()
  const clearAuth = useAuthStore((s) => s.clearAuth)

  const [segment, setSegment] = useState<Segment>('approvals')
  const [inbox, setInbox] = useState<EmailThread[]>([])
  const [approvals, setApprovals] = useState<Approval[]>([])
  const [loads, setLoads] = useState<Load[]>([])
  const [refreshing, setRefreshing] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [editing, setEditing] = useState<Approval | null>(null)

  const fetchData = useCallback(async () => {
    const [inb, app, ld] = await Promise.all([
      api.getInbox().catch(() => []),
      api.getApprovals().catch(() => []),
      api.getLoads().catch(() => []),
    ])
    setInbox(Array.isArray(inb) ? inb : [])
    setApprovals(Array.isArray(app) ? app : [])
    setLoads(Array.isArray(ld) ? ld : [])
  }, [])

  // Live approval queue — reflects actions taken on web/other devices.
  useLivePoll(fetchData, 8000)

  async function onRefresh() {
    setRefreshing(true)
    await fetchData()
    setRefreshing(false)
  }

  async function handleApprove(id: string) {
    try {
      await api.approveItem(id)
      setApprovals(prev => prev.filter(a => a.id !== id))
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Failed to approve')
    }
  }

  async function handleReject(id: string) {
    try {
      await api.rejectItem(id)
      setApprovals(prev => prev.filter(a => a.id !== id))
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Failed to reject')
    }
  }

  async function handleEditSend(id: string, editedReply: string) {
    await api.editApproval(id, editedReply)
    setApprovals(prev => prev.filter(a => a.id !== id))
    setEditing(null)
  }

  async function handleLogout() {
    Alert.alert('Sign Out', 'Are you sure?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out', style: 'destructive',
        onPress: async () => { await api.logout(); clearAuth(); router.replace('/(auth)/login') },
      },
    ])
  }

  const pendingApprovals = approvals.filter(a => !a.status || a.status === 'pending')

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top }}>
      {/* Header */}
      <View style={{
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
        paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.md,
      }}>
        <Text style={{ ...typography.largeTitle, color: t.textPrimary }}>Activity</Text>
        <Pressable
          onPress={() => setShowSettings(s => !s)}
          style={{
            width: 36, height: 36, borderRadius: 18,
            backgroundColor: t.surface, alignItems: 'center', justifyContent: 'center',
          }}
        >
          <Settings size={18} color={t.textSecondary} />
        </Pressable>
      </View>

      {/* Settings panel */}
      {showSettings && (
        <View style={{
          marginHorizontal: spacing.lg, marginBottom: spacing.md,
          backgroundColor: t.card, borderRadius: radius.lg,
          borderWidth: 0.5, borderColor: t.border, overflow: 'hidden',
        }}>
          {[
            { icon: User, label: 'Carrier Profile' },
            { icon: Mail, label: 'Gmail Connection' },
            { icon: Bell, label: 'Notifications' },
            { icon: Globe, label: 'Language' },
          ].map((item, i) => (
            <Pressable key={item.label} style={{
              flexDirection: 'row', alignItems: 'center', gap: spacing.md,
              paddingHorizontal: spacing.lg, paddingVertical: 14,
              borderTopWidth: i > 0 ? 0.5 : 0, borderTopColor: t.separator,
            }}>
              <item.icon size={16} color={t.textSecondary} />
              <Text style={{ ...typography.body, color: t.textPrimary, flex: 1 }}>{item.label}</Text>
              <ChevronRight size={14} color={t.textTertiary} />
            </Pressable>
          ))}
          <Pressable onPress={handleLogout} style={{
            flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
            gap: spacing.sm, paddingVertical: 14,
            borderTopWidth: 0.5, borderTopColor: t.separator,
          }}>
            <LogOut size={14} color={palette.error} />
            <Text style={{ ...typography.body, color: palette.error, fontWeight: '600' }}>Sign Out</Text>
          </Pressable>
        </View>
      )}

      {/* Segment control */}
      <View style={{
        flexDirection: 'row', marginHorizontal: spacing.lg, marginBottom: spacing.md,
        backgroundColor: t.surface, borderRadius: radius.md, padding: 3,
      }}>
        {([
          { key: 'inbox' as Segment, label: 'Inbox', count: inbox.length },
          { key: 'approvals' as Segment, label: 'Approvals', count: pendingApprovals.length },
          { key: 'loads' as Segment, label: 'Loads', count: loads.length },
        ]).map(item => (
          <Pressable
            key={item.key}
            onPress={() => { setSegment(item.key); Haptics.selectionAsync() }}
            style={{
              flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: radius.sm,
              backgroundColor: segment === item.key ? t.card : 'transparent',
              ...(segment === item.key ? { shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 2, elevation: 1 } : {}),
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Text style={{
                ...typography.subhead, fontWeight: segment === item.key ? '600' : '400',
                color: segment === item.key ? t.textPrimary : t.textTertiary,
              }}>
                {item.label}
              </Text>
              {item.count > 0 && segment !== item.key && (
                <View style={{
                  minWidth: 16, height: 16, borderRadius: 8,
                  backgroundColor: item.key === 'approvals' ? palette.brand : t.textTertiary,
                  alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4,
                }}>
                  <Text style={{ fontSize: 10, fontWeight: '700', color: '#fff' }}>{item.count}</Text>
                </View>
              )}
            </View>
          </Pressable>
        ))}
      </View>

      {/* Content */}
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: 100, gap: spacing.sm }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.brand} />}
      >
        {/* Inbox */}
        {segment === 'inbox' && (
          inbox.length === 0 ? (
            <View style={{ alignItems: 'center', paddingTop: 80, gap: spacing.md }}>
              <Mail size={40} color={t.textTertiary} />
              <Text style={{ ...typography.headline, color: t.textSecondary }}>No email threads</Text>
            </View>
          ) : (
            inbox.map(thread => (
              <Pressable key={thread.id} style={{
                flexDirection: 'row', alignItems: 'center', gap: spacing.md,
                backgroundColor: t.card, borderRadius: radius.md, padding: spacing.lg,
                borderWidth: 0.5, borderColor: t.border,
              }}>
                <Mail size={16} color={palette.info} />
                <View style={{ flex: 1 }}>
                  <Text style={{ ...typography.subhead, fontWeight: '600', color: t.textPrimary }} numberOfLines={1}>
                    {thread.subject || '(no subject)'}
                  </Text>
                  <Text style={{ ...typography.caption1, color: t.textTertiary }}>{thread.broker_email}</Text>
                </View>
                <StatusPill status={thread.status} />
              </Pressable>
            ))
          )
        )}

        {/* Approvals */}
        {segment === 'approvals' && (
          pendingApprovals.length === 0 ? (
            <View style={{ alignItems: 'center', paddingTop: 80, gap: spacing.md }}>
              <Check size={40} color={palette.success} />
              <Text style={{ ...typography.headline, color: t.textSecondary }}>All clear</Text>
              <Text style={{ ...typography.footnote, color: t.textTertiary }}>No pending approvals</Text>
            </View>
          ) : (
            pendingApprovals.map(item => (
              <ApprovalCard
                key={item.id}
                item={item}
                colors={t}
                onApprove={() => handleApprove(item.id)}
                onReject={() => handleReject(item.id)}
                onEdit={() => setEditing(item)}
              />
            ))
          )
        )}

        {/* Loads */}
        {segment === 'loads' && (
          loads.length === 0 ? (
            <View style={{ alignItems: 'center', paddingTop: 80, gap: spacing.md }}>
              <Truck size={40} color={t.textTertiary} />
              <Text style={{ ...typography.headline, color: t.textSecondary }}>No loads</Text>
            </View>
          ) : (
            loads.map(load => (
              <Pressable key={load.id} style={{
                flexDirection: 'row', alignItems: 'center', gap: spacing.md,
                backgroundColor: t.card, borderRadius: radius.md, padding: spacing.lg,
                borderWidth: 0.5, borderColor: t.border,
              }}>
                <Truck size={16} color={palette.cyan} />
                <View style={{ flex: 1 }}>
                  <Text style={{ ...typography.subhead, fontWeight: '600', color: t.textPrimary }}>
                    {load.load_number || load.id.slice(0, 8)}
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}>
                    <Text style={{ ...typography.caption1, color: t.textTertiary }} numberOfLines={1}>
                      {load.pickup_location || '—'}
                    </Text>
                    <ArrowRight size={8} color={t.textTertiary} />
                    <Text style={{ ...typography.caption1, color: t.textTertiary }} numberOfLines={1}>
                      {load.delivery_location || '—'}
                    </Text>
                  </View>
                </View>
                {load.rate && (
                  <Text style={{ ...typography.subhead, fontWeight: '700', color: palette.success }}>
                    ${load.rate.toLocaleString()}
                  </Text>
                )}
                <StatusPill status={load.status} />
              </Pressable>
            ))
          )
        )}
      </ScrollView>

      {/* Edit-draft composer */}
      <EditDraftModal
        item={editing}
        colors={t}
        onClose={() => setEditing(null)}
        onSend={handleEditSend}
      />
    </View>
  )
}

// ── Edit-draft modal ──────────────────────────────────────────────────────────

function EditDraftModal({ item, colors, onClose, onSend }: {
  item: Approval | null
  colors: typeof light
  onClose: () => void
  onSend: (id: string, editedReply: string) => Promise<void>
}) {
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [counterInput, setCounterInput] = useState('')
  const [countering, setCountering] = useState(false)

  // Reload the draft each time a new item is opened.
  useEffect(() => {
    setText(item?.draft_reply || '')
    setCounterInput(item?.context?.counter_rate ? String(item.context.counter_rate) : '')
    setSending(false)
    setCountering(false)
  }, [item?.id, item?.draft_reply, item?.context?.counter_rate])

  const dirty = !!item && text.trim() !== (item.draft_reply || '').trim()
  const isLoadOffer = !!item?.context?.load_data
  const lane = item?.context?.lane_history

  async function generateCounter() {
    if (!item || countering) return
    const rate = parseInt(counterInput, 10)
    if (!rate || rate <= 0) { Alert.alert('Enter a valid rate', 'Counter rate must be a positive number.'); return }
    setCountering(true)
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
      const { draft_reply } = await api.counterOffer(item.id, rate)
      setText(draft_reply)  // AI re-drafted at the counter rate — operator can still edit before sending
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    } catch (e: any) {
      Alert.alert('Could not draft counter', e?.response?.data?.detail || e?.message || 'Please try again.')
    } finally {
      setCountering(false)
    }
  }

  async function send() {
    if (!item || !text.trim() || sending) return
    setSending(true)
    try {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      await onSend(item.id, text.trim())
    } catch (e: any) {
      setSending(false)
      Alert.alert('Could not send', e?.response?.data?.detail || e?.message || 'Please try again.')
    }
  }

  return (
    <Modal visible={!!item} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' }}
      >
        <View style={{
          backgroundColor: colors.bg, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
          paddingBottom: 32, maxHeight: '92%',
        }}>
          {/* Header */}
          <View style={{
            flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
            paddingHorizontal: spacing.lg, paddingVertical: spacing.lg,
            borderBottomWidth: 0.5, borderBottomColor: colors.border,
          }}>
            <View style={{ flex: 1 }}>
              <Text style={{ ...typography.headline, color: colors.textPrimary }} numberOfLines={1}>
                {item?.subject || 'Edit reply'}
              </Text>
              <Text style={{ ...typography.caption1, color: colors.textTertiary }} numberOfLines={1}>
                To {item?.broker_email || 'broker'}
              </Text>
            </View>
            <Pressable onPress={onClose} hitSlop={8}>
              <X size={22} color={colors.textSecondary} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.md }} keyboardShouldPersistTaps="handled">
            {/* AI context hint */}
            <View style={{
              flexDirection: 'row', alignItems: 'center', gap: 6,
              backgroundColor: `${palette.brand}10`, borderRadius: radius.sm,
              paddingHorizontal: spacing.md, paddingVertical: 8,
            }}>
              <Sparkles size={13} color={palette.brand} />
              <Text style={{ ...typography.caption1, color: palette.brand, flex: 1 }}>
                AI drafted this. Tweak for lane, market rate, or timing before it sends.
              </Text>
            </View>

            {/* Rate analysis + counter-offer (load offers only) */}
            {isLoadOffer && item && (
              <>
                <RateVerdict
                  offered={item.context?.load_data?.rate_usd}
                  lane={lane}
                  colors={colors}
                />
                <Coverage item={item} colors={colors} />
                <View style={{
                  backgroundColor: colors.surface, borderRadius: radius.md,
                  padding: spacing.md, gap: spacing.sm,
                  borderWidth: 0.5, borderColor: colors.border,
                }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <DollarSign size={13} color={palette.warning} />
                    <Text style={{ ...typography.caption1, color: colors.textSecondary, fontWeight: '700' }}>
                      Counter-offer
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                    <View style={{
                      flex: 1, flexDirection: 'row', alignItems: 'center',
                      backgroundColor: colors.bg, borderRadius: radius.sm,
                      borderWidth: 0.5, borderColor: colors.border, paddingHorizontal: spacing.md,
                    }}>
                      <Text style={{ ...typography.body, color: colors.textTertiary }}>$</Text>
                      <TextInput
                        value={counterInput}
                        onChangeText={setCounterInput}
                        keyboardType="number-pad"
                        placeholder={lane?.avg_rate ? String(lane.avg_rate) : 'your rate'}
                        placeholderTextColor={colors.textTertiary}
                        style={{ flex: 1, paddingVertical: 10, ...typography.body, color: colors.textPrimary }}
                      />
                    </View>
                    <Pressable
                      onPress={generateCounter}
                      disabled={countering || !counterInput.trim()}
                      style={{
                        flexDirection: 'row', alignItems: 'center', gap: 5,
                        paddingHorizontal: spacing.md, borderRadius: radius.sm,
                        backgroundColor: countering || !counterInput.trim() ? colors.border : palette.brand,
                      }}
                    >
                      <RefreshCw size={13} color="#fff" />
                      <Text style={{ ...typography.subhead, fontWeight: '600', color: '#fff' }}>
                        {countering ? 'Drafting…' : 'Counter'}
                      </Text>
                    </Pressable>
                  </View>
                  <Text style={{ ...typography.caption2, color: colors.textTertiary }}>
                    AI re-drafts a polite counter at your rate. You can still edit before sending.
                  </Text>
                </View>
              </>
            )}

            <TextInput
              value={text}
              onChangeText={setText}
              multiline
              textAlignVertical="top"
              placeholder="Reply to the broker…"
              placeholderTextColor={colors.textTertiary}
              style={{
                minHeight: 220,
                backgroundColor: colors.surface, borderRadius: radius.md,
                padding: spacing.md, ...typography.body, color: colors.textPrimary,
                borderWidth: 0.5, borderColor: colors.border, lineHeight: 22,
              }}
            />

            <Pressable
              onPress={send}
              disabled={!text.trim() || sending}
              style={{
                flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
                paddingVertical: 16, borderRadius: radius.md,
                backgroundColor: text.trim() && !sending ? palette.success : colors.border,
              }}
            >
              <Send size={16} color="#fff" />
              <Text style={{ ...typography.headline, color: '#fff' }}>
                {sending ? 'Sending…' : dirty ? 'Send edited reply' : 'Send reply'}
              </Text>
            </Pressable>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}
