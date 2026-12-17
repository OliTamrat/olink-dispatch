import React, { useEffect, useState } from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import * as Haptics from 'expo-haptics';
import { ArrowDown, ArrowUp, Trash2, Clock } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import Text from './AppText';
import { colors, fonts } from '../constants/theme';
import { Sheet, FormSection, Field, Chips, Button, Notice, Panel, SectionLabel, InfoRow } from './ui';
import { money } from '../lib/format';
import {
  editLoad, cancelLoad, setLoadStatus, setLoadStops, setStopTimes, setLoadCharges, apiError,
  type LoadEdit, type LoadStopInput,
} from '../services/operator';
import type { Load, LoadStop, LumperPayer, StopKind } from '../types';

/**
 * Changing a load after it is booked: edit, stops, times at a stop, charges,
 * the step it is on, and cancel. The server checks every field again and
 * returns the whole load after each change; these sheets only catch the
 * obvious mistakes first and show the server's own sentence when it says no.
 *
 * Appointment times are wall-clock times as typed. Arrival and departure are
 * real moments: typed in this phone's time and sent as UTC.
 */

/** Roles the server lets edit, re-stop, cancel and reopen a load. */
export const LOAD_EDITORS = ['owner', 'dispatcher'];
/** Roles that may move the step and record times at a stop. */
export const DESK_ROLES = ['owner', 'dispatcher', 'driver_manager'];
/** Roles that may set detention, lumper and TONU. */
export const CHARGE_ROLES = ['owner', 'dispatcher', 'accountant'];

export const STEPS = ['offered', 'booked', 'dispatched', 'at_pickup', 'picked_up', 'in_transit', 'at_delivery', 'delivered'];

const clean = (v: string) => (v.trim() ? v.trim() : null);
const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(/[$,\s]/g, '')));
const badNum = (v: string) => v.trim() !== '' && !Number.isFinite(Number(v.replace(/[$,\s]/g, '')));
const pad = (n: number) => String(n).padStart(2, '0');

