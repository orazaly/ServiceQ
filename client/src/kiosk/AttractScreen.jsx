import { useI18n } from '../i18n.jsx';

export default function AttractScreen({ shopName, onStart }) {
  const { setLang, t } = useI18n();
  const pick = (lang) => { setLang(lang); onStart(); };
  return (
    <div className="attract">
      <div className="attract-logo">🚗✨</div>
      <h1>{shopName}</h1>
      <p className="attract-sub">{t('kiosk.touchToStart')}</p>
      <div className="attract-langs">
        <button className="btn btn-xl" onClick={() => pick('en')}>English</button>
        <button className="btn btn-xl" onClick={() => pick('zh')}>中文</button>
      </div>
    </div>
  );
}
