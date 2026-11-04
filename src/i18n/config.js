/**
 * i18n configuration.
 *
 * HydroClaw's interface is in English. The strings of the screens that use
 * translation keys live in locales/en; adding a language means translating
 * every page, including the ones that write their text inline today.
 */

import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import enCommon from './locales/en/common.json';
import enSettings from './locales/en/settings.json';
import enAuth from './locales/en/auth.json';
import enSidebar from './locales/en/sidebar.json';
import enChat from './locales/en/chat.json';
import enCodeEditor from './locales/en/codeEditor.json';
import enNews from './locales/en/news.json';

i18n
  .use(initReactI18next)
  .init({
    resources: {
      en: {
        common: enCommon,
        settings: enSettings,
        auth: enAuth,
        sidebar: enSidebar,
        chat: enChat,
        codeEditor: enCodeEditor,
        news: enNews,
      },
    },
    lng: 'en',
    fallbackLng: 'en',
    // Logs missing keys in development.
    debug: import.meta.env.DEV,
    ns: ['common', 'settings', 'auth', 'sidebar', 'chat', 'codeEditor', 'news'],
    defaultNS: 'common',
    keySeparator: '.',
    nsSeparator: ':',
    saveMissing: false,
    interpolation: {
      escapeValue: false, // React already escapes values
    },
    react: {
      useSuspense: true,
      bindI18n: 'languageChanged',
      bindI18nStore: false,
    },
  });

export default i18n;