/** "2027-01-15T08:00:00" → "2027-01-15 08:00" (wall time, as typed). */
const wallIn = (iso?: string | null) => (iso ? iso.slice(0, 16).replace('T', ' ') : '');
/** "2027-01-15 08:00" → "2027-01-15T08:00", or null; undefined when it can't be read. */
function wallOut(v: string): string | null | undefined {
  const x = v.trim();
  if (!x) return null;
  const m = x.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?$/);
  if (!m) return undefined;
  return `${m[1]}-${m[2]}-${m[3]}T${pad(Number(m[4] ?? 0))}:${m[5] ?? '00'}`;
}
/** A UTC moment from the server → this phone's clock, as "YYYY-MM-DD HH:MM". */
function momentIn(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(/Z$|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
/** Typed in this phone's time → UTC ISO; undefined when it can't be read. */
function momentOut(v: string): string | null | undefined {
  const w = wallOut(v);
  if (w == null) return w;
  const d = new Date(w);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

export function fmtWall(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
export function fmtMoment(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso.endsWith('Z') ? iso : `${iso}Z`);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function useHours() {
  const { t } = useTranslation();
  return (h: number) => {
    const whole = Math.floor(h);
    const mins = Math.round((h - whole) * 60);
    if (whole === 0) return t('loadManage.min', { m: mins, defaultValue: '{{m}} min' });
    return mins
      ? t('loadManage.hMin', { h: whole, m: mins, defaultValue: '{{h}} h {{m}} min' })
      : t('loadManage.h', { h: whole, defaultValue: '{{h}} h' });
  };
}

export function usePayerLabel() {
  const { t } = useTranslation();
  return (p: LumperPayer) => ({
    driver: t('loadManage.payerDriver', 'the driver'),
    carrier: t('loadManage.payerCarrier', 'the company'),
    broker: t('loadManage.payerBroker', 'the broker'),
    shipper: t('loadManage.payerShipper', 'the shipper or receiver'),
  })[p];
}

export function useStepLabel() {
  const { t } = useTranslation();
  return (s: string) => ({
    offered: t('loadManage.step.offered', 'Offered'),
    booked: t('v5more.load.step.booked', 'Booked'),
    dispatched: t('v5more.load.step.dispatched', 'Dispatched'),
    at_pickup: t('v5more.load.step.at_pickup', 'At pickup'),
    picked_up: t('v5more.load.step.picked_up', 'Loaded'),
    in_transit: t('v5more.load.step.in_transit', 'In transit'),
    at_delivery: t('v5more.load.step.at_delivery', 'At delivery'),
    delivered: t('v5more.load.step.delivered', 'Delivered'),
    cancelled: t('loadManage.cancelled', 'Cancelled'),
  } as Record<string, string>)[s] ?? s;
}

function Footer({ saving, onSave, onCancel, label, danger }: {
  saving: boolean; onSave: () => void; onCancel: () => void; label: string; danger?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <Button label={t('common.cancel', 'Cancel')} variant="secondary" onPress={onCancel} style={{ flex: 1 }} />
      <Button label={label} variant={danger ? 'danger' : 'primary'} onPress={onSave} loading={saving} style={{ flex: 1.4 }} />
    </View>
  );
}

function Hint({ children }: { children: React.ReactNode }) {
  return <Text style={s.hint}>{children}</Text>;
}

/* ───────────────────────── Stops and charges on the load screen ───────────────────────── */

export function StopsCard({ load, canDesk, canEdit, onEdit, onTimes }: {
  load: Load; canDesk: boolean; canEdit: boolean; onEdit: () => void; onTimes: (s: LoadStop) => void;
}) {
  const { t } = useTranslation();
  const hours = useHours();
  const stops = load.stops ?? [];
  const per = new Map((load.charges?.detention.per_stop ?? []).map((p) => [p.stop_id, p]));
  const cancelled = load.status === 'cancelled';
  return (
    <>
      <SectionLabel action={canEdit && !cancelled ? t('loadManage.editStops', 'Edit stops') : undefined} onAction={onEdit}>
        {t('loadManage.stopsN', { n: stops.length, defaultValue: 'Stops · {{n}}' })}
      </SectionLabel>
      <Panel>
        <View style={s.stops}>
          {stops.map((st, i) => {
            const done = !!st.departed_at;
            const time = per.get(st.id);
            const last = i === stops.length - 1;
            return (
              <View key={st.id} style={[s.stop, !last && s.stopGap]}>
                {!last ? <View style={[s.stopLine, done && { backgroundColor: colors.success }]} /> : null}
                <View style={[s.stopNum, done && s.stopNumDone]}>
                  <Text style={[s.stopNumText, done && { color: colors.success }]}>{i + 1}</Text>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.stopKind}>
                    {st.kind === 'pickup' ? t('v5more.load.pickup', 'Pickup') : t('v5more.load.delivery', 'Delivery')}
                    {st.reference ? ` · ${t('v5more.load.ref', { n: st.reference, defaultValue: 'Ref {{n}}' })}` : ''}
                  </Text>
                  <Text style={s.stopCity} numberOfLines={2}>{st.location}</Text>
                  {st.appt_start ? (
                    <Text style={s.stopSub}>{fmtWall(st.appt_start)}{st.appt_end ? ` – ${fmtWall(st.appt_end)}` : ''}</Text>
                  ) : null}
                  {st.arrived_at || st.departed_at ? (
                    <Text style={s.stopSub}>
                      {st.arrived_at ? t('loadManage.arrivedAt', { when: fmtMoment(st.arrived_at), defaultValue: 'Arrived {{when}}' }) : ''}
                      {st.departed_at ? ` · ${t('loadManage.leftAt', { when: fmtMoment(st.departed_at), defaultValue: 'Left {{when}}' })}` : ''}
                      {time ? ` · ${hours(time.hours_on_site)}` : ''}
                    </Text>
                  ) : null}
                  {time && time.billable_hours > 0 ? (
                    <Text style={[s.stopSub, { color: colors.warning }]}>
                      {t('loadManage.pastFree', { h: hours(time.billable_hours), defaultValue: '{{h}} past free time' })}
                    </Text>
                  ) : null}
                  {st.notes ? <Text style={s.stopAddr}>{st.notes}</Text> : null}
                </View>
                {canDesk && !cancelled ? (
                  <Pressable accessibilityRole="button" hitSlop={10} onPress={() => onTimes(st)} style={s.timesBtn}
                    accessibilityLabel={t('loadManage.timesAt', { n: i + 1, defaultValue: 'Times at stop {{n}}' })}>
                    <Clock size={14} color={colors.accent} />
                    <Text style={s.timesText}>{t('loadManage.times', 'Times')}</Text>
                  </Pressable>
                ) : null}
              </View>
            );
          })}
        </View>
      </Panel>
    </>
  );
}

export function ChargesCard({ load, canCharge, onEdit }: { load: Load; canCharge: boolean; onEdit: () => void }) {
  const { t } = useTranslation();
  const hours = useHours();
  const payer = usePayerLabel();
  const c = load.charges;
  if (!c) return null;
  const det = c.detention;
  const cancelled = load.status === 'cancelled';
  const detSub = det.rate == null
    ? t('loadManage.noHourly', 'No hourly rate set')
    : det.typed_in
      ? t('loadManage.typedIn', { amt: money(det.computed_amount, { cents: true }), defaultValue: 'Typed in. From the times: {{amt}}' })
      : t('loadManage.detRule', {
        rate: money(det.rate, { cents: true }), free: det.free_hours, h: hours(det.billable_hours),
        defaultValue: '{{rate}}/h after {{free}} h free · {{h}} billable',
      });
  return (
    <>
      <SectionLabel action={canCharge ? t('loadManage.editCharges', 'Edit charges') : undefined} onAction={onEdit}>
        {t('loadManage.charges', 'Charges')}
      </SectionLabel>
      <Panel>
        {cancelled ? (
          <InfoRow label={t('loadManage.tonu', 'Truck order not used')} value={c.tonu_amount != null ? money(c.tonu_amount, { cents: true }) : '—'} />
        ) : (
          <>
            <InfoRow label={t('loadManage.linehaul', 'Linehaul')} value={c.linehaul != null ? money(c.linehaul, { cents: true }) : '—'} />
            <View style={s.chargeRow}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.chargeLabel}>{t('loadManage.detention', 'Detention')}</Text>
                <Text style={s.chargeSub}>{detSub}</Text>
              </View>
              <Text style={s.chargeValue}>{det.amount != null ? money(det.amount, { cents: true }) : '—'}</Text>
            </View>
            <View style={s.chargeRow}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.chargeLabel}>{t('loadManage.lumper', 'Lumper')}</Text>
                {c.lumper_paid_by ? (
                  <Text style={s.chargeSub}>
                    {c.lumper_billable > 0
                      ? t('loadManage.paidByBilled', { who: payer(c.lumper_paid_by), defaultValue: 'Paid by {{who}} · billed to the broker' })
                      : t('loadManage.paidBy', { who: payer(c.lumper_paid_by), defaultValue: 'Paid by {{who}}' })}
                  </Text>
                ) : null}
              </View>
              <Text style={s.chargeValue}>{c.lumper_amount != null ? money(c.lumper_amount, { cents: true }) : '—'}</Text>
            </View>
          </>
        )}
        <View style={s.chargeRow}>
          <Text style={[s.chargeLabel, { flex: 1, color: colors.textPrimary, fontWeight: '700' }]}>{t('loadManage.totalToBill', 'Total to bill')}</Text>
          <Text style={s.total}>{money(c.total_billable, { cents: true })}</Text>
        </View>
      </Panel>
    </>
  );
}

/* ───────────────────────── Edit ───────────────────────── */

type EditDraft = Record<
  'load_number' | 'broker_name' | 'broker_email' | 'pickup_location' | 'pickup_time' | 'delivery_location' |
  'delivery_time' | 'rate' | 'miles' | 'weight_lbs' | 'commodity' | 'temperature_f' | 'pickup_number' |
  'delivery_number' | 'driver_instructions' | 'special_requirements', string>;

function draftOf(l: Load): EditDraft {
  const v = (x: string | number | null | undefined) => (x == null ? '' : String(x));
  return {
    load_number: v(l.load_number), broker_name: v(l.broker_name), broker_email: v(l.broker_email),
    pickup_location: v(l.pickup_location), pickup_time: wallIn(l.pickup_time),
    delivery_location: v(l.delivery_location), delivery_time: wallIn(l.delivery_time),
    rate: v(l.rate), miles: v(l.miles), weight_lbs: v(l.weight_lbs), commodity: v(l.commodity),
    temperature_f: v(l.temperature_f), pickup_number: v(l.pickup_number), delivery_number: v(l.delivery_number),
    driver_instructions: v(l.driver_instructions), special_requirements: v(l.special_requirements),
  };
}

export function EditLoadSheet({ visible, onClose, load, onSaved }: {
  visible: boolean; onClose: () => void; load: Load; onSaved: (l: Load) => void;
}) {
  const { t } = useTranslation();
  const [f, setF] = useState<EditDraft>(() => draftOf(load));
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (visible) { setF(draftOf(load)); setErr(null); setSaving(false); } }, [visible, load]);
  const set = (k: keyof EditDraft) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  const many = (load.stops ?? []).filter((x) => !x.derived).length > 2;

  const save = async () => {
    if (!f.pickup_location.trim() || !f.delivery_location.trim()) return setErr(t('loadManage.needEnds', 'Pickup and delivery are both needed.'));
    const pt = wallOut(f.pickup_time);
    const dt = wallOut(f.delivery_time);
    if (pt === undefined || dt === undefined) return setErr(t('loadManage.badTime', 'Write times as year-month-day and hour, like 2027-01-15 08:00.'));
    if ([f.rate, f.miles, f.weight_lbs, f.temperature_f].some(badNum)) return setErr(t('loadManage.badNumber', 'Use numbers only for rate, miles, weight and temperature.'));
    const was = draftOf(load);
    const body: LoadEdit = {};
    const ch = (k: keyof EditDraft) => f[k] !== was[k];
    if (ch('load_number')) body.load_number = clean(f.load_number);
    if (ch('broker_name')) body.broker_name = clean(f.broker_name);
    if (ch('broker_email')) body.broker_email = clean(f.broker_email);
    if (ch('pickup_location')) body.pickup_location = f.pickup_location.trim();
    if (ch('pickup_time')) body.pickup_time = pt;
    if (ch('delivery_location')) body.delivery_location = f.delivery_location.trim();
    if (ch('delivery_time')) body.delivery_time = dt;
    if (ch('rate')) body.rate = num(f.rate);
    if (ch('miles')) body.miles = num(f.miles);
    if (ch('weight_lbs')) body.weight_lbs = num(f.weight_lbs);
    if (ch('commodity')) body.commodity = clean(f.commodity);
    if (ch('temperature_f')) body.temperature_f = num(f.temperature_f);
    if (ch('pickup_number')) body.pickup_number = clean(f.pickup_number);
    if (ch('delivery_number')) body.delivery_number = clean(f.delivery_number);
    if (ch('driver_instructions')) body.driver_instructions = clean(f.driver_instructions);
    if (ch('special_requirements')) body.special_requirements = clean(f.special_requirements);
    if (Object.keys(body).length === 0) return onClose();
    setSaving(true); setErr(null);
    try {
      onSaved(await editLoad(load.id, body));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      setErr(apiError(e, t('loadManage.saveLoadFailed', 'Could not save the load. Try again.')));
    } finally { setSaving(false); }
  };

  return (
    <Sheet visible={visible} onClose={onClose} eyebrow={load.load_number || undefined} title={t('loadManage.editLoad', 'Edit load')}
      footer={<Footer saving={saving} onSave={save} onCancel={onClose} label={t('loadManage.saveChanges', 'Save changes')} />}>
      {err ? <Notice tone="error">{err}</Notice> : null}
      {many ? <Hint>{t('loadManage.manyStops', 'This load has more than two stops. Pickup here is the first pickup and delivery is the last drop; change the others under Edit stops.')}</Hint> : null}
      <FormSection title={t('loadManage.route', 'Route')} />
      <Field label={t('v5more.load.pickup', 'Pickup')} value={f.pickup_location} onChangeText={set('pickup_location')} />
      <Field label={t('loadManage.pickupTime', 'Pickup time')} value={f.pickup_time} onChangeText={set('pickup_time')} placeholder="2027-01-15 08:00" autoCapitalize="none" />
      <Field label={t('v5more.load.pickupNo', 'Pickup #')} value={f.pickup_number} onChangeText={set('pickup_number')} autoCapitalize="characters" />
      <Field label={t('v5more.load.delivery', 'Delivery')} value={f.delivery_location} onChangeText={set('delivery_location')} />
      <Field label={t('loadManage.deliveryTime', 'Delivery time')} value={f.delivery_time} onChangeText={set('delivery_time')} placeholder="2027-01-16 14:00" autoCapitalize="none" />
      <Field label={t('v5more.load.deliveryNo', 'Delivery #')} value={f.delivery_number} onChangeText={set('delivery_number')} autoCapitalize="characters" />
      <FormSection title={t('loadManage.freight', 'Freight and pay')} />
      <Field label={t('v5more.load.rate', 'Rate')} prefix="$" value={f.rate} onChangeText={set('rate')} keyboardType="decimal-pad" />
      <Field label={t('v5more.load.miles', 'Miles')} value={f.miles} onChangeText={set('miles')} keyboardType="number-pad" />
      <Field label={t('v5more.load.weight', 'Weight')} value={f.weight_lbs} onChangeText={set('weight_lbs')} keyboardType="number-pad" placeholder="lbs" />
      <Field label={t('v5more.load.commodity', 'Commodity')} value={f.commodity} onChangeText={set('commodity')} />
      {load.equipment_type === 'reefer' ? (
        <Field label={t('loadManage.temp', 'Temperature (°F)')} value={f.temperature_f} onChangeText={set('temperature_f')} keyboardType="numbers-and-punctuation" />
      ) : null}
      <FormSection title={t('v5more.load.broker', 'Broker')} />
      <Field label={t('loadManage.loadNumber', 'Load number')} value={f.load_number} onChangeText={set('load_number')} autoCapitalize="characters" />
      <Field label={t('v5more.load.broker', 'Broker')} value={f.broker_name} onChangeText={set('broker_name')} />
      <Field label={t('v5more.load.brokerEmail', 'Broker email')} value={f.broker_email} onChangeText={set('broker_email')} keyboardType="email-address" autoCapitalize="none" />
      <FormSection title={t('loadManage.notes', 'Notes')} />
      <Field label={t('v5more.load.instructions', 'Driver instructions')} value={f.driver_instructions} onChangeText={set('driver_instructions')} multiline />
      <Field label={t('v5more.load.requirements', 'Special requirements')} value={f.special_requirements} onChangeText={set('special_requirements')} multiline />
    </Sheet>
  );
}

