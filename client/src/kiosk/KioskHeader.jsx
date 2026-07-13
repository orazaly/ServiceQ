import { useI18n } from '../i18n.jsx';

export default function KioskHeader({ title, onBack }) {
  const { t, lang, setLang } = useI18n();
  return (
    <header className="kiosk-header">
      <button className="btn" onClick={onBack}>← {t('common.back')}</button>
      <h2>{title}</h2>
      <button className="lang-toggle" onClick={() => setLang(lang === 'en' ? 'zh' : 'en')}>
        {lang === 'en' ? '中文' : 'EN'}
      </button>
    </header>
  );
}
