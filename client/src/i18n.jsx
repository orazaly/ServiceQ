import { createContext, useContext, useEffect, useState } from 'react';
import en from './locales/en.json';
import zh from './locales/zh.json';

const dicts = { en, zh };
const I18nContext = createContext(null);

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState(() => localStorage.getItem('yst-lang') || 'en');

  useEffect(() => {
    if (localStorage.getItem('yst-lang')) return;
    fetch('/api/config')
      .then((r) => r.json())
      .then((c) => { if (dicts[c.defaultLanguage]) setLangState(c.defaultLanguage); })
      .catch(() => {});
  }, []);

  const setLang = (l) => { localStorage.setItem('yst-lang', l); setLangState(l); };
  const t = (key) => key.split('.').reduce((o, k) => (o == null ? o : o[k]), dicts[lang]) ?? key;

  return <I18nContext.Provider value={{ lang, setLang, t }}>{children}</I18nContext.Provider>;
}

export const useI18n = () => useContext(I18nContext);