/* ───────────────────────── Stops ───────────────────────── */

type StopDraft = {
  key: string; id: string | null; kind: StopKind; location: string; appt_start: string; appt_end: string;
  reference: string; contact_phone: string; notes: string;
};
let draftKey = 0;
function stopDraft(st?: LoadStop, kind: StopKind = 'delivery'): StopDraft {
  draftKey += 1;
  return {
    key: `s${draftKey}`, id: st && !st.derived ? st.id : null, kind: st?.kind ?? kind, location: st?.location ?? '',
    appt_start: wallIn(st?.appt_start), appt_end: wallIn(st?.appt_end), reference: st?.reference ?? '',
    contact_phone: st?.contact_phone ?? '', notes: st?.notes ?? '',
  };
}

export function StopsSheet({ visible, onClose, load, onSaved }: {
  visible: boolean; onClose: () => void; load: Load; onSaved: (l: Load) => void;
}) {
  const { t } = useTranslation();
  const [rows, setRows] = useState<StopDraft[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (visible) { setRows((load.stops ?? []).map((x) => stopDraft(x))); setErr(null); setSaving(false); }
  }, [visible, load]);

  const upd = (key: string, patch: Partial<StopDraft>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const move = (i: number, by: number) => setRows((rs) => {
    const j = i + by;
    if (j < 0 || j >= rs.length) return rs;
    const next = [...rs];
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  });
  const add = (kind: StopKind) => setRows((rs) => {
    if (kind === 'pickup') {
      const at = rs.map((r) => r.kind).lastIndexOf('pickup') + 1;
      return [...rs.slice(0, at), stopDraft(undefined, 'pickup'), ...rs.slice(at)];
    }
    return [...rs, stopDraft(undefined, 'delivery')];
  });

  const save = async () => {
    if (rows.length < 2) return setErr(t('loadManage.needTwo', 'A load needs at least a pickup and a delivery.'));
    if (rows[0].kind !== 'pickup') return setErr(t('loadManage.firstPickup', 'The first stop has to be a pickup.'));
    if (rows[rows.length - 1].kind !== 'delivery') return setErr(t('loadManage.lastDelivery', 'The last stop has to be a delivery.'));
    const empty = rows.findIndex((r) => !r.location.trim());
    if (empty >= 0) return setErr(t('loadManage.needAddress', { n: empty + 1, defaultValue: 'Stop {{n}} needs an address.' }));
    const body: LoadStopInput[] = [];
    for (const r of rows) {
      const a = wallOut(r.appt_start);
      const b = wallOut(r.appt_end);
      if (a === undefined || b === undefined) return setErr(t('loadManage.badTime', 'Write times as year-month-day and hour, like 2027-01-15 08:00.'));
      body.push({
        id: r.id, kind: r.kind, location: r.location.trim(), appt_start: a, appt_end: b,
        reference: clean(r.reference), contact_phone: clean(r.contact_phone), notes: clean(r.notes),
      });
    }
    setSaving(true); setErr(null);
    try {
      onSaved(await setLoadStops(load.id, body));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      setErr(apiError(e, t('loadManage.saveStopsFailed', 'Could not save the stops. Try again.')));
    } finally { setSaving(false); }
  };

  return (
    <Sheet visible={visible} onClose={onClose} eyebrow={load.load_number || undefined} title={t('loadManage.editStops', 'Edit stops')}
      footer={<Footer saving={saving} onSave={save} onCancel={onClose} label={t('loadManage.saveStops', 'Save stops')} />}>
      {err ? <Notice tone="error">{err}</Notice> : null}
      <Hint>{t('loadManage.stopsHint', 'In the order the truck will run them. The first is a pickup and the last is a delivery.')}</Hint>
      {rows.map((r, i) => (
        <View key={r.key} style={s.stopEdit}>
          <View style={s.stopEditHead}>
            <Text style={s.stopEditTitle}>{t('loadManage.stopN', { n: i + 1, defaultValue: 'Stop {{n}}' })}</Text>
            <View style={{ flexDirection: 'row', gap: 4 }}>
              <IconBtn label={t('loadManage.moveUp', 'Move up')} disabled={i === 0} onPress={() => move(i, -1)}><ArrowUp size={16} color={colors.textMuted} /></IconBtn>
              <IconBtn label={t('loadManage.moveDown', 'Move down')} disabled={i === rows.length - 1} onPress={() => move(i, 1)}><ArrowDown size={16} color={colors.textMuted} /></IconBtn>
              <IconBtn label={t('loadManage.removeStop', 'Remove stop')} disabled={rows.length <= 2} onPress={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}><Trash2 size={16} color={colors.error} /></IconBtn>
            </View>
          </View>
          <Chips
            options={[{ key: 'pickup' as StopKind, label: t('v5more.load.pickup', 'Pickup') }, { key: 'delivery' as StopKind, label: t('v5more.load.delivery', 'Delivery') }]}
            value={r.kind}
            onChange={(k) => upd(r.key, { kind: k })}
          />
          <View style={{ height: 10 }} />
          <Field label={t('loadManage.address', 'Address')} value={r.location} onChangeText={(v) => upd(r.key, { location: v })} placeholder={t('loadManage.addressPh', 'Street, city, state')} />
          <Field label={t('loadManage.apptFrom', 'Appointment from')} value={r.appt_start} onChangeText={(v) => upd(r.key, { appt_start: v })} placeholder="2027-01-15 08:00" autoCapitalize="none" />
          <Field label={t('loadManage.apptTo', 'Appointment to (leave empty for a set time)')} value={r.appt_end} onChangeText={(v) => upd(r.key, { appt_end: v })} placeholder="2027-01-15 12:00" autoCapitalize="none" />
          <Field label={r.kind === 'pickup' ? t('v5more.load.pickupNo', 'Pickup #') : t('v5more.load.deliveryNo', 'Delivery #')} value={r.reference} onChangeText={(v) => upd(r.key, { reference: v })} autoCapitalize="characters" />
          <Field label={t('loadManage.dockPhone', 'Dock phone')} value={r.contact_phone} onChangeText={(v) => upd(r.key, { contact_phone: v })} keyboardType="phone-pad" />
          <Field label={t('loadManage.stopNotes', 'Notes for this stop')} value={r.notes} onChangeText={(v) => upd(r.key, { notes: v })} />
        </View>
      ))}
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 6, marginBottom: 6 }}>
        <Button label={t('loadManage.addPickup', 'Add pickup')} variant="secondary" onPress={() => add('pickup')} style={{ flex: 1 }} />
        <Button label={t('loadManage.addDelivery', 'Add delivery')} variant="secondary" onPress={() => add('delivery')} style={{ flex: 1 }} />
      </View>
    </Sheet>
  );
}

