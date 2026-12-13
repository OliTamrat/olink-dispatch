/**
 * i18n setup — English + Spanish.
 * Language preference persisted in SecureStore.
 */
import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import * as SecureStore from 'expo-secure-store'

import en from '../locales/en.json'
import es from '../locales/es.json'
import v5En from '../locales/v5.en.json'
import v5Es from '../locales/v5.es.json'

const LANG_KEY = 'olink_language'

i18n.use(initReactI18next).init({
  // v5 screen strings live in their own files under the top-level key "v5".
  resources: { en: { translation: { ...en, ...v5En } }, es: { translation: { ...es, ...v5Es } } },
  lng: 'en',
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
})

// Load saved language on startup
SecureStore.getItemAsync(LANG_KEY).then(lang => {
  if (lang && (lang === 'en' || lang === 'es')) {
    i18n.changeLanguage(lang)
  }
}).catch(() => {})

export async function setLanguage(lang: 'en' | 'es') {
  await i18n.changeLanguage(lang)
  await SecureStore.setItemAsync(LANG_KEY, lang)
}

export default i18n
