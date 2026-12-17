import React, { useEffect, useState } from 'react';
import { View, StyleSheet, Pressable, Alert } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Check } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import Text from './AppText';
import { colors } from '../constants/theme';
import { Sheet, FormSection, Field, Chips, Button, Notice } from './ui';
import {
  createDriver, updateDriver, createTruck, updateTruck, createTrailer, updateTrailer, apiError,
  type DriverInput, type TruckInput, type TrailerInput, type Trailer, type EquipmentType,
} from '../services/operator';
import type { Driver, Truck } from '../types';

/**
 * Add and edit sheets for drivers, trucks and trailers. The server checks
 * every field again (phone, VIN, state, dates); these checks only catch the
 * obvious mistakes before a round trip, and the server's own sentence is
 * shown when it refuses.
 */

/** Office roles that may add, edit and remove drivers and equipment. */
export const FLEET_EDITORS = ['owner', 'dispatcher', 'driver_manager'];
/** Office roles that may set a driver's pay percentage. */
export const FEE_EDITORS = ['owner', 'dispatcher', 'accountant'];

export const US_STATES = [
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME',
  'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'PR',
  'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY',
];

export function useEquipmentLabel() {
  const { t } = useTranslation();
  return (k?: string | null) => ({
    dry_van: t('fleetManage.dryVan', 'Dry van'),
    reefer: t('fleetManage.reefer', 'Reefer'),
    flatbed: t('fleetManage.flatbed', 'Flatbed'),
    step_deck: t('fleetManage.stepDeck', 'Step deck'),
    other: t('fleetManage.otherType', 'Other'),
  } as Record<string, string>)[k ?? ''] ?? (k || '');
}

