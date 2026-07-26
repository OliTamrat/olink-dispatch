/**
 * i18n — English + Spanish, mirroring the driver app's setup.
 * Dispatchers are often Spanish-speaking (see CLAUDE.md localization scope).
 * Language preference persists in SecureStore. Untranslated keys fall back
 * to English, so screens can be migrated to t() incrementally.
 */
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import * as SecureStore from 'expo-secure-store';

import en from './locales/en.json';
import es from './locales/es.json';

const LANG_KEY = 'olink_language';

i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, es: { translation: es } },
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
