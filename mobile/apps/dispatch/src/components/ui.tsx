/**
 * Blue Hour parts (ADR-0017). Every screen is built from these, so the look
 * lives here and in theme.ts rather than in each screen's stylesheet.
 *
 * - Screen: ink background with the blue-hour glow at the top.
 * - PageHeader / SectionLabel: serif titles, mono eyebrows.
 * - Panel + ListRow: hairline-divided rows in one tinted panel (no cards in cards).
 * - StatRow: the headline numbers of a screen, in the serif.
 * - Button / IconButton / Segmented / Chips / CountBadge / Avatar / Notice / EmptyState.
 */
import React from 'react';
import {
  View, StyleSheet, Pressable, ActivityIndicator, ScrollView, Modal, KeyboardAvoidingView, Platform, TextInput, useWindowDimensions,
  type StyleProp, type ViewStyle, type TextStyle, type TextInputProps,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, RadialGradient, LinearGradient, Stop, Rect } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { ChevronRight, ChevronLeft, X, Truck, PhoneCall, MessageSquare, FileText, BadgeDollarSign, AlertTriangle, Mail } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import Text from './AppText';
import { colors, fonts } from '../constants/theme';
import { initials } from '../lib/initials';
import { Toaster } from './Toast';

type Icon = React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;

// ── Glow + screen ──────────────────────────────────────────────────────────

/** The blue-hour wash: cool sky top-left, warm lamp top-right. Decorative. */
export function Glow({ height = 560 }: { height?: number }) {
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { height }]}>
      <Svg width="100%" height="100%">
        <Defs>
          <RadialGradient id="cool" cx="0%" cy="0%" rx="115%" ry="62%" fx="0%" fy="0%" gradientUnits="objectBoundingBox">
            <Stop offset="0" stopColor="#485CC4" stopOpacity={0.36} />
            <Stop offset="1" stopColor="#485CC4" stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="warm" cx="100%" cy="0%" rx="105%" ry="58%" fx="100%" fy="0%" gradientUnits="objectBoundingBox">
            <Stop offset="0" stopColor="#E89852" stopOpacity={0.22} />
            <Stop offset="1" stopColor="#E89852" stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#cool)" />
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#warm)" />
      </Svg>
    </View>
  );
}

export function Screen({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[s.screen, style]}>
      <Glow />
      {children}
    </View>
  );
}

// ── Type ───────────────────────────────────────────────────────────────────

export function Eyebrow({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[s.eyebrow, style]}>{children}</Text>;
}

/** The short lane-coloured dash that leads a page's eyebrow, as on sign-in. */
export function LaneDash() {
  return (
    <Svg width={18} height={2} accessible={false}>
      <Defs><LinearGradient id="pageLaneDash" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor={colors.laneA} /><Stop offset="1" stopColor={colors.laneC} /></LinearGradient></Defs>
      <Rect x="0" y="0" width="18" height="2" rx="1" fill="url(#pageLaneDash)" />
    </Svg>
  );
}

export function PageHeader({ eyebrow, title, subtitle, right }: {
  eyebrow?: string; title: string; subtitle?: string; right?: React.ReactNode;
}) {
  return (
    <View style={s.pageHeader}>
      <View style={{ flex: 1, minWidth: 0 }}>
        {eyebrow ? (
          <View style={s.pageEyebrow}>
            <LaneDash />
            <Eyebrow style={{ flexShrink: 1 }}>{eyebrow}</Eyebrow>
          </View>
        ) : null}
        <Text style={s.pageTitle} numberOfLines={2}>{title}</Text>
        {subtitle ? <Text style={s.pageSub}>{subtitle}</Text> : null}
      </View>
      {right}
    </View>
  );
}

/** Top bar for pushed screens: a round back button, a mono label, an optional right slot. */
export function BackBar({ label, right }: { label?: string; right?: React.ReactNode }) {
  const router = useRouter();
  return (
    <View style={s.backBar}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={10} onPress={() => router.back()} style={s.backBtn}>
        <ChevronLeft size={20} color={colors.textPrimary} />
      </Pressable>
      <Text style={s.backLabel} numberOfLines={1}>{label}</Text>
      <View style={{ minWidth: 36, alignItems: 'flex-end' }}>{right}</View>
    </View>
  );
}

