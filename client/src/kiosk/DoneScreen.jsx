import { useI18n } from '../i18n.jsx';

export default function DoneScreen({ ticket, onNew }) {
  const { t } = useI18n();
  return (
    <div className="done-screen">
      <span className="big">✅</span>
      <h1>{t('kiosk.checkedIn')}</h1>
      <p>{t('kiosk.ticket')}</p>
      <div className="ticket">#{ticket}</div>
      <p>{t('kiosk.pleaseWait')}</p>
      <button className="btn btn-primary btn-xl" onClick={onNew}>{t('kiosk.newOrder')}</button>
    </div>
  );
}