function IconBtn({ label, disabled, onPress, children }: { label: string; disabled?: boolean; onPress: () => void; children: React.ReactNode }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled}
      hitSlop={6} onPress={() => { Haptics.selectionAsync(); onPress(); }} style={[s.iconBtn, disabled && { opacity: 0.3 }]}>
      {children}
    </Pressable>
  );
}

/* ───────────────────────── Times at a stop ───────────────────────── */

export function StopTimesSheet({ visible, onClose, load, stop, onSaved }: {
  visible: boolean; onClose: () => void; load: Load; stop: LoadStop | null; onSaved: (l: Load) => void;
}) {
  const { t } = useTranslation();
  const [arrived, setArrived] = useState('');
  const [left, setLeft] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (visible && stop) { setArrived(momentIn(stop.arrived_at)); setLeft(momentIn(stop.departed_at)); setErr(null); setSaving(false); }
  }, [visible, stop]);
  if (!stop) return null;
  const now = () => momentIn(new Date().toISOString());

  const save = async () => {
    const a = momentOut(arrived);
    const d = momentOut(left);
    if (a === undefined || d === undefined) return setErr(t('loadManage.badTime', 'Write times as year-month-day and hour, like 2027-01-15 08:00.'));
    if (d && !a) return setErr(t('loadManage.arriveFirst', 'Add the arrival time before the time they left.'));
    if (a && d && d < a) return setErr(t('loadManage.leftBefore', 'They can’t leave before they arrived.'));
    setSaving(true); setErr(null);
    try {
      onSaved(await setStopTimes(load.id, stop.id, { arrived_at: a, departed_at: d }));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      setErr(apiError(e, t('loadManage.saveTimesFailed', 'Could not save the times. Try again.')));
    } finally { setSaving(false); }
  };

  return (
    <Sheet visible={visible} onClose={onClose} eyebrow={stop.location}
      title={stop.kind === 'pickup' ? t('loadManage.timesPickup', 'Times at pickup') : t('loadManage.timesDelivery', 'Times at delivery')}
      footer={<Footer saving={saving} onSave={save} onCancel={onClose} label={t('loadManage.saveTimes', 'Save times')} />}>
      {err ? <Notice tone="error">{err}</Notice> : null}
      <Hint>{t('loadManage.timesHint', 'In your own time. Detention is worked out from these two times.')}</Hint>
      <View style={s.nowRow}>
        <Field label={t('loadManage.arrived', 'Arrived')} value={arrived} onChangeText={setArrived} placeholder="2026-12-13 08:00" autoCapitalize="none" style={{ flex: 1 }} />
        <Button label={t('loadManage.now', 'Now')} variant="secondary" onPress={() => setArrived(now())} style={s.nowBtn} />
      </View>
      <View style={s.nowRow}>
        <Field label={t('loadManage.left', 'Left')} value={left} onChangeText={setLeft} placeholder="2026-12-13 10:30" autoCapitalize="none" style={{ flex: 1 }} />
        <Button label={t('loadManage.now', 'Now')} variant="secondary" onPress={() => setLeft(now())} style={s.nowBtn} />
      </View>
    </Sheet>
  );
}