/** Days from today to a YYYY-MM-DD date (negative when past). */
export function daysTo(date?: string | null): number | null {
  if (!date) return null;
  const d = new Date(`${date}T12:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  const today = new Date(); today.setHours(12, 0, 0, 0);
  return Math.round((d.getTime() - today.getTime()) / 86400000);
}

const clean = (v: string) => (v.trim() ? v.trim() : null);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const badDate = (v: string) => !!v.trim() && (!DATE_RE.test(v.trim()) || Number.isNaN(new Date(`${v.trim()}T12:00:00`).getTime()));
const badState = (v: string) => !!v.trim() && !US_STATES.includes(v.trim().toUpperCase());

/** Only what changed, so an edit never overwrites a field someone else just saved. */
function changed<T extends object>(before: Partial<T>, after: T): Partial<T> {
  const out: Partial<T> = {};
  for (const k of Object.keys(after) as (keyof T)[]) {
    if ((before[k] ?? null) !== (after[k] ?? null)) out[k] = after[k];
  }
  return out;
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: value }}
      onPress={() => { Haptics.selectionAsync(); onChange(!value); }}
      style={s.toggle}
    >
      <View style={[s.box, value && s.boxOn]}>{value ? <Check size={14} color={colors.accentInk} /> : null}</View>
      <Text style={s.toggleText}>{label}</Text>
    </Pressable>
  );
}

function Picker<K extends string>({ label, options, value, onChange }: {
  label: string; options: { key: K; label: string }[]; value: K; onChange: (k: K) => void;
}) {
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={s.pickLabel}>{label}</Text>
      <Chips options={options} value={value} onChange={onChange} />
    </View>
  );
}

function Footer({ saving, onSave, onCancel, label }: { saving: boolean; onSave: () => void; onCancel: () => void; label: string }) {
  const { t } = useTranslation();
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <Button label={t('common.cancel', 'Cancel')} variant="secondary" onPress={onCancel} style={{ flex: 1 }} />
      <Button label={label} onPress={onSave} loading={saving} style={{ flex: 1.4 }} />
    </View>
  );
}

/* ───────────────────────── Driver ───────────────────────── */

export function DriverSheet({ visible, onClose, driver, role, onSaved }: {
  visible: boolean; onClose: () => void; driver?: Driver | null; role: string | null;
  onSaved: (d: Driver, note?: string) => void;
}) {
  const { t } = useTranslation();
  const editing = !!driver;
  const canFee = FEE_EDITORS.includes(role ?? '');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [lang, setLang] = useState<'en' | 'es'>('en');
  const [cdl, setCdl] = useState('');
  const [cdlState, setCdlState] = useState('');
  const [cdlExpiry, setCdlExpiry] = useState('');
  const [medical, setMedical] = useState('');
  const [fee, setFee] = useState('');
  const [notes, setNotes] = useState('');
  const [invite, setInvite] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setName(driver?.full_name ?? ''); setPhone(driver?.phone ?? ''); setEmail(driver?.email ?? '');
    setLang(driver?.preferred_language === 'es' ? 'es' : 'en');
    setCdl(driver?.cdl_number ?? ''); setCdlState(driver?.cdl_state ?? ''); setCdlExpiry(driver?.cdl_expiry ?? '');
    setMedical(driver?.medical_card_expiry ?? '');
    setFee(driver?.commission_rate != null ? String(driver.commission_rate) : '');
    setNotes(driver?.notes ?? ''); setInvite(true); setErr(null); setSaving(false);
  }, [visible, driver]);

  const save = async () => {
    if (!name.trim()) return setErr(t('fleetManage.needName', 'Enter the driver’s name.'));
    if (phone.replace(/\D/g, '').length < 10) return setErr(t('fleetManage.needPhone', 'Enter a 10-digit US mobile number. The driver signs in with it.'));
    if (badState(cdlState)) return setErr(t('fleetManage.badState', 'Use a two-letter state, like TX.'));
    if (badDate(cdlExpiry) || badDate(medical)) return setErr(t('fleetManage.badDate', 'Write dates as year-month-day, like 2027-03-31.'));
    const pct = fee.trim() ? Number(fee) : null;
    if (pct != null && (Number.isNaN(pct) || pct < 0 || pct > 100)) return setErr(t('fleetManage.badFee', 'The pay percentage is between 0 and 100.'));

    const body: DriverInput = {
      full_name: name.trim(), phone: phone.trim(), email: clean(email), cdl_number: clean(cdl),
      cdl_state: clean(cdlState)?.toUpperCase() ?? null, cdl_expiry: clean(cdlExpiry),
      medical_card_expiry: clean(medical), preferred_language: lang, commission_rate: pct, notes: clean(notes),
    };
    setSaving(true); setErr(null);
    try {
      if (editing && driver) {
        const before: Partial<DriverInput> = {
          full_name: driver.full_name, phone: driver.phone ?? '', email: driver.email, cdl_number: driver.cdl_number,
          cdl_state: driver.cdl_state, cdl_expiry: driver.cdl_expiry, medical_card_expiry: driver.medical_card_expiry ?? null,
          preferred_language: driver.preferred_language === 'es' ? 'es' : 'en',
          commission_rate: driver.commission_rate ?? null, notes: driver.notes ?? null,
        };
        const diff = changed(before, body);
        if (!canFee) delete diff.commission_rate;
        if (Object.keys(diff).length === 0) { onClose(); return; }
        const d = await updateDriver(driver.id, diff);
        onSaved(d, t('fleetManage.savedDriver', { name: d.full_name, defaultValue: 'Saved {{name}}.' }));
      } else {
        const payload = { ...body, send_invite: invite };
        if (!canFee) (payload as Partial<typeof payload>).commission_rate = undefined;
        const d = await createDriver(payload);
        const note = d.invite === 'sent'
          ? t('fleetManage.addedInvited', { name: d.full_name, defaultValue: 'Added {{name}} and texted them the driver app link.' })
          : d.invite === 'failed'
            ? t('fleetManage.addedInviteFailed', { name: d.full_name, defaultValue: 'Added {{name}}, but the text with the app link didn’t go through. Try Send app invite on their page.' })
            : t('fleetManage.added', { name: d.full_name, defaultValue: 'Added {{name}}.' });
        onSaved(d, note);
      }
    } catch (e) {
      setErr(apiError(e, t('fleetManage.saveFailed', 'Couldn’t save. Check the details and try again.')));
    } finally { setSaving(false); }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      eyebrow={t('fleetManage.driver', 'Driver')}
      title={editing ? t('fleetManage.editDriver', 'Edit driver') : t('fleetManage.addDriver', 'Add driver')}
      footer={<Footer saving={saving} onSave={save} onCancel={onClose} label={editing ? t('common.save', 'Save') : t('fleetManage.addDriver', 'Add driver')} />}
    >
      {err ? <Notice tone="error">{err}</Notice> : null}
      <FormSection title={t('fleetManage.contact', 'Contact')} />
      <Field label={t('fleetManage.fullName', 'Full name')} value={name} onChangeText={setName} autoCapitalize="words" />
      <Field label={t('fleetManage.mobile', 'Mobile phone')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="(555) 555-0100" />
      <Field label={t('fleetManage.emailOptional', 'Email (optional)')} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
      <Picker
        label={t('fleetManage.language', 'Language for texts')}
        value={lang}
        onChange={setLang}
        options={[{ key: 'en', label: 'English' }, { key: 'es', label: 'Español' }]}
      />
      <FormSection title={t('fleetManage.license', 'License')} />
      <Field label={t('fleetManage.cdlNumber', 'CDL number')} value={cdl} onChangeText={setCdl} autoCapitalize="characters" />
      <Field label={t('fleetManage.cdlState', 'CDL state')} value={cdlState} onChangeText={(v) => setCdlState(v.slice(0, 2))} autoCapitalize="characters" placeholder="TX" />
      <Field label={t('fleetManage.cdlExpires', 'CDL expires')} value={cdlExpiry} onChangeText={setCdlExpiry} placeholder="YYYY-MM-DD" keyboardType="numbers-and-punctuation" />
      <Field label={t('fleetManage.medicalExpires', 'Medical card expires')} value={medical} onChangeText={setMedical} placeholder="YYYY-MM-DD" keyboardType="numbers-and-punctuation" />
      {canFee ? (
        <>
          <FormSection title={t('fleetManage.pay', 'Pay')} />
          <Field label={t('fleetManage.payPct', 'Driver pay (% of the load)')} value={fee} onChangeText={setFee} keyboardType="decimal-pad" placeholder="25" />
        </>
      ) : null}
      <Field label={t('fleetManage.notes', 'Notes')} value={notes} onChangeText={setNotes} multiline />
      {!editing ? (
        <Toggle label={t('fleetManage.textInvite', 'Text them the driver app link now')} value={invite} onChange={setInvite} />
      ) : null}
    </Sheet>
  );
}

/* ───────────────────────── Truck ───────────────────────── */

export function TruckSheet({ visible, onClose, truck, drivers, onSaved, onRemove }: {
  visible: boolean; onClose: () => void; truck?: Truck | null; drivers: Driver[]; onSaved: (tr: Truck, note?: string) => void; onRemove?: () => void;
}) {
  const { t } = useTranslation();
  const editing = !!truck;
  const [unit, setUnit] = useState('');
  const [driverId, setDriverId] = useState('none');
  const [year, setYear] = useState('');
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [vin, setVin] = useState('');
  const [plate, setPlate] = useState('');
  const [plateState, setPlateState] = useState('');
  const [reg, setReg] = useState('');
  const [insp, setInsp] = useState('');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setUnit(truck?.unit_number ?? ''); setDriverId(truck?.current_driver_id ?? 'none');
    setYear(truck?.year ? String(truck.year) : ''); setMake(truck?.make ?? ''); setModel(truck?.model ?? '');
    setVin(truck?.vin ?? ''); setPlate(truck?.plate ?? ''); setPlateState(truck?.plate_state ?? '');
    setReg(truck?.registration_expiry ?? ''); setInsp(truck?.inspection_due ?? ''); setNotes(truck?.notes ?? '');
    setErr(null); setSaving(false);
  }, [visible, truck]);

  const save = async () => {
    if (!unit.trim()) return setErr(t('fleetManage.needUnit', 'Enter the unit number.'));
    const y = year.trim() ? Number(year) : null;
    if (y != null && (!Number.isInteger(y) || y < 1980 || y > new Date().getFullYear() + 2)) return setErr(t('fleetManage.badYear', 'Check the year.'));
    if (vin.trim() && vin.trim().length !== 17) return setErr(t('fleetManage.badVin', 'A VIN has 17 characters.'));
    if (badState(plateState)) return setErr(t('fleetManage.badState', 'Use a two-letter state, like TX.'));
    if (badDate(reg) || badDate(insp)) return setErr(t('fleetManage.badDate', 'Write dates as year-month-day, like 2027-03-31.'));
    const body: TruckInput = {
      unit_number: unit.trim(), vin: clean(vin)?.toUpperCase() ?? null, plate: clean(plate)?.toUpperCase() ?? null,
      plate_state: clean(plateState)?.toUpperCase() ?? null, year: y, make: clean(make), model: clean(model),
      current_driver_id: driverId === 'none' ? null : driverId, registration_expiry: clean(reg), inspection_due: clean(insp),
      notes: clean(notes),
    };
    setSaving(true); setErr(null);
    try {
      if (editing && truck) {
        const diff = changed<TruckInput>({
          unit_number: truck.unit_number ?? '', vin: truck.vin, plate: truck.plate, plate_state: truck.plate_state, year: truck.year,
          make: truck.make, model: truck.model, current_driver_id: truck.current_driver_id,
          registration_expiry: truck.registration_expiry ?? null, inspection_due: truck.inspection_due ?? null, notes: truck.notes ?? null,
        }, body);
        if (Object.keys(diff).length === 0) { onClose(); return; }
        const tr = await updateTruck(truck.id, diff);
        onSaved(tr, t('fleetManage.savedUnit', { n: tr.unit_number, defaultValue: 'Saved unit {{n}}.' }));
      } else {
        const tr = await createTruck(body);
        onSaved(tr, t('fleetManage.addedUnit', { n: tr.unit_number, defaultValue: 'Added unit {{n}}.' }));
      }
    } catch (e) {
      setErr(apiError(e, t('fleetManage.saveFailed', 'Couldn’t save. Check the details and try again.')));
    } finally { setSaving(false); }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      eyebrow={t('fleetManage.truck', 'Truck')}
      title={editing ? t('fleetManage.editTruck', 'Edit truck') : t('fleetManage.addTruck', 'Add truck')}
      footer={<Footer saving={saving} onSave={save} onCancel={onClose} label={editing ? t('common.save', 'Save') : t('fleetManage.addTruck', 'Add truck')} />}
    >
      {err ? <Notice tone="error">{err}</Notice> : null}
      <Field label={t('fleetManage.unitNumber', 'Unit number')} value={unit} onChangeText={setUnit} autoCapitalize="characters" />
      <Picker
        label={t('fleetManage.driver', 'Driver')}
        value={driverId}
        onChange={setDriverId}
        options={[{ key: 'none', label: t('common.unassigned', 'Unassigned') }, ...drivers.map((d) => ({ key: d.id, label: d.full_name }))]}
      />
      <FormSection title={t('fleetManage.vehicle', 'Vehicle')} />
      <Field label={t('fleetManage.year', 'Year')} value={year} onChangeText={setYear} keyboardType="number-pad" />
      <Field label={t('fleetManage.make', 'Make')} value={make} onChangeText={setMake} />
      <Field label={t('fleetManage.model', 'Model')} value={model} onChangeText={setModel} />
      <Field label="VIN" value={vin} onChangeText={setVin} autoCapitalize="characters" />
      <Field label={t('fleetManage.plate', 'Plate')} value={plate} onChangeText={setPlate} autoCapitalize="characters" />
      <Field label={t('fleetManage.plateState', 'Plate state')} value={plateState} onChangeText={(v) => setPlateState(v.slice(0, 2))} autoCapitalize="characters" placeholder="TX" />
      <FormSection title={t('fleetManage.dates', 'Dates')} />
      <Field label={t('fleetManage.regExpires', 'Registration expires')} value={reg} onChangeText={setReg} placeholder="YYYY-MM-DD" keyboardType="numbers-and-punctuation" />
      <Field label={t('fleetManage.inspDue', 'Annual inspection due')} value={insp} onChangeText={setInsp} placeholder="YYYY-MM-DD" keyboardType="numbers-and-punctuation" />
      <Field label={t('fleetManage.notes', 'Notes')} value={notes} onChangeText={setNotes} multiline />
      {editing && onRemove ? <RemoveLink onPress={onRemove} /> : null}
    </Sheet>
  );
}

/* ───────────────────────── Trailer ───────────────────────── */

export function TrailerSheet({ visible, onClose, trailer, trucks, onSaved, onRemove }: {
  visible: boolean; onClose: () => void; trailer?: Trailer | null; trucks: Truck[]; onSaved: (tl: Trailer, note?: string) => void; onRemove?: () => void;
}) {
  const { t } = useTranslation();
  const eq = useEquipmentLabel();
  const editing = !!trailer;
  const [unit, setUnit] = useState('');
  const [type, setType] = useState<EquipmentType | 'none'>('dry_van');
  const [len, setLen] = useState('');
  const [truckId, setTruckId] = useState('none');
  const [year, setYear] = useState('');
  const [make, setMake] = useState('');
  const [vin, setVin] = useState('');
  const [plate, setPlate] = useState('');
  const [plateState, setPlateState] = useState('');
  const [reg, setReg] = useState('');
  const [insp, setInsp] = useState('');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setUnit(trailer?.unit_number ?? ''); setType(trailer ? (trailer.trailer_type ?? 'none') : 'dry_van');
    setLen(trailer?.length_ft ? String(trailer.length_ft) : trailer ? '' : '53'); setTruckId(trailer?.current_truck_id ?? 'none');
    setYear(trailer?.year ? String(trailer.year) : ''); setMake(trailer?.make ?? ''); setVin(trailer?.vin ?? '');
    setPlate(trailer?.plate ?? ''); setPlateState(trailer?.plate_state ?? ''); setReg(trailer?.registration_expiry ?? '');
    setInsp(trailer?.inspection_due ?? ''); setNotes(trailer?.notes ?? ''); setErr(null); setSaving(false);
  }, [visible, trailer]);

  const save = async () => {
    if (!unit.trim()) return setErr(t('fleetManage.needUnit', 'Enter the unit number.'));
    const l = len.trim() ? Number(len) : null;
    if (l != null && (!Number.isInteger(l) || l < 10 || l > 60)) return setErr(t('fleetManage.badLength', 'Length is in feet, between 10 and 60.'));
    const y = year.trim() ? Number(year) : null;
    if (y != null && (!Number.isInteger(y) || y < 1970 || y > new Date().getFullYear() + 2)) return setErr(t('fleetManage.badYear', 'Check the year.'));
    if (vin.trim() && vin.trim().length !== 17) return setErr(t('fleetManage.badVin', 'A VIN has 17 characters.'));
    if (badState(plateState)) return setErr(t('fleetManage.badState', 'Use a two-letter state, like TX.'));
    if (badDate(reg) || badDate(insp)) return setErr(t('fleetManage.badDate', 'Write dates as year-month-day, like 2027-03-31.'));
    const body: TrailerInput = {
      unit_number: unit.trim(), trailer_type: type === 'none' ? null : type, length_ft: l, vin: clean(vin)?.toUpperCase() ?? null,
      plate: clean(plate)?.toUpperCase() ?? null, plate_state: clean(plateState)?.toUpperCase() ?? null, year: y, make: clean(make),
      registration_expiry: clean(reg), inspection_due: clean(insp), current_truck_id: truckId === 'none' ? null : truckId, notes: clean(notes),
    };
    setSaving(true); setErr(null);
    try {
      if (editing && trailer) {
        const diff = changed<TrailerInput>({
          unit_number: trailer.unit_number, trailer_type: trailer.trailer_type, length_ft: trailer.length_ft, vin: trailer.vin,
          plate: trailer.plate, plate_state: trailer.plate_state, year: trailer.year, make: trailer.make,
          registration_expiry: trailer.registration_expiry, inspection_due: trailer.inspection_due,
          current_truck_id: trailer.current_truck_id, notes: trailer.notes,
        }, body);
        if (Object.keys(diff).length === 0) { onClose(); return; }
        const tl = await updateTrailer(trailer.id, diff);
        onSaved(tl, t('fleetManage.savedTrailer', { n: tl.unit_number, defaultValue: 'Saved trailer {{n}}.' }));
      } else {
        const tl = await createTrailer(body);
        onSaved(tl, t('fleetManage.addedTrailer', { n: tl.unit_number, defaultValue: 'Added trailer {{n}}.' }));
      }
    } catch (e) {
      setErr(apiError(e, t('fleetManage.saveFailed', 'Couldn’t save. Check the details and try again.')));
    } finally { setSaving(false); }
  };

  const types: (EquipmentType | 'none')[] = ['dry_van', 'reefer', 'flatbed', 'step_deck', 'other'];
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      eyebrow={t('fleetManage.trailer', 'Trailer')}
      title={editing ? t('fleetManage.editTrailer', 'Edit trailer') : t('fleetManage.addTrailer', 'Add trailer')}
      footer={<Footer saving={saving} onSave={save} onCancel={onClose} label={editing ? t('common.save', 'Save') : t('fleetManage.addTrailer', 'Add trailer')} />}
    >
      {err ? <Notice tone="error">{err}</Notice> : null}
      <Field label={t('fleetManage.unitNumber', 'Unit number')} value={unit} onChangeText={setUnit} autoCapitalize="characters" />
      <Picker
        label={t('fleetManage.type', 'Type')}
        value={type}
        onChange={setType}
        options={[...(type === 'none' ? [{ key: 'none' as const, label: t('fleetManage.notSet', 'Not set') }] : []), ...types.map((k) => ({ key: k, label: eq(k) }))]}
      />
      <Field label={t('fleetManage.lengthFt', 'Length (feet)')} value={len} onChangeText={setLen} keyboardType="number-pad" />
      <Picker
        label={t('fleetManage.hookedTo', 'Hooked to truck')}
        value={truckId}
        onChange={setTruckId}
        options={[{ key: 'none', label: t('fleetManage.notHooked', 'Not hooked') }, ...trucks.map((tr) => ({ key: tr.id, label: t('v5tabs.fleet.unit', { n: tr.unit_number || '—', defaultValue: 'Unit {{n}}' }) }))]}
      />
      <FormSection title={t('fleetManage.vehicle', 'Vehicle')} />
      <Field label={t('fleetManage.year', 'Year')} value={year} onChangeText={setYear} keyboardType="number-pad" />
      <Field label={t('fleetManage.make', 'Make')} value={make} onChangeText={setMake} />
      <Field label="VIN" value={vin} onChangeText={setVin} autoCapitalize="characters" />
      <Field label={t('fleetManage.plate', 'Plate')} value={plate} onChangeText={setPlate} autoCapitalize="characters" />
      <Field label={t('fleetManage.plateState', 'Plate state')} value={plateState} onChangeText={(v) => setPlateState(v.slice(0, 2))} autoCapitalize="characters" placeholder="TX" />
      <FormSection title={t('fleetManage.dates', 'Dates')} />
      <Field label={t('fleetManage.regExpires', 'Registration expires')} value={reg} onChangeText={setReg} placeholder="YYYY-MM-DD" keyboardType="numbers-and-punctuation" />
      <Field label={t('fleetManage.inspDue', 'Annual inspection due')} value={insp} onChangeText={setInsp} placeholder="YYYY-MM-DD" keyboardType="numbers-and-punctuation" />
      <Field label={t('fleetManage.notes', 'Notes')} value={notes} onChangeText={setNotes} multiline />
      {editing && onRemove ? <RemoveLink onPress={onRemove} /> : null}
    </Sheet>
  );
}

function RemoveLink({ onPress }: { onPress: () => void }) {
  const { t } = useTranslation();
  return <Button label={t('fleetManage.removeFromFleet', 'Remove from the fleet')} variant="danger" onPress={onPress} style={{ marginTop: 18 }} />;
}

/** One confirm for every remove, with the server's reason if it refuses (a driver on a load, say). */
export function confirmRemove(opts: {
  title: string; body: string; confirm: string; cancel: string; run: () => Promise<unknown>; onDone: () => void; onError: (msg: string) => void; fallback: string;
}) {
  Alert.alert(opts.title, opts.body, [
    { text: opts.cancel, style: 'cancel' },
    {
      text: opts.confirm,
      style: 'destructive',
      onPress: async () => {
        try { await opts.run(); opts.onDone(); } catch (e) { opts.onError(apiError(e, opts.fallback)); }
      },
    },
  ]);
}

const s = StyleSheet.create({
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  box: { width: 24, height: 24, borderRadius: 7, borderWidth: 1.5, borderColor: colors.inputLine, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  toggleText: { flex: 1, fontSize: 15, color: colors.textBody },
  pickLabel: { fontSize: 13, color: colors.textSecondary, marginBottom: 6 },
});
