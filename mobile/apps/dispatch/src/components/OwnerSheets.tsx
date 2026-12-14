import React, { useEffect, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import Text from './AppText';
import { colors } from '../constants/theme';
import { Sheet, Field, Chips, Button, Notice, SectionLabel } from './ui';
import {
  createTruckCost, editTruckCost, createService, editService, apiError, type Trailer,
} from '../services/operator';
import type {
  CostRepeats, RenewalItem, RenewalState, ServiceInput, ServiceKind, ServiceRecord, Truck,
  TruckCost, TruckCostCategory, TruckCostInput,
} from '../types';

/**
 * Owner tools on the phone: labels and the add/edit sheets for truck costs and
 * the service log. Same rules as the web dashboard: the server judges every
 * field and the sheet shows its sentence when it says no.
 */

/** Roles the server lets see profit and add truck costs. */
export const MONEY_VIEWERS = ['owner', 'accountant'];
/** Roles the server lets add to the service log and set the insurance date. */
export const UPKEEP_EDITORS = ['owner', 'dispatcher', 'driver_manager', 'accountant'];

export const COST_CATEGORIES: Exclude<TruckCostCategory, 'maintenance'>[] = [
  'truck_payment', 'insurance', 'repair', 'tires', 'tolls', 'permits', 'parking', 'registration', 'other',
];

export function categoryLabel(t: TFunction, c: TruckCostCategory | string): string {
  switch (c) {
    case 'truck_payment': return t('owner.cat.truckPayment', 'Truck payment');
    case 'insurance': return t('owner.cat.insurance', 'Insurance');
    case 'repair': return t('owner.cat.repair', 'Repair');
    case 'tires': return t('owner.cat.tires', 'Tires');
    case 'tolls': return t('owner.cat.tolls', 'Tolls');
    case 'permits': return t('owner.cat.permits', 'Permits');
    case 'parking': return t('owner.cat.parking', 'Parking');
    case 'registration': return t('owner.cat.registration', 'Registration');
    case 'maintenance': return t('owner.cat.maintenance', 'Service log');
    default: return t('owner.cat.other', 'Other');
  }
}

export function repeatsLabel(t: TFunction, r: CostRepeats): string {
  if (r === 'weekly') return t('owner.repeats.weekly', 'Every week');
  if (r === 'monthly') return t('owner.repeats.monthly', 'Every month');
  return t('owner.repeats.once', 'One time');
}

export const SERVICES: ServiceKind[] = ['oil_change', 'pm_service', 'tires', 'brakes', 'inspection', 'repair', 'other'];

export function serviceLabel(t: TFunction, s: ServiceKind | string | null | undefined): string {
  switch (s) {
    case 'oil_change': return t('owner.svc.oilChange', 'Oil change');
    case 'pm_service': return t('owner.svc.pm', 'PM service');
    case 'tires': return t('owner.cat.tires', 'Tires');
    case 'brakes': return t('owner.svc.brakes', 'Brakes');
    case 'inspection': return t('owner.svc.inspection', 'Inspection');
    case 'repair': return t('owner.cat.repair', 'Repair');
    default: return t('owner.cat.other', 'Other');
  }
}

/** What a renewal is, in words: "CDL", "Registration", "Oil change". */
export function renewalWhat(t: TFunction, r: RenewalItem): string {
  switch (r.kind) {
    case 'cdl': return t('owner.ren.cdl', 'CDL');
    case 'medical_card': return t('owner.ren.medical', 'Medical card');
    case 'registration_truck':
    case 'registration_trailer': return t('owner.cat.registration', 'Registration');
    case 'inspection_truck':
    case 'inspection_trailer': return t('owner.ren.inspection', 'Annual inspection');
    case 'insurance': return t('owner.cat.insurance', 'Insurance');
    case 'maintenance': return serviceLabel(t, r.service);
    default: return t('owner.ren.renewal', 'Renewal');
  }
}

export function renewalWhen(t: TFunction, r: RenewalItem): string {
  const d = r.days_left;
  if (d == null) return t('owner.state.missing', 'No date on file');
  if (d < -1) return t('owner.when.overdueN', { n: -d, defaultValue: '{{n}} days overdue' });
  if (d === -1) return t('owner.when.overdue1', '1 day overdue');
  if (d === 0) return t('owner.when.today', 'Due today');
  if (d === 1) return t('owner.when.tomorrow', 'Due tomorrow');
  return t('owner.when.inN', { n: d, defaultValue: 'Due in {{n}} days' });
}

export function stateLabel(t: TFunction, s: RenewalState): string {
  if (s === 'overdue') return t('owner.state.overdue', 'Overdue');
  if (s === 'soon') return t('owner.state.soon', 'Next 30 days');
  if (s === 'missing') return t('owner.state.missing', 'No date on file');
  return t('owner.state.later', 'Later');
}

/** Today on this phone, as YYYY-MM-DD. */
export const todayIso = () => new Date().toLocaleDateString('en-CA');
/** A YYYY-MM-DD day as "Dec 14, 2026", without the UTC shift. */
export function dayText(d?: string | null): string {
  if (!d) return '—';
  const x = new Date(`${d.slice(0, 10)}T12:00:00`);
  return Number.isNaN(x.getTime()) ? d : x.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const badDate = (v: string) => !!v.trim() && (!DATE_RE.test(v.trim()) || Number.isNaN(new Date(`${v.trim()}T12:00:00`).getTime()));
const orNull = (v: string) => (v.trim() ? v.trim() : null);
const numOrNull = (v: string) => {
  const s = v.replace(/[$,\s]/g, '');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};

// ── Truck cost ──────────────────────────────────────────────────────────────

type CostDraft = {
  category: string; label: string; amount: string; repeats: CostRepeats;
  starts_on: string; ends_on: string; truck_id: string; vendor: string; notes: string;
};

function costDraft(c?: TruckCost | null): CostDraft {
  return {
    category: c?.category ?? 'truck_payment',
    label: c?.label ?? '',
    amount: c ? String(c.amount) : '',
    repeats: c?.repeats ?? 'once',
    starts_on: c?.starts_on?.slice(0, 10) || todayIso(),
    ends_on: c?.ends_on?.slice(0, 10) ?? '',
    truck_id: c?.truck_id ?? '',
    vendor: c?.vendor ?? '',
    notes: c?.notes ?? '',
  };
}

export function TruckCostSheet({ visible, cost, trucks, onClose, onSaved }: {
  visible: boolean;
  cost?: TruckCost | null;
  trucks: Truck[];
  onClose: () => void;
  onSaved: (c: TruckCost, isNew: boolean) => void;
}) {
  const { t } = useTranslation();
  const editing = !!cost;
  const forLoad = !!cost?.load_id;
  const [f, setF] = useState<CostDraft>(() => costDraft(cost));
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (visible) { setF(costDraft(cost)); setErr(null); setSaving(false); } }, [visible, cost]);
  const set = (k: keyof CostDraft) => (v: string) => setF((p) => ({ ...p, [k]: v }));

  const save = async () => {
    const amount = numOrNull(f.amount);
    if (amount == null || Number.isNaN(amount) || amount <= 0) { setErr(t('owner.err.amount', 'Enter what it costs, more than $0.')); return; }
    if (!f.starts_on.trim() || badDate(f.starts_on) || badDate(f.ends_on)) { setErr(t('owner.err.date', 'Dates must be in YYYY-MM-DD format.')); return; }
    if (f.repeats !== 'once' && f.ends_on.trim() && f.ends_on.trim() < f.starts_on.trim()) { setErr(t('owner.err.endBeforeStart', 'The end date can’t be before the start.')); return; }
    const body: TruckCostInput = {
      category: f.category as TruckCostCategory,
      label: orNull(f.label),
      amount,
      repeats: f.repeats,
      starts_on: f.starts_on.trim(),
      ends_on: f.repeats === 'once' ? null : orNull(f.ends_on),
      truck_id: f.truck_id || null,
      vendor: orNull(f.vendor),
      notes: orNull(f.notes),
    };
    setSaving(true); setErr(null);
    try {
      if (editing && cost) {
        const before = costDraft(cost);
        const patch: Partial<TruckCostInput> = {};
        (Object.keys(before) as (keyof CostDraft)[]).forEach((k) => {
          if (before[k] !== f[k]) (patch as Record<string, unknown>)[k] = body[k as keyof TruckCostInput];
        });
        if ('repeats' in patch && f.repeats === 'once') patch.ends_on = null;
        onSaved(Object.keys(patch).length ? await editTruckCost(cost.id, patch) : cost, false);
      } else {
        onSaved(await createTruckCost(body), true);
      }
    } catch (e) {
      setErr(apiError(e, t('owner.err.costSave', 'Couldn’t save the cost. Try again.')));
    } finally { setSaving(false); }
  };

  const live = trucks.filter((x) => !x.archived_at || x.id === f.truck_id);
  const repeatOptions = (forLoad ? ['once'] : ['once', 'weekly', 'monthly']) as CostRepeats[];

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      eyebrow={forLoad ? t('owner.cost.forLoad', { n: cost?.load_number ?? '', defaultValue: 'Load {{n}}' }) : undefined}
      title={editing ? t('owner.cost.edit', 'Edit cost') : t('owner.cost.add', 'Add a cost')}
      footer={<Button label={editing ? t('owner.saveChanges', 'Save changes') : t('owner.cost.addBtn', 'Add cost')} onPress={save} loading={saving} />}
    >
      {err ? <Notice tone="error">{err}</Notice> : null}
      {!editing ? <Text style={s.hint}>{t('owner.cost.intro', 'Truck payments, insurance, repairs and the rest. Fuel on fleet cards is already counted.')}</Text> : null}
      <SectionLabel>{t('owner.cost.what', 'What it is')}</SectionLabel>
      <Chips options={COST_CATEGORIES.map((c) => ({ key: c, label: categoryLabel(t, c) }))} value={f.category} onChange={set('category')} />
      <View style={s.gap} />
      <Field label={t('owner.cost.amount', 'Amount')} prefix="$" value={f.amount} onChangeText={set('amount')} keyboardType="decimal-pad" placeholder="0.00" />
      <SectionLabel>{t('owner.cost.howOften', 'How often')}</SectionLabel>
      <Chips options={repeatOptions.map((r) => ({ key: r, label: repeatsLabel(t, r) }))} value={f.repeats} onChange={(v) => setF((p) => ({ ...p, repeats: v }))} />
      <View style={s.gap} />
      <View style={s.row}>
        <Field
          style={{ flex: 1 }}
          label={f.repeats === 'once' ? t('owner.cost.datePaid', 'Date paid') : t('owner.cost.starts', 'Starts')}
          placeholder="YYYY-MM-DD" value={f.starts_on} onChangeText={set('starts_on')} autoCapitalize="none" autoCorrect={false}
        />
        {f.repeats !== 'once' ? (
          <Field style={{ flex: 1 }} label={t('owner.cost.ends', 'Ends')} placeholder="YYYY-MM-DD" value={f.ends_on} onChangeText={set('ends_on')} autoCapitalize="none" autoCorrect={false} />
        ) : null}
      </View>
      {f.repeats !== 'once' ? <Text style={s.hint}>{t('owner.cost.endsHint', 'Leave the end empty if it keeps going.')}</Text> : null}
      <SectionLabel>{t('owner.cost.truck', 'Truck')}</SectionLabel>
      <Chips
        options={[{ key: '', label: t('owner.cost.wholeFleet', 'Whole fleet') }, ...live.map((x) => ({ key: x.id, label: x.unit_number || '—' }))]}
        value={f.truck_id}
        onChange={set('truck_id')}
      />
      <View style={s.gap} />
      <Field label={t('owner.description', 'Description')} placeholder={t('owner.cost.descPh', 'For example, steer tires')} value={f.label} onChangeText={set('label')} />
      <Field label={t('owner.cost.paidTo', 'Paid to')} value={f.vendor} onChangeText={set('vendor')} />
      <Field label={t('owner.notes', 'Notes')} value={f.notes} onChangeText={set('notes')} multiline />
      <Text style={s.hint}>{t('owner.notesHint', 'Only your office sees notes.')}</Text>
    </Sheet>
  );
}