export function SectionLabel({ children, action, onAction, style }: {
  children: React.ReactNode; action?: string; onAction?: () => void; style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[s.sectionLabel, style]}>
      <Eyebrow>{children}</Eyebrow>
      {action && onAction ? (
        <Pressable accessibilityRole="button" onPress={onAction} hitSlop={10}>
          <Text style={s.sectionAction}>{action} ›</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

// ── Panel + rows ───────────────────────────────────────────────────────────

/** One tinted panel; children are separated by hairlines. */
export function Panel({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={[s.panel, style]}>
      <View pointerEvents="none" style={s.panelLight} />
      {items.map((child, i) => (
        <View key={i} style={i > 0 ? s.divider : undefined}>{child}</View>
      ))}
    </View>
  );
}

/**
 * A two-line row: title and trailing value on top, subtitle and trailing
 * detail underneath. Leading slot takes an Avatar or an icon tile.
 */
export function ListRow({
  leading, title, titleStyle, subtitle, trailing, trailingSub, onPress, chevron, accessibilityLabel, children, action,
}: {
  leading?: React.ReactNode;
  title: React.ReactNode;
  titleStyle?: StyleProp<TextStyle>;
  subtitle?: React.ReactNode;
  trailing?: React.ReactNode;
  trailingSub?: React.ReactNode;
  onPress?: () => void;
  chevron?: boolean;
  accessibilityLabel?: string;
  children?: React.ReactNode;
  /** A second button (Call…) beside the row — kept outside the row's own
   * Pressable, because a button inside a button breaks on web and for
   * screen readers. */
  action?: React.ReactNode;
}) {
  const body = (
    <View style={s.row}>
      {leading}
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <View style={s.rowLine}>
          {typeof title === 'string'
            ? <Text style={[s.rowTitle, titleStyle]} numberOfLines={2}>{title}</Text>
            : <View style={{ flex: 1, minWidth: 0 }}>{title}</View>}
          {typeof trailing === 'string' ? <Text style={s.rowValue}>{trailing}</Text> : trailing}
        </View>
        {subtitle || trailingSub ? (
          <View style={s.rowLine}>
            {typeof subtitle === 'string'
              ? <Text style={s.rowSub} numberOfLines={2}>{subtitle}</Text>
              : <View style={{ flex: 1, minWidth: 0 }}>{subtitle}</View>}
            {typeof trailingSub === 'string' ? <Text style={s.rowSubValue}>{trailingSub}</Text> : trailingSub}
          </View>
        ) : null}
        {children}
      </View>
      {chevron ? <ChevronRight size={16} color={colors.textTertiary} /> : null}
    </View>
  );
  const pressable = onPress ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [action ? { flex: 1 } : null, pressed ? { backgroundColor: colors.cardFacePressed } : null]}
    >
      {body}
    </Pressable>
  ) : body;
  if (!action) return pressable;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <View style={{ flex: 1 }}>{pressable}</View>
      <View style={{ paddingRight: 14 }}>{action}</View>
    </View>
  );
}

/** A label/value line for detail panels (Settings, load details). */
export function InfoRow({ label, value, valueColor, mono }: {
  label: string; value: React.ReactNode; valueColor?: string; mono?: boolean;
}) {
  return (
    <View style={s.infoRow}>
      <Text style={s.infoLabel}>{label}</Text>
      {typeof value === 'string' || typeof value === 'number'
        ? <Text style={[s.infoValue, mono && { fontFamily: fonts.mono }, valueColor ? { color: valueColor } : null]} numberOfLines={2}>{value}</Text>
        : value}
    </View>
  );
}

