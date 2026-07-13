import { useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { fmtPrice, fmtPhone } from '../format.js';
import { priceFor } from './price.js';
import KioskHeader from './KioskHeader.jsx';

export default function ReviewStep({ services, vehicle, cart, setCart, onBack, onDone }) {
  const { t, lang } = useI18n();
  const [info, setInfo] = useState({ name: '', phone: '', email: '', notes: '' });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const selected = services.filter((s) => cart.includes(s.id));
  const total = selected.reduce((sum, s) => sum + priceFor(s, vehicle.size), 0);
  const hasPackage = selected.some((s) => s.category === 'package');
  const phoneDigits = info.phone.replace(/\D/g, '');

  const submit = async () => {
    if (!info.name.trim()) return setError(t('kiosk.errName'));
    if (phoneDigits.length < 10 || phoneDigits.length > 11) return setError(t('kiosk.errPhone'));
    setError('');
    setSubmitting(true);
    try {
      const res = await api('/api/orders', {
        method: 'POST',
        body: {
          customer: { name: info.name.trim(), phone: phoneDigits, email: info.email.trim() },
          vehicle: { makeModel: vehicle.makeModel.trim(), size: vehicle.size },
          serviceIds: cart,
          customerNotes: info.notes.trim(),
        },
      });
      onDone(res.orderId);
    } catch {
      setError(t('kiosk.errSubmit'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="kiosk">
      <KioskHeader title={t('kiosk.yourOrder')} onBack={onBack} />
      <div className="card review-list">
        {selected.map((s) => (
          <div className="review-row" key={s.id}>
            <span className="name">{lang === 'zh' ? s.nameZh : s.nameEn}</span>
            <span>{fmtPrice(priceFor(s, vehicle.size))}</span>
            <button className="x" onClick={() => setCart(cart.filter((id) => id !== s.id))}>✕</button>
          </div>
        ))}
        <div className="review-total"><span>{t('kiosk.total')}</span><span>{fmtPrice(total)}</span></div>
      </div>
      <div className="card review-form">
        <h3>{t('kiosk.yourInfo')}</h3>
        <label className="field">{t('kiosk.name')}
          <input value={info.name} onChange={(e) => setInfo({ ...info, name: e.target.value })} />
        </label>
        <label className="field">{t('kiosk.phone')}
          <input inputMode="tel" value={info.phone} onChange={(e) => setInfo({ ...info, phone: fmtPhone(e.target.value) })} />
        </label>
        <label className="field">{t('kiosk.email')}
          <input inputMode="email" value={info.email} onChange={(e) => setInfo({ ...info, email: e.target.value })} />
        </label>
        <label className="field">{t('kiosk.notes')}
          <input placeholder={t('kiosk.notesPlaceholder')} value={info.notes} onChange={(e) => setInfo({ ...info, notes: e.target.value })} />
        </label>
        {error && <p className="error">{error}</p>}
        <p className="disclaimer">{t('kiosk.priceDisclaimer')}</p>
      </div>
      <div className="order-bar">
        <span className="summary">{fmtPrice(total)}</span>
        {!hasPackage && <span className="hint">{t('kiosk.needPackageHint')}</span>}
        <button className="btn btn-primary btn-xl" disabled={submitting || !hasPackage} onClick={submit}>
          {submitting ? t('kiosk.submitting') : t('kiosk.checkIn')}
        </button>
      </div>
    </div>
  );
}