// ── Service log ─────────────────────────────────────────────────────────────

type ServiceDraft = {
  service: string; label: string; unit: string; performed_on: string; odometer_miles: string;
  cost: string; vendor: string; notes: string; next_due_on: string; next_due_miles: string;
};

function serviceDraft(r?: ServiceRecord | null): ServiceDraft {
  return {
    service: r?.service ?? 'oil_change',
    label: r?.label ?? '',
    unit: r ? (r.truck_id ? 'truck:' + r.truck_id : 'trailer:' + r.trailer_id) : '',
    performed_on: r?.performed_on?.slice(0, 10) || todayIso(),
    odometer_miles: r?.odometer_miles != null ? String(r.odometer_miles) : '',
    cost: r?.cost != null ? String(r.cost) : '',
    vendor: r?.vendor ?? '',
    notes: r?.notes ?? '',
    next_due_on: r?.next_due_on?.slice(0, 10) ?? '',
    next_due_miles: r?.next_due_miles != null ? String(r.next_due_miles) : '',
  };
}

export function ServiceSheet({ visible, record, trucks, trailers, onClose, onSaved }: {
  visible: boolean;
  record?: ServiceRecord | null;
  trucks: Truck[];
  trailers: Trailer[];
  onClose: () => void;
  onSaved: (r: ServiceRecord, isNew: boolean) => void;
}) {
  const { t } = useTranslation();
  const editing = !!record;
  const [f, setF] = useState<ServiceDraft>(() => serviceDraft(record));
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (visible) { setF(serviceDraft(record)); setErr(null); setSaving(false); } }, [visible, record]);
  const set = (k: keyof ServiceDraft) => (v: string) => setF((p) => ({ ...p, [k]: v }));

  const save = async () => {
    if (!f.unit) { setErr(t('owner.err.unit', 'Pick the truck or trailer.')); return; }
    if (!f.performed_on.trim() || badDate(f.performed_on) || badDate(f.next_due_on)) { setErr(t('owner.err.date', 'Dates must be in YYYY-MM-DD format.')); return; }
    if (f.next_due_on.trim() && f.next_due_on.trim() < f.performed_on.trim()) { setErr(t('owner.err.nextBefore', 'The next service can’t be before this one.')); return; }
    const cost = numOrNull(f.cost);
    const odo = numOrNull(f.odometer_miles);
    const nextMiles = numOrNull(f.next_due_miles);
    if ((cost != null && (Number.isNaN(cost) || cost < 0)) || Number.isNaN(odo as number) || Number.isNaN(nextMiles as number)) {
      setErr(t('owner.err.number', 'Enter miles and cost as numbers.')); return;
    }
    const [kind, id] = f.unit.split(':');
    const body: ServiceInput = {
      service: f.service as ServiceKind,
      label: orNull(f.label),
      truck_id: kind === 'truck' ? id : null,
      trailer_id: kind === 'trailer' ? id : null,
      performed_on: f.performed_on.trim(),
      odometer_miles: odo,
      cost,
      vendor: orNull(f.vendor),
      notes: orNull(f.notes),
      next_due_on: orNull(f.next_due_on),
      next_due_miles: nextMiles,
    };
    setSaving(true); setErr(null);
    try {
      if (editing && record) {
        const before = serviceDraft(record);
        const patch: Partial<ServiceInput> = {};
        (Object.keys(before) as (keyof ServiceDraft)[]).forEach((k) => {
          if (before[k] === f[k]) return;
          if (k === 'unit') { patch.truck_id = body.truck_id; patch.trailer_id = body.trailer_id; }
          else (patch as Record<string, unknown>)[k] = body[k as keyof ServiceInput];
        });
        onSaved(Object.keys(patch).length ? await editService(record.id, patch) : record, false);
      } else {
        onSaved(await createService(body), true);
      }
    } catch (e) {
      setErr(apiError(e, t('owner.err.serviceSave', 'Couldn’t save the service. Try again.')));
    } finally { setSaving(false); }
  };

  const unitId = f.unit.split(':')[1];
  const units = [
    ...trucks.filter((x) => !x.archived_at || x.id === unitId).map((x) => ({ key: 'truck:' + x.id, label: x.unit_number || '—' })),
    ...trailers.filter((x) => !x.archived_at || x.id === unitId).map((x) => ({ key: 'trailer:' + x.id, label: t('owner.svc.trailerUnit', { unit: x.unit_number || '—', defaultValue: 'Trailer {{unit}}' }) })),
  ];

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={editing ? t('owner.svc.edit', 'Edit service') : t('owner.svc.log', 'Log a service')}
      footer={<Button label={editing ? t('owner.saveChanges', 'Save changes') : t('owner.svc.logBtn', 'Log service')} onPress={save} loading={saving} />}
    >
      {err ? <Notice tone="error">{err}</Notice> : null}
      <SectionLabel>{t('owner.svc.service', 'Service')}</SectionLabel>
      <Chips options={SERVICES.map((k) => ({ key: k, label: serviceLabel(t, k) }))} value={f.service} onChange={set('service')} />
      <SectionLabel>{t('owner.svc.unit', 'Truck or trailer')}</SectionLabel>
      {units.length
        ? <Chips options={units} value={f.unit} onChange={set('unit')} />
        : <Text style={s.hint}>{t('owner.svc.noUnits', 'Add a truck or trailer under Fleet first.')}</Text>}
      <View style={s.gap} />
      <View style={s.row}>
        <Field style={{ flex: 1 }} label={t('owner.svc.dateDone', 'Date done')} placeholder="YYYY-MM-DD" value={f.performed_on} onChangeText={set('performed_on')} autoCapitalize="none" autoCorrect={false} />
        <Field style={{ flex: 1 }} label={t('owner.svc.odometer', 'Odometer (mi)')} value={f.odometer_miles} onChangeText={set('odometer_miles')} keyboardType="number-pad" />
      </View>
      <View style={s.row}>
        <Field style={{ flex: 1 }} label={t('owner.svc.cost', 'Cost')} prefix="$" value={f.cost} onChangeText={set('cost')} keyboardType="decimal-pad" placeholder="0.00" />
        <Field style={{ flex: 1 }} label={t('owner.svc.shop', 'Shop')} value={f.vendor} onChangeText={set('vendor')} />
      </View>
      <View style={s.row}>
        <Field style={{ flex: 1 }} label={t('owner.svc.nextDue', 'Next due')} placeholder="YYYY-MM-DD" value={f.next_due_on} onChangeText={set('next_due_on')} autoCapitalize="none" autoCorrect={false} />
        <Field style={{ flex: 1 }} label={t('owner.svc.nextMiles', 'Next due at (mi)')} value={f.next_due_miles} onChangeText={set('next_due_miles')} keyboardType="number-pad" />
      </View>
      <Text style={s.hint}>{t('owner.svc.nextHint', 'Add the next due date and it shows on Renewals with a reminder.')}</Text>
      <Field label={t('owner.description', 'Description')} placeholder={t('owner.svc.descPh', 'For example, replaced front brake pads')} value={f.label} onChangeText={set('label')} />
      <Field label={t('owner.notes', 'Notes')} value={f.notes} onChangeText={set('notes')} multiline />
      <Text style={s.hint}>{t('owner.svc.costHint', 'A service with a cost counts toward that truck’s profit.')}</Text>
    </Sheet>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10 },
  gap: { height: 12 },
  hint: { fontSize: 12.5, color: colors.textTertiary, marginTop: -4, marginBottom: 8, lineHeight: 17 },
});