export function Avatar({ name, size = 34, ring }: { name?: string | null; size?: number; ring?: string }) {
  return (
    <View style={[s.avatar, {
      width: size, height: size, borderRadius: size / 2,
      borderColor: ring ?? colors.border, borderWidth: ring ? 1.5 : 0.5,
    }]}>
      <Text style={[s.avatarText, { fontSize: Math.round(size * 0.36) }]}>{initials(name)}</Text>
    </View>
  );
}

/** A small rounded tile holding an icon, for rows that are not people. */
export function IconTile({ icon: I, tone = colors.accent }: { icon: Icon; tone?: string }) {
  return (
    <View style={[s.iconTile, { borderColor: colors.border }]}>
      <I size={16} color={tone} />
    </View>
  );
}

/** One colour and icon per kind of broker email (ADR-0017 addendum). */
export const INTENT_STYLE: Record<string, { label: string; color: string; icon: Icon }> = {
  load_offer:        { label: 'Load offer',        color: colors.accent,  icon: Truck },
  check_call:        { label: 'Check call',        color: colors.info,    icon: PhoneCall },
  info_request:      { label: 'Info request',      color: colors.info,    icon: MessageSquare },
  document_request:  { label: 'Document request',  color: colors.warning, icon: FileText },
  rate_confirmation: { label: 'Rate confirmation', color: colors.success, icon: BadgeDollarSign },
  escalated:         { label: 'Escalated',         color: colors.error,   icon: AlertTriangle },
};

export function intentStyle(intent?: string | null) {
  return INTENT_STYLE[intent ?? ''] ?? { label: 'Email', color: colors.textMuted, icon: Mail };
}

/** Rounded tile with the email type's icon on a tint of its colour. */
export function IntentTile({ intent, size = 34 }: { intent?: string | null; size?: number }) {
  const { color, icon: I } = intentStyle(intent);
  return (
    <View style={{ width: size, height: size, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: `${color}26`, borderWidth: StyleSheet.hairlineWidth, borderColor: `${color}40` }}>
      <I size={Math.round(size * 0.47)} color={color} />
    </View>
  );
}

// ── Numbers ────────────────────────────────────────────────────────────────

export function StatRow({ items }: { items: { value: string | number; label: string; color?: string; onPress?: () => void }[] }) {
  return (
    <View style={s.stats}>
      {items.map((it) => {
        const inner = (
          <>
            <Text style={[s.statValue, it.color ? { color: it.color } : null]} numberOfLines={1} adjustsFontSizeToFit>{it.value}</Text>
            <Text style={s.statLabel} numberOfLines={2}>{it.label}</Text>
          </>
        );
        return it.onPress ? (
          <Pressable key={it.label} accessibilityRole="button" style={s.stat} onPress={it.onPress}>{inner}</Pressable>
        ) : <View key={it.label} style={s.stat}>{inner}</View>;
      })}
    </View>
  );
}

// ── Controls ───────────────────────────────────────────────────────────────

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

export function Button({
  label, onPress, variant = 'primary', icon: I, disabled, loading, style, size = 'md', accessibilityLabel,
}: {
  label: string; onPress?: () => void; variant?: ButtonVariant; icon?: Icon; disabled?: boolean;
  loading?: boolean; style?: StyleProp<ViewStyle>; size?: 'md' | 'lg'; accessibilityLabel?: string;
}) {
  const fg = variant === 'primary' ? colors.accentInk
    : variant === 'danger' ? colors.error
    : variant === 'ghost' ? colors.accent
    : colors.textBody;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!(disabled || loading) }}
      disabled={disabled || loading}
      onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onPress?.(); }}
      style={({ pressed }) => [
        s.btn,
        size === 'lg' && s.btnLg,
        variant === 'primary' && s.btnPrimary,
        variant === 'secondary' && s.btnSecondary,
        variant === 'danger' && s.btnDanger,
        variant === 'ghost' && s.btnGhost,
        (disabled || loading) && { opacity: 0.5 },
        pressed && { opacity: 0.8 },
        style,
      ]}
    >
      {loading ? <ActivityIndicator size="small" color={fg} /> : I ? <I size={16} color={fg} /> : null}
      <Text style={[s.btnText, { color: fg }]} numberOfLines={2}>{label}</Text>
    </Pressable>
  );
}

