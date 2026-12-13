import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, StyleSheet, ScrollView, Pressable, RefreshControl, Alert, Share } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { UserPlus, Users, Mail, Check } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import Text from '../src/components/AppText';
import { colors } from '../src/constants/theme';
import {
  Screen, BackBar, PageHeader, SectionLabel, Panel, ListRow, Avatar, Button, IconButton, Notice, Sheet, Field, GUTTER,
} from '../src/components/ui';
import { ErrorRetry, ListSkeleton, EmptyState } from '../src/components/ListKit';
import { toast } from '../src/components/Toast';
import {
  getTeam, inviteTeamMember, resendTeamInvite, revokeTeamInvite, changeTeamRole, removeTeamMember, apiError,
  type TeamResponse, type TeamMember, type TeamInvite, type StaffRole,
} from '../src/services/operator';

const ROLES: StaffRole[] = ['owner', 'dispatcher', 'driver_manager', 'accountant', 'read_only'];

/**
 * Office team: who works the business with you and what each can do.
 * Everyone can see the list; only the owner can invite, change a role or
 * remove someone (the server enforces this; the buttons just follow it).
 * Drivers are not here: they're managed on the Fleet tab.
 */
export default function TeamScreen() {
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const [data, setData] = useState<TeamResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [roleFor, setRoleFor] = useState<TeamMember | null>(null);
  const loaded = useRef(false);

  const info = useMemo(() => ({
    owner: { label: t('team.owner', 'Owner'), desc: t('team.ownerDesc', 'Everything, including team, billing and company settings') },
    dispatcher: { label: t('team.dispatcher', 'Dispatcher'), desc: t('team.dispatcherDesc', 'Loads, approvals, broker email, drivers and payroll') },
    driver_manager: { label: t('team.driverManager', 'Driver manager'), desc: t('team.driverManagerDesc', 'Drivers, load assignment, documents and ELD sync') },
    accountant: { label: t('team.accountant', 'Accountant'), desc: t('team.accountantDesc', 'Settlements, deductions, IFTA and documents') },
    read_only: { label: t('team.readOnly', 'Read-only'), desc: t('team.readOnlyDesc', 'Can view everything, change nothing') },
  } as Record<StaffRole, { label: string; desc: string }>), [t]);

  const load = useCallback(async () => {
    try {
      setData(await getTeam());
      loaded.current = true;
      setFailed(false);
    } catch {
      if (!loaded.current) setFailed(true);
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const isOwner = data?.my_role === 'owner';
  const members = data?.members ?? [];
  const invites = (data?.invites ?? []);

  const shareLink = (name: string, url: string) => Share.share({
    message: t('team.shareMsg', { name, url, defaultValue: 'Hi {{name}}, here is your link to join our team on Olink Dispatch: {{url}}' }),
  }).catch(() => {});

  const afterInvite = (inv: TeamInvite & { email_sent: boolean; invite_url?: string }, resend = false) => {
    if (inv.email_sent) {
      toast.success(resend
        ? t('team.resent', { email: inv.email, defaultValue: 'Sent the invite again to {{email}}.' })
        : t('team.invited', { email: inv.email, defaultValue: 'Invite emailed to {{email}}.' }));
    } else if (inv.invite_url) {
      const url = inv.invite_url;
      Alert.alert(
        t('team.emailFailedTitle', 'The email didn’t go out'),
        t('team.emailFailedBody', 'The invite is saved. You can send them the link yourself.'),
        [{ text: t('team.close', 'Close'), style: 'cancel' }, { text: t('team.shareLink', 'Share link'), onPress: () => shareLink(inv.full_name, url) }],
      );
    }
  };

  const resend = async (inv: TeamInvite) => {
    try { afterInvite(await resendTeamInvite(inv.id), true); load(); }
    catch (e) { toast.error(apiError(e, t('team.resendFailed', 'Couldn’t send it again. Try again.'))); }
  };
  const revoke = (inv: TeamInvite) => Alert.alert(
    t('team.revokeQ', { email: inv.email, defaultValue: 'Cancel the invite to {{email}}?' }),
    t('team.revokeBody', 'Their link stops working. You can invite them again later.'),
    [
      { text: t('team.keep', 'Keep it'), style: 'cancel' },
      {
        text: t('team.revoke', 'Cancel invite'), style: 'destructive',
        onPress: async () => {
          try { await revokeTeamInvite(inv.id); toast.success(t('team.revoked', 'Invite cancelled.')); load(); }
          catch (e) { toast.error(apiError(e, t('team.revokeFailed', 'Couldn’t cancel it. Try again.'))); }
        },
      },
    ],
  );
  const remove = (m: TeamMember) => Alert.alert(
    t('team.removeQ', { name: m.full_name, defaultValue: 'Remove {{name}} from the team?' }),
    t('team.removeBody', 'They lose access to this company right away. Their past work stays on file.'),
    [
      { text: t('common.cancel', 'Cancel'), style: 'cancel' },
      {
        text: t('team.remove', 'Remove'), style: 'destructive',
        onPress: async () => {
          try { await removeTeamMember(m.user_id); setRoleFor(null); toast.success(t('team.removed', { name: m.full_name, defaultValue: 'Removed {{name}}.' })); load(); }
          catch (e) { toast.error(apiError(e, t('team.removeFailed', 'Couldn’t remove them. Try again.'))); }
        },
      },
    ],
  );

  const body = loading ? <ListSkeleton count={4} />
    : failed ? <ErrorRetry message={t('team.loadFailed', 'Could not load the team.')} onRetry={() => { setLoading(true); load(); }} />
    : (
      <>
        {!isOwner ? <Notice tone="info">{t('team.ownerOnly', 'Only the owner can invite people or change roles.')}</Notice> : null}
        <SectionLabel>{t('team.members', { n: members.length, defaultValue: 'Team · {{n}}' })}</SectionLabel>
        {members.length ? (
          <Panel>
            {members.map((m) => (
              <ListRow
                key={m.user_id}
                leading={<Avatar name={m.full_name} />}
                title={m.is_you ? t('team.you', { name: m.full_name, defaultValue: '{{name}} (you)' }) : m.full_name}
                trailing={<Text style={[s.role, m.role === 'owner' && { color: colors.accent }]}>{info[m.role]?.label ?? m.role}</Text>}
                subtitle={m.email}
                onPress={isOwner && !m.is_you ? () => setRoleFor(m) : undefined}
                chevron={isOwner && !m.is_you}
              />
            ))}
          </Panel>
        ) : <Panel><EmptyState icon={Users} title={t('team.none', 'Just you so far')} /></Panel>}

        {invites.length ? (
          <>
            <SectionLabel>{t('team.pending', { n: invites.length, defaultValue: 'Invited, not joined yet · {{n}}' })}</SectionLabel>
            <Panel>
              {invites.map((inv) => (
                <ListRow
                  key={inv.id}
                  leading={<View style={s.mailTile}><Mail size={16} color={colors.textSecondary} /></View>}
                  title={inv.full_name || inv.email}
                  trailing={<Text style={s.role}>{info[inv.role]?.label ?? inv.role}</Text>}
                  subtitle={inv.expired ? <Text style={{ color: colors.warning, fontSize: 13.5 }}>{t('team.expired', 'Link expired')}</Text> : inv.email}
                  onPress={isOwner ? () => Alert.alert(inv.full_name || inv.email, inv.email, [
                    { text: t('team.close', 'Close'), style: 'cancel' },
                    { text: t('team.resend', 'Send again'), onPress: () => resend(inv) },
                    { text: t('team.revoke', 'Cancel invite'), style: 'destructive', onPress: () => revoke(inv) },
                  ]) : undefined}
                  chevron={isOwner}
                />
              ))}
            </Panel>
          </>
        ) : null}

        <SectionLabel>{t('team.whatRolesDo', 'What each role can do')}</SectionLabel>
        <Panel>
          {ROLES.map((r) => <ListRow key={r} title={info[r].label} subtitle={<Text style={s.desc}>{info[r].desc}</Text>} />)}
        </Panel>
        <Text style={s.foot}>{t('team.driversNote', 'Drivers aren’t office staff. Add and remove them on the Fleet tab.')}</Text>
      </>
    );

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: GUTTER, paddingBottom: insets.bottom + 60 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        showsVerticalScrollIndicator={false}
      >
        <BackBar label={t('team.back', 'Business')} />
        <PageHeader
          title={t('team.title', 'Office team')}
          subtitle={t('team.subtitle', 'Who works the business with you, and what each can do')}
          right={isOwner ? <IconButton icon={UserPlus} label={t('team.invite', 'Invite someone')} onPress={() => setInviteOpen(true)} /> : undefined}
        />
        {body}
      </ScrollView>

      <InviteSheet
        visible={inviteOpen}
        onClose={() => setInviteOpen(false)}
        info={info}
        onDone={(inv) => { setInviteOpen(false); afterInvite(inv); load(); }}
      />
      <RoleSheet
        member={roleFor}
        info={info}
        onClose={() => setRoleFor(null)}
        onRemove={(m) => remove(m)}
        onSaved={(m, r) => { setRoleFor(null); toast.success(t('team.roleChanged', { name: m.full_name, role: info[r].label, defaultValue: '{{name}} is now {{role}}.' })); load(); }}
      />
    </Screen>
  );
}

function RolePicker({ value, onChange, info }: { value: StaffRole; onChange: (r: StaffRole) => void; info: Record<StaffRole, { label: string; desc: string }> }) {
  return (
    <View style={{ gap: 8 }}>
      {ROLES.map((r) => {
        const on = r === value;
        return (
          <Pressable
            key={r}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            onPress={() => { Haptics.selectionAsync(); onChange(r); }}
            style={[s.roleOpt, on && s.roleOptOn]}
          >
            <View style={{ flex: 1 }}>
              <Text style={[s.roleOptLabel, on && { color: colors.accent }]}>{info[r].label}</Text>
              <Text style={s.desc}>{info[r].desc}</Text>
            </View>
            {on ? <Check size={18} color={colors.accent} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

function InviteSheet({ visible, onClose, onDone, info }: {
  visible: boolean; onClose: () => void; info: Record<StaffRole, { label: string; desc: string }>;
  onDone: (inv: TeamInvite & { email_sent: boolean; invite_url?: string }) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<StaffRole>('dispatcher');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (visible) { setName(''); setEmail(''); setRole('dispatcher'); setErr(null); setSaving(false); } }, [visible]);

  const send = async () => {
    if (!name.trim()) return setErr(t('team.needName', 'Enter their name.'));
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setErr(t('team.needEmail', 'Enter their work email. The invite goes there.'));
    setSaving(true); setErr(null);
    try { onDone(await inviteTeamMember({ full_name: name.trim(), email: email.trim(), role })); }
    catch (e) { setErr(apiError(e, t('team.inviteFailed', 'Couldn’t send the invite. Try again.'))); }
    finally { setSaving(false); }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('team.invite', 'Invite someone')}
      footer={<Button label={t('team.sendInvite', 'Send invite')} icon={UserPlus} onPress={send} loading={saving} />}
    >
      {err ? <Notice tone="error">{err}</Notice> : null}
      <Field label={t('team.name', 'Name')} value={name} onChangeText={setName} autoCapitalize="words" />
      <Field label={t('team.email', 'Email')} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
      <Text style={s.pickLabel}>{t('team.role', 'Role')}</Text>
      <RolePicker value={role} onChange={setRole} info={info} />
    </Sheet>
  );
}

function RoleSheet({ member, onClose, onSaved, onRemove, info }: {
  member: TeamMember | null; onClose: () => void; onSaved: (m: TeamMember, r: StaffRole) => void;
  onRemove: (m: TeamMember) => void; info: Record<StaffRole, { label: string; desc: string }>;
}) {
  const { t } = useTranslation();
  const [role, setRole] = useState<StaffRole>('dispatcher');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (member) { setRole(member.role); setErr(null); setSaving(false); } }, [member]);
  if (!member) return null;

  const save = async () => {
    if (role === member.role) { onClose(); return; }
    setSaving(true); setErr(null);
    try { await changeTeamRole(member.user_id, role); onSaved(member, role); }
    catch (e) { setErr(apiError(e, t('team.roleFailed', 'Couldn’t change the role. Try again.'))); }
    finally { setSaving(false); }
  };

  return (
    <Sheet
      visible
      onClose={onClose}
      eyebrow={member.email}
      title={member.full_name}
      footer={<Button label={t('common.save', 'Save')} onPress={save} loading={saving} />}
    >
      {err ? <Notice tone="error">{err}</Notice> : null}
      <RolePicker value={role} onChange={setRole} info={info} />
      <Button label={t('team.removeFromTeam', 'Remove from the team')} variant="danger" onPress={() => onRemove(member)} style={{ marginTop: 18 }} />
    </Sheet>
  );
}

const s = StyleSheet.create({
  role: { fontSize: 14, color: colors.textSecondary },
  desc: { fontSize: 13.5, color: colors.textMuted, lineHeight: 18 },
  mailTile: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, borderWidth: 0.5, borderColor: colors.border },
  roleOpt: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: colors.border },
  roleOptOn: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  roleOptLabel: { fontSize: 15.5, color: colors.textPrimary, marginBottom: 2 },
  pickLabel: { fontSize: 13, color: colors.textSecondary, marginBottom: 8, marginTop: 4 },
  foot: { fontSize: 13, color: colors.textTertiary, marginTop: 10, paddingHorizontal: 4, lineHeight: 17 },
});