/* ───────────────────────── Charges ───────────────────────── */

const PAYERS: LumperPayer[] = ['driver', 'carrier', 'broker', 'shipper'];

export function ChargesSheet({ visible, onClose, load, onSaved }: {
  visible: boolean; onClose: () => void; load: Load; onSaved: (l: Load) => void;
}) {
  const { t } = useTranslation();
  const payer = usePayerLabel();
  const c = load.charges;
  const cancelled = load.status === 'cancelled';
  const [rate, setRate] = useState('');
  const [free, setFree] = useState('');
  const [typed, setTyped] = useState('');
  const [lumper, setLumper] = useState('');
  const [paidBy, setPaidBy] = useState<LumperPayer | 'none'>('none');
  const [tonu, setTonu] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!visible) return;
    setRate(c?.detention.rate != null ? String(c.detention.rate) : '');
    setFree(c && !c.detention.free_hours_default ? String(c.detention.free_hours) : '');
    setTyped(c?.detention.typed_in && c.detention.amount != null ? String(c.detention.amount) : '');
    setLumper(c?.lumper_amount != null ? String(c.lumper_amount) : '');
    setPaidBy(c?.lumper_paid_by ?? 'none');
    setTonu(c?.tonu_amount != null ? String(c.tonu_amount) : '');
    setErr(null); setSaving(false);
  }, [visible, c]);

  const save = async () => {
    if ([rate, free, typed, lumper, tonu].some(badNum)) return setErr(t('loadManage.badMoney', 'Use numbers only, like 75 or 75.50.'));
    if (lumper.trim() && paidBy === 'none') return setErr(t('loadManage.needPayer', 'Say who paid the lumper.'));
    setSaving(true); setErr(null);
    try {
      const body = cancelled
        ? { tonu_amount: num(tonu) }
        : {
          detention_rate: num(rate), detention_free_hours: num(free), detention_amount: num(typed),
          lumper_amount: num(lumper), lumper_paid_by: paidBy === 'none' ? null : paidBy,
        };
      onSaved(await setLoadCharges(load.id, body));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      setErr(apiError(e, t('loadManage.saveChargesFailed', 'Could not save the charges. Try again.')));
    } finally { setSaving(false); }
  };

  return (
    <Sheet visible={visible} onClose={onClose} eyebrow={load.load_number || undefined} title={t('loadManage.editCharges', 'Edit charges')}
      footer={<Footer saving={saving} onSave={save} onCancel={onClose} label={t('loadManage.saveCharges', 'Save charges')} />}>
      {err ? <Notice tone="error">{err}</Notice> : null}
      {cancelled ? (
        <>
          <Hint>{t('loadManage.tonuHint', 'What the broker pays for cancelling after the truck was sent.')}</Hint>
          <Field label={t('loadManage.tonuFee', 'Truck order not used fee')} prefix="$" value={tonu} onChangeText={setTonu} keyboardType="decimal-pad" />
        </>
      ) : (
        <>
          <Hint>{t('loadManage.chargesHint', 'Billed to the broker on top of the linehaul.')}</Hint>
          <FormSection title={t('loadManage.detention', 'Detention')} />
          <Field label={t('loadManage.ratePerHour', 'Rate per hour')} prefix="$" value={rate} onChangeText={setRate} keyboardType="decimal-pad" />
          <Field label={t('loadManage.freeHours', 'Free hours (2 if left empty)')} value={free} onChangeText={setFree} keyboardType="decimal-pad" placeholder="2" />
          <Field label={t('loadManage.agreedTotal', 'Agreed total')} prefix="$" value={typed} onChangeText={setTyped} keyboardType="decimal-pad" />
          <Hint>
            {c?.detention.computed_amount != null
              ? t('loadManage.useTimes', { amt: money(c.detention.computed_amount, { cents: true }), defaultValue: 'Leave the total empty to use the times: {{amt}}' })
              : t('loadManage.useTimesNone', 'Leave the total empty to work it out from the times at each stop.')}
          </Hint>
          <FormSection title={t('loadManage.lumper', 'Lumper')} />
          <Field label={t('loadManage.amount', 'Amount')} prefix="$" value={lumper} onChangeText={setLumper} keyboardType="decimal-pad" />
          <Text style={s.pickLabel}>{t('loadManage.whoPaid', 'Who paid it')}</Text>
          <Chips
            options={[{ key: 'none' as const, label: '—' }, ...PAYERS.map((p) => ({ key: p, label: payer(p) }))]}
            value={paidBy}
            onChange={setPaidBy}
          />
          <Hint>{t('loadManage.payerHint', 'If the driver or the company paid it, it is billed to the broker.')}</Hint>
        </>
      )}
    </Sheet>
  );
}

