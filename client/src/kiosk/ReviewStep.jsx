import { useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { fmtPrice, fmtPhone } from '../format.js';
import { priceFor } from './price.js';
import KioskHeader from './KioskHeader.jsx';

export default function ReviewStep({ services, customer, vehicle, cart, setCart, onBack, onDone }) {
  const { t, lang } = useI18n();
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const selected = services.filter((s) => cart.includes(s.id));
  const total = selected.reduce((sum, s) => sum + priceFor(s, vehicle.size), 0);
  const hasPackage = selected.some((s) => s.category === 'package');

  const submit = async () => {
    setError('');
    setSubmitting(true);
    try {
      const res = await api('/api/orders', {
        method: 'POST',
        body: {
          customer: { name: customer.name.trim(), phone: customer.phone, email: (customer.email || '').trim() },
          vehicle: { makeModel: vehicle.makeModel.trim(), make: vehicle.make || null, model: vehicle.model || null, size: vehicle.size },
          serviceIds: cart,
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
        <h3>{customer.name} · {fmtPhone(customer.phone)}</h3>
        <p>{vehicle.makeModel}</p>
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
