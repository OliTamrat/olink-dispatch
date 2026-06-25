import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { MapPin, ArrowRight, DollarSign, User, ChevronRight } from 'lucide-react-native';
import StatusBadge from './StatusBadge';
import type { Load } from '../types';

interface LoadCardProps {
  load: Load;
  onPress?: () => void;
}

function LoadCardInner({ load, onPress }: LoadCardProps) {
  const formatDate = (iso: string | null) => {
    if (!iso) return '';
    const d = new Date(iso);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };

  return (
    <Pressable
      style={({ pressed }) => [s.card, pressed && onPress && { opacity: 0.9 }]}
      onPress={onPress}
    >
      <View style={s.header}>
        <View style={s.headerLeft}>
          <Text style={s.loadNumber}>{load.load_number || 'Manual Load'}</Text>
          {load.broker_name ? <Text style={s.broker}>{load.broker_name}</Text> : null}
        </View>
        <View style={s.headerRight}>
          {load.rate ? (
            <Text style={s.rate}>${load.rate.toLocaleString()}</Text>
          ) : null}
          <StatusBadge status={load.status} />
        </View>
      </View>

      {/* Route */}
      <View style={s.routeCard}>
        <View style={s.routeRow}>
          <View style={[s.dot, { backgroundColor: 'rgba(16,185,129,0.12)' }]}>
            <MapPin size={13} color="#10B981" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.routeLabel}>PICKUP</Text>
            <Text style={s.routeText} numberOfLines={1}>{load.pickup_location}</Text>
          </View>
          {load.pickup_time ? <Text style={s.dateText}>{formatDate(load.pickup_time)}</Text> : null}
        </View>

        <View style={s.connector}>
          <View style={s.connLine} />
          <ArrowRight size={10} color="#52525B" />
        </View>

        <View style={s.routeRow}>
          <View style={[s.dot, { backgroundColor: 'rgba(239,68,68,0.12)' }]}>
            <MapPin size={13} color="#EF4444" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.routeLabel}>DELIVERY</Text>
            <Text style={s.routeText} numberOfLines={1}>{load.delivery_location}</Text>
          </View>
          {load.delivery_time ? <Text style={s.dateText}>{formatDate(load.delivery_time)}</Text> : null}
        </View>
      </View>

      {/* Footer */}
      <View style={s.footer}>
        {load.driver_name ? (
          <View style={s.driverChip}>
            <User size={11} color="#a78bfa" />
            <Text style={s.driverName}>{load.driver_name}</Text>
          </View>
        ) : (
          <View style={s.unassigned}>
            <Text style={s.unassignedText}>Unassigned</Text>
          </View>
        )}
        {load.commodity ? <Text style={s.commodity}>{load.commodity}</Text> : null}
        {onPress ? <ChevronRight size={16} color="#52525B" /> : null}
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: '#1E1E22',
    borderRadius: 16,
    padding: 16,
    borderWidth: 0.5,
    borderColor: '#27272A',
    marginBottom: 12,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  headerLeft: { flex: 1 },
  headerRight: { alignItems: 'flex-end', gap: 6 },
  loadNumber: { fontSize: 18, fontWeight: '800', color: '#FAFAFA', letterSpacing: -0.3 },
  broker: { fontSize: 13, color: '#71717A', marginTop: 2 },
  rate: { fontSize: 22, fontWeight: '800', color: '#10B981', letterSpacing: -0.5 },
  routeCard: { backgroundColor: '#09090B', borderRadius: 12, padding: 12, marginBottom: 12 },
  routeRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  routeLabel: { fontSize: 9, fontWeight: '700', color: '#71717A', letterSpacing: 1 },
  routeText: { fontSize: 14, fontWeight: '600', color: '#E4E4E7', marginTop: 1 },
  dateText: { fontSize: 12, color: '#52525B', fontWeight: '600' },
  connector: { flexDirection: 'row', alignItems: 'center', marginLeft: 14, paddingVertical: 3, gap: 6 },
  connLine: { width: 2, height: 14, backgroundColor: '#27272A', borderRadius: 1 },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  driverChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(124,58,237,0.1)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  driverName: { fontSize: 12, fontWeight: '600', color: '#a78bfa' },
  unassigned: {
    backgroundColor: 'rgba(239,68,68,0.1)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  unassignedText: { fontSize: 12, fontWeight: '600', color: '#EF4444' },
  commodity: { fontSize: 12, color: '#52525B', flex: 1 },
});

export default React.memo(LoadCardInner);