/* ───────────────────────── Step ───────────────────────── */

export function StepSheet({ visible, onClose, load, onSaved }: {
  visible: boolean; onClose: () => void; load: Load; onSaved: (l: Load) => void;
}) {
  const { t } = useTranslation();
  const label = useStepLabel();
  const [step, setStep] = useState(load.status);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (visible) { setStep(load.status); setErr(null); setSaving(false); } }, [visible, load.status]);
  const needsDriver = !load.driver_id && STEPS.indexOf(step) >= STEPS.indexOf('dispatched');

  const save = async () => {
    if (step === load.status) return onClose();
    if (needsDriver) return setErr(t('loadManage.needDriver', 'Give the load a driver first.'));
    setSaving(true); setErr(null);
    try {
      onSaved(await setLoadStatus(load.id, step));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      setErr(apiError(e, t('loadManage.stepFailed', 'Could not change the step. Try again.')));
    } finally { setSaving(false); }
  };

  return (
    <Sheet visible={visible} onClose={onClose} eyebrow={load.load_number || undefined} title={t('loadManage.changeStep', 'Change step')}
      footer={<Footer saving={saving} onSave={save} onCancel={onClose} label={t('loadManage.saveStep', 'Save step')} />}>
      {err ? <Notice tone="error">{err}</Notice> : null}
      <Hint>{t('loadManage.stepHint', 'For when the driver can’t tap it in the app. Moving forward records the time at the stop; going back never erases a time.')}</Hint>
      <Panel>
        {STEPS.map((k) => (
          <Pressable key={k} accessibilityRole="radio" accessibilityState={{ selected: step === k }}
            onPress={() => { Haptics.selectionAsync(); setStep(k); }} style={[s.stepRow, step === k && { backgroundColor: colors.accentSoft }]}>
            <View style={[s.radio, step === k && s.radioOn]} />
            <Text style={s.stepText}>{label(k)}</Text>
            {k === load.status ? <Text style={s.nowTag}>{t('loadManage.nowTag', 'now')}</Text> : null}
          </Pressable>
        ))}
      </Panel>
    </Sheet>
  );
}

