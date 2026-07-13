import { Routes, Route } from 'react-router-dom';
import KioskApp from './kiosk/KioskApp.jsx';
import { useI18n } from './i18n.jsx';

function Placeholder({ label }) {
  const { lang, setLang, t } = useI18n();
  return (
    <div style={{ padding: 40 }}>
      <h1>{label}</h1>
      <p>{t('common.loading')}</p>
      <button className="lang-toggle" onClick={() => setLang(lang === 'en' ? 'zh' : 'en')}>
        {lang === 'en' ? '中文' : 'EN'}
      </button>
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<KioskApp />} />
      <Route path="/admin/*" element={<Placeholder label="Admin" />} />
    </Routes>
  );
}
