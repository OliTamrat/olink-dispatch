/**
 * i18n setup — English + Spanish.
 * Language preference persisted in SecureStore.
 */
import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import * as SecureStore from 'expo-secure-store'

import en from '../locales/en.json'
import es from '../locales/es.json'

const LANG_KEY = 'olink_language'

i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, es: { translation: es } },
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
