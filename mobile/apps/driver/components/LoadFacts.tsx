/**
 * The facts of a load (details, driver instructions, broker contact), shared by
 * the load detail screen and Home's full sheet so the two never drift apart.
 */
import React from 'react';
import { StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import Text from './AppText';
import { SectionLabel, Panel, InfoRow, Notice } from './ui';
import { money } from '../lib/format';
import { colors, textSize, leading } from '../lib/theme';
import type { DriverLoad } from '../lib/api';

export default function LoadFacts({ load }: { load: DriverLoad }) {
  const { t } = useTranslation();
  return (
    <>
      <SectionLabel>{t('loadDetail.loadDetails')}</SectionLabel>
      <Panel>
        {load.commodity ? <InfoRow label={t('loadDetail.commodity')} value={load.commodity} /> : null}
        {load.weight_lbs ? <InfoRow label={t('loadDetail.weight')} value={`${load.weight_lbs.toLocaleString('en-US')} lbs`} /> : null}
        {load.miles != null ? <InfoRow label={t('loadDetail.distance')} value={`${load.miles} mi`} /> : null}
        {load.rate != null ? <InfoRow label={t('loadDetail.rate')} value={money(load.rate)} /> : null}
        {load.rate != null && load.miles ? <InfoRow label={t('pay.perMile', 'per mile')} value={money(load.rate / load.miles, { cents: true })} /> : null}
      </Panel>

      {load.driver_instructions ? (
        <>
          <SectionLabel>{t('loadDetail.driverInstructions')}</SectionLabel>
          <Panel><Text style={s.note}>{load.driver_instructions}</Text></Panel>
        </>
      ) : null}

      <SectionLabel>{t('loadDetail.contact')}</SectionLabel>
      {load.broker_name || load.broker_email || load.broker_phone ? (
        <Panel>
          {load.broker_name ? <InfoRow label={t('loadDetail.broker')} value={load.broker_name} /> : null}
          {load.broker_email ? <InfoRow label={t('loadDetail.email')} value={load.broker_email} /> : null}
          {load.broker_phone ? <InfoRow label={t('loadDetail.phone')} value={load.broker_phone} /> : null}
        </Panel>
      ) : (
        <Notice tone="info">{t('loadDetail.noBrokerContact')}</Notice>
      )}
    </>
  );
}

const s = StyleSheet.create({
  note: { fontSize: textSize.body, color: colors.textBody, lineHeight: leading.body, padding: 16 },
});
