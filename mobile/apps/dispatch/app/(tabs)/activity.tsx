/**
 * Activity Tab — Inbox / Approvals / Loads via segment control + Settings.
 */

import { useEffect, useState, useCallback } from 'react'
import { View, Text, ScrollView, Pressable, RefreshControl, useColorScheme, Alert } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import {
  Mail, CheckSquare, Package, Settings, ChevronRight, Bot,
  Check, X, Edit3, Truck, Clock, MapPin, ArrowRight,
  LogOut, Bell, User, Globe,
} from 'lucide-react-native'
import { Card, Badge, CountBadge, StatusPill, Button, SwipeableRow, palette, spacing, typography, radius, light, dark } from '@olink/ui'
import { api, useAuthStore } from '@olink/shared'

type Segment = 'inbox' | 'approvals' | 'loads'

interface EmailThread {
  id: string
  subject: string | null
  broker_email: string | null
  status: string
  last_message_at: string | null
}

interface Approval {
  id: string
  subject: string | null
  broker_email: string | null
  draft_reply: string | null
  status: string
  created_at: string | null
}

interface Load {
  id: string
  load_number: string | null
  status: string
  pickup_location: string | null
  delivery_location: string | null
  rate: number | null
}

function ApprovalCard({ item, colors, onApprove, onReject }: {
  item: Approval; colors: typeof light
  onApprove: () => void; onReject: () => void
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

        {/* Draft preview */}
        {item.draft_reply && (
          <View style={{
            backgroundColor: colors.surface, borderRadius: radius.sm,
            padding: spacing.md,
          }}>
            <Text style={{ ...typography.caption1, color: colors.textSecondary, lineHeight: 18 }} numberOfLines={4}>
              {item.draft_reply}
            </Text>
          </View>
        )}

        {/* Actions */}
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <Pressable
            onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); onReject() }}
            style={{
              flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
              gap: 4, paddingVertical: 10, borderRadius: radius.sm,
              borderWidth: 1, borderColor: colors.border,
            }}
          >
            <X size={14} color={palette.error} />
            <Text style={{ ...typography.subhead, fontWeight: '600', color: palette.error }}>Reject</Text>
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

  useEffect(() => { fetchData() }, [fetchData])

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
    </View>
  )
}