/* ───────────────────────── Cancel ───────────────────────── */

export function CancelLoadSheet({ visible, onClose, load, onSaved }: {
  visible: boolean; onClose: () => void; load: Load; onSaved: (l: Load) => void;
}) {
  const { t } = useTranslation();
  const reasons = [
    t('loadManage.rBroker', 'Broker cancelled'),
    t('loadManage.rShipper', 'Shipper cancelled'),
    t('loadManage.rNotReady', 'Load not ready'),
    t('loadManage.rNoTruck', 'No truck available'),
    t('loadManage.rRate', 'Rate fell through'),
  ];
  const [reason, setReason] = useState('');
  const [tonu, setTonu] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (visible) { setReason(''); setTonu(''); setErr(null); setSaving(false); } }, [visible]);
  const sent = STEPS.indexOf(load.status) >= STEPS.indexOf('dispatched');

  const save = async () => {
    if (reason.trim().length < 3) return setErr(t('loadManage.needReason', 'Give a short reason, so the team knows why.'));
    if (badNum(tonu)) return setErr(t('loadManage.badMoney', 'Use numbers only, like 75 or 75.50.'));
    setSaving(true); setErr(null);
    try {
      onSaved(await cancelLoad(load.id, reason.trim(), num(tonu)));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    } catch (e) {
      setErr(apiError(e, t('loadManage.cancelFailed', 'Could not cancel the load. Try again.')));
    } finally { setSaving(false); }
  };

  return (
    <Sheet visible={visible} onClose={onClose} eyebrow={load.load_number || undefined} title={t('loadManage.cancelTitle', 'Cancel this load?')}
      footer={<Footer saving={saving} onSave={save} onCancel={onClose} danger label={t('loadManage.cancelLoad', 'Cancel load')} />}>
      {err ? <Notice tone="error">{err}</Notice> : null}
      <Hint>
        {load.driver_name && sent
          ? t('loadManage.driverTold', { name: load.driver_name, defaultValue: '{{name}} gets a message that it is off.' })
          : t('loadManage.staysInRecords', 'It stays in your records, marked cancelled.')}
      </Hint>
      <View style={s.reasonWrap}>
        {reasons.map((r) => (
          <Pressable key={r} accessibilityRole="button" accessibilityState={{ selected: reason === r }}
            onPress={() => { Haptics.selectionAsync(); setReason(r); }} style={[s.reason, reason === r && s.reasonOn]}>
            <Text style={[s.reasonText, reason === r && { color: colors.accent }]}>{r}</Text>
          </Pressable>
        ))}
      </View>
      <Field label={t('loadManage.reason', 'Reason')} value={reason} onChangeText={setReason} />
      {sent ? (
        <>
          <Field label={t('loadManage.tonuFee', 'Truck order not used fee')} prefix="$" value={tonu} onChangeText={setTonu} keyboardType="decimal-pad" />
          <Hint>{t('loadManage.tonuIf', 'If the broker agreed to pay for cancelling after the truck was sent.')}</Hint>
        </>
      ) : null}
    </Sheet>
  );
}

