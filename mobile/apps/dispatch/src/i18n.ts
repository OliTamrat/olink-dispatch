/**
 * i18n — English + Spanish, mirroring the driver app's setup.
 * Dispatchers are often Spanish-speaking (see AGENTS.md localization scope).
 * Language preference persists in SecureStore. Untranslated keys fall back
 * to English, so screens can be migrated to t() incrementally.
 */
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import * as SecureStore from 'expo-secure-store';

import en from './locales/en.json';
import es from './locales/es.json';
import listEn from './locales/list.en.json';
import listEs from './locales/list.es.json';
import tabsEn from './locales/v5tabs.en.json';
import tabsEs from './locales/v5tabs.es.json';
import moreEn from './locales/v5more.en.json';
import moreEs from './locales/v5more.es.json';
import manageEn from './locales/manage.en.json';
import manageEs from './locales/manage.es.json';
import loadsEn from './locales/loads.en.json';
import loadsEs from './locales/loads.es.json';
import invoiceEn from './locales/invoice.en.json';
import invoiceEs from './locales/invoice.es.json';
import brokerEn from './locales/broker.en.json';
import brokerEs from './locales/broker.es.json';
import ownerEn from './locales/owner.en.json';
import ownerEs from './locales/owner.es.json';
import rateconEn from './locales/ratecon.en.json';
import rateconEs from './locales/ratecon.es.json';
import fraudEn from './locales/fraud.en.json';
import fraudEs from './locales/fraud.es.json';

const LANG_KEY = 'olink_language';

i18n.use(initReactI18next).init({
  // v5 screen strings live in their own files under their own top-level key.
  resources: {
    en: { translation: { ...en, ...listEn, ...tabsEn, ...moreEn, ...manageEn, ...loadsEn, ...invoiceEn, ...brokerEn, ...ownerEn, ...rateconEn, ...fraudEn } },
    es: { translation: { ...es, ...listEs, ...tabsEs, ...moreEs, ...manageEs, ...loadsEs, ...invoiceEs, ...brokerEs, ...ownerEs, ...rateconEs, ...fraudEs } },
  },
  lng: 'en',
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});

SecureStore.getItemAsync(LANG_KEY)
  .then((lang) => {
    if (lang === 'en' || lang === 'es') i18n.changeLanguage(lang);
  })
  .catch(() => {});

export async function setLanguage(lang: 'en' | 'es') {
  await i18n.changeLanguage(lang);
  await SecureStore.setItemAsync(LANG_KEY, lang);
}

export default i18n;