export function IconButton({ icon: I, onPress, label, badge }: { icon: Icon; onPress: () => void; label: string; badge?: number }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onPress(); }}
      style={({ pressed }) => [s.iconBtn, pressed && { opacity: 0.75 }]}
    >
      <I size={19} color={colors.accent} />
      {badge ? <View style={s.iconBadge}><CountBadge count={badge} /></View> : null}
    </Pressable>
  );
}

export function Segmented<K extends string>({ options, value, onChange, style }: {
  options: { key: K; label: string; icon?: Icon }[]; value: K; onChange: (k: K) => void; style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[s.seg, style]} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => { Haptics.selectionAsync(); onChange(o.key); }}
            style={[s.segItem, on && s.segItemOn]}
          >
            {o.icon ? <o.icon size={14} color={on ? colors.textPrimary : colors.textMuted} /> : null}
            <Text style={[s.segText, on && s.segTextOn]} numberOfLines={1}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Chips<K extends string>({ options, value, onChange }: {
  options: { key: K; label: string }[]; value: K; onChange: (k: K) => void;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => { Haptics.selectionAsync(); onChange(o.key); }}
            style={[s.chip, on && s.chipOn]}
          >
            <Text style={[s.chipText, on && s.chipTextOn]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function CountBadge({ count }: { count: number }) {
  if (!count) return null;
  return (
    <View style={s.count}>
      <Text style={s.countText}>{count > 99 ? '99+' : count}</Text>
    </View>
  );
}

// ── Messages ───────────────────────────────────────────────────────────────

export function Notice({ tone = 'warning', children }: { tone?: 'warning' | 'error' | 'info'; children: React.ReactNode }) {
  const c = tone === 'error' ? colors.error : tone === 'info' ? colors.accent : colors.warning;
  const bg = tone === 'error' ? colors.errorSoft : tone === 'info' ? colors.accentSoft : colors.warningSoft;
  return (
    <View style={[s.notice, { backgroundColor: bg }]}>
      <View style={[s.noticeDot, { backgroundColor: c }]} />
      <Text style={[s.noticeText, { color: c }]}>{children}</Text>
    </View>
  );
}

export function EmptyState({ icon: I, title, body, action }: { icon: Icon; title: string; body?: string; action?: React.ReactNode }) {
  return (
    <View style={s.empty}>
      <I size={28} color={colors.textTertiary} strokeWidth={1.5} />
      <Text style={s.emptyTitle}>{title}</Text>
      {body ? <Text style={s.emptyBody}>{body}</Text> : null}
      {action}
    </View>
  );
}

// ── Sheets + forms ─────────────────────────────────────────────────────────

/**
 * Bottom sheet: serif title, scrolling body, an optional pinned footer.
 *
 * The height cap is in points, not '88%', and the body may shrink but not grow:
 * with a percentage cap on a content-sized sheet, a long body (a pay statement
 * with ten loads) sized the ScrollView to its full content, so it never scrolled
 * and the footer (PDF / Print / Share) was pushed below the screen.
 */
export function Sheet({ visible, title, eyebrow, onClose, children, footer }: {
  visible: boolean; title: string; eyebrow?: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.sheetOverlay}>
        <Pressable style={StyleSheet.absoluteFill} accessibilityLabel="Close" onPress={onClose} />
        <View style={[s.sheet, { maxHeight: Math.round(height * 0.88) - insets.top, paddingBottom: Math.max(insets.bottom, 16) }]}>
          <View style={s.sheetGrip} />
          <View style={s.sheetHead}>
            <View style={{ flex: 1 }}>
              {eyebrow ? <Eyebrow style={{ marginBottom: 2 }}>{eyebrow}</Eyebrow> : null}
              <Text style={s.sheetTitle}>{title}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={12} onPress={onClose} style={s.sheetClose}>
              <X size={18} color={colors.textSecondary} />
            </Pressable>
          </View>
          <ScrollView style={s.sheetBody} contentContainerStyle={{ paddingBottom: 16 }} keyboardShouldPersistTaps="handled" nestedScrollEnabled showsVerticalScrollIndicator={false}>
            {children}
          </ScrollView>
          {footer ? <View style={s.sheetFoot}>{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
      {/* The modal covers the root toast host, so the sheet carries its own. */}
      {visible ? <Toaster /> : null}
    </Modal>
  );
}

export function FormSection({ title }: { title: string }) {
  return <Eyebrow style={s.formSection}>{title}</Eyebrow>;
}

/** A labelled input. `prefix` puts a fixed mark ($, an icon) inside the field. */
export function Field({ label, prefix, style, ...input }: TextInputProps & { label: string; prefix?: React.ReactNode }) {
  return (
    <View style={[s.field, style as StyleProp<ViewStyle>]}>
      <Text style={s.fieldLabel}>{label}</Text>
      <View style={s.fieldBox}>
        {typeof prefix === 'string' ? <Text style={s.fieldPrefix}>{prefix}</Text> : prefix}
        <TextInput placeholderTextColor={colors.textTertiary} style={s.fieldInput} accessibilityLabel={label} {...input} />
      </View>
    </View>
  );
}

// ── Styles ─────────────────────────────────────────────────────────────────

export const GUTTER = 20;
/**
 * Space under the last item of a screen inside the tabs. The tab bar sits below
 * the screen (not over it) and already keeps clear of the home indicator, so
 * the screen needs a little air, not the bar's height plus the inset again.
 */
export const TAB_SCREEN_BOTTOM = 32;

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },

  eyebrow: { fontFamily: fonts.mono, fontSize: 13, letterSpacing: 1.5, textTransform: 'uppercase', color: colors.textTertiary },
  pageHeader: { flexDirection: 'row', alignItems: 'flex-end', gap: 12, paddingTop: 8, marginBottom: 18 },
  pageEyebrow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  pageTitle: { fontFamily: fonts.display, fontSize: 30, lineHeight: 34, color: colors.textPrimary, letterSpacing: -0.6 },
  pageSub: { fontSize: 16, color: colors.textSecondary, marginTop: 4 },
  backBar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6, marginBottom: 6 },
  backBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.cardFace, borderWidth: 1, borderColor: colors.cardEdge, alignItems: 'center', justifyContent: 'center' },
  backLabel: { flex: 1, fontFamily: fonts.mono, fontSize: 13, letterSpacing: 1.2, color: colors.textMuted, textTransform: 'uppercase', textAlign: 'center' },
  sectionLabel: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 4, marginBottom: 8, marginTop: 22 },
  sectionAction: { fontSize: 16, color: colors.accent, fontWeight: '500' },

  panel: { backgroundColor: colors.cardFace, borderRadius: 18, borderWidth: 1, borderColor: colors.cardEdge, overflow: 'hidden' },
  panelLight: { position: 'absolute', top: 0, left: 0, right: 0, height: 1, backgroundColor: 'rgba(255,255,255,0.05)' },
  divider: { borderTopWidth: 1, borderTopColor: colors.lineSoft },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 15 },
  rowLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  rowTitle: { flex: 1, fontSize: 17, fontWeight: '600', color: colors.textPrimary },
  rowValue: { fontSize: 17, fontWeight: '600', color: colors.textPrimary, fontVariant: ['lining-nums'] },
  rowSubValue: { fontSize: 15, color: colors.textSecondary, fontVariant: ['lining-nums'] },
  rowSub: { flex: 1, fontSize: 15, color: colors.textSecondary },

  infoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 16, paddingHorizontal: 16, paddingVertical: 14 },
  infoLabel: { fontSize: 16, color: colors.textSecondary },
  infoValue: { flexShrink: 1, fontSize: 16, color: colors.textBody, textAlign: 'right' },

  avatar: { backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontWeight: '600', color: colors.textBody, letterSpacing: 0.3 },
  iconTile: { width: 34, height: 34, borderRadius: 10, borderWidth: 1, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },

  stats: { flexDirection: 'row', gap: 8 },
  stat: { flex: 1, gap: 3 },
  statValue: { fontSize: 24, lineHeight: 30, fontWeight: '700', color: colors.textPrimary, fontVariant: ['lining-nums'] },
  statLabel: { fontSize: 14, color: colors.textSecondary },

  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 48, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 12 },
  btnLg: { minHeight: 56, borderRadius: 14 },
  btnPrimary: { backgroundColor: colors.accent, shadowColor: colors.accent, shadowOpacity: 0.24, shadowRadius: 14, shadowOffset: { width: 0, height: 5 }, elevation: 3 },
  btnSecondary: { borderWidth: 1, borderColor: '#30343F', backgroundColor: colors.raised },
  btnDanger: { borderWidth: 1, borderColor: 'rgba(240,140,127,0.35)', backgroundColor: colors.errorSoft },
  btnGhost: { borderWidth: 1, borderColor: colors.accentLine, backgroundColor: colors.accentSoft },
  btnText: { fontSize: 17, fontWeight: '600', textAlign: 'center', flexShrink: 1 },

  iconBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: colors.accentLine, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' },
  iconBadge: { position: 'absolute', top: -4, right: -4 },

  seg: { flexDirection: 'row', padding: 3, borderRadius: 12, backgroundColor: colors.cardFace, borderWidth: 1, borderColor: colors.cardEdge },
  segItem: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 11, borderRadius: 10 },
  segItemOn: { backgroundColor: colors.raised, borderWidth: 1, borderColor: '#30343F' },
  segText: { fontSize: 16, color: colors.textMuted, fontWeight: '500' },
  segTextOn: { color: colors.textPrimary },

  chips: { gap: 6, paddingRight: GUTTER },
  chip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999, borderWidth: 1, borderColor: '#30343F', backgroundColor: colors.panel },
  chipOn: { backgroundColor: colors.accentSoft, borderColor: colors.accentLine },
  chipText: { fontSize: 15, color: colors.textMuted, fontWeight: '500' },
  chipTextOn: { color: colors.accent },

  count: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  countText: { fontSize: 13, lineHeight: 16, fontWeight: '700', color: colors.accentInk, fontVariant: ['lining-nums'] },

  notice: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 14, marginBottom: 12 },
  noticeDot: { width: 7, height: 7, borderRadius: 3.5 },
  noticeText: { flex: 1, fontSize: 15, fontWeight: '500' },

  empty: { alignItems: 'center', paddingVertical: 44, paddingHorizontal: 24, gap: 6 },
  emptyTitle: { fontFamily: fonts.display, fontSize: 22, color: colors.textPrimary, marginTop: 6 },
  emptyBody: { fontSize: 16, color: colors.textSecondary, textAlign: 'center', lineHeight: 22 },

  sheetOverlay: { flex: 1, backgroundColor: 'rgba(4,5,8,0.72)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.cardFace, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, borderColor: colors.cardEdge },
  sheetGrip: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: colors.border, marginTop: 8 },
  sheetHead: { flexShrink: 0, flexDirection: 'row', alignItems: 'flex-end', gap: 12, paddingHorizontal: GUTTER, paddingTop: 12, paddingBottom: 14 },
  sheetTitle: { fontFamily: fonts.display, fontSize: 26, color: colors.textPrimary },
  sheetClose: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  sheetBody: { flexGrow: 0, flexShrink: 1, paddingHorizontal: GUTTER },
  sheetFoot: { flexShrink: 0, paddingHorizontal: GUTTER, paddingTop: 12, gap: 8, borderTopWidth: 1, borderTopColor: colors.border },

  formSection: { marginTop: 18, marginBottom: 2 },
  field: { marginTop: 12 },
  fieldLabel: { fontSize: 15, color: colors.textMuted, marginBottom: 6 },
  fieldBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(255,255,255,0.045)', borderRadius: 13, borderWidth: 1, borderColor: colors.inputLine, paddingHorizontal: 14 },
  fieldPrefix: { fontSize: 16, color: colors.textMuted },
  fieldInput: { flex: 1, paddingVertical: 14, fontSize: 17, color: colors.textPrimary },
});