const s = StyleSheet.create({
  hint: { fontSize: 13.5, color: colors.textTertiary, marginBottom: 12, lineHeight: 18 },
  pickLabel: { fontSize: 13.5, color: colors.textSecondary, marginBottom: 6 },
  stops: { padding: 16 },
  stop: { flexDirection: 'row', gap: 12 },
  stopGap: { paddingBottom: 18 },
  stopLine: { position: 'absolute', left: 14, top: 30, bottom: 0, width: 2, backgroundColor: colors.line2 },
  stopNum: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card },
  stopNumDone: { backgroundColor: colors.successSoft },
  stopNumText: { fontFamily: fonts.mono, fontSize: 13, color: colors.textSecondary },
  stopKind: { fontSize: 13, color: colors.textTertiary },
  stopCity: { fontSize: 16, fontWeight: '700', color: colors.textPrimary, marginTop: 1 },
  stopSub: { fontSize: 13.5, color: colors.textSecondary, marginTop: 2 },
  stopAddr: { fontSize: 13, color: colors.textTertiary, marginTop: 2 },
  timesBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingTop: 2 },
  timesText: { fontSize: 13.5, color: colors.accent, fontWeight: '600' },
  chargeRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 13 },
  chargeLabel: { fontSize: 15, color: colors.textSecondary },
  chargeSub: { fontSize: 13, color: colors.textTertiary, marginTop: 2 },
  chargeValue: { fontSize: 15.5, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  total: { fontFamily: fonts.display, fontSize: 24, color: colors.textPrimary },
  stopEdit: { borderWidth: 0.5, borderColor: colors.border, borderRadius: 14, padding: 12, marginBottom: 12 },
  stopEditHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  stopEditTitle: { fontSize: 14, fontWeight: '700', color: colors.textSecondary },
  iconBtn: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  nowRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  nowBtn: { marginBottom: 14, paddingHorizontal: 14 },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 13 },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, borderColor: colors.textTertiary },
  radioOn: { borderColor: colors.accent, backgroundColor: colors.accent },
  stepText: { flex: 1, fontSize: 15.5, color: colors.textPrimary },
  nowTag: { fontSize: 13, color: colors.textTertiary },
  reasonWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  reason: { minHeight: 34, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 17, borderWidth: 0.5, borderColor: colors.border, justifyContent: 'center' },
  reasonOn: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  reasonText: { fontSize: 13.5, color: colors.textMuted },
});
