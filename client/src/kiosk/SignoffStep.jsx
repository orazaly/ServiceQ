import { useEffect, useState } from 'react';
import { apiForm } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { fmtPrice, fmtPhone } from '../format.js';
import { priceFor } from './price.js';
import KioskHeader from './KioskHeader.jsx';
import SignaturePad from './SignaturePad.jsx';

export default function SignoffStep({ services, customer, vehicle, cart, photos, inspectionNotes, onBack, onDone }) {
  const { t, lang } = useI18n();
  const [disclaimer, setDisclaimer] = useState('');
  const [sigBlob, setSigBlob] = useState(null);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const selected = services.filter((s) => cart.includes(s.id));
  const total = selected.reduce((sum, s) => sum + priceFor(s, vehicle.size), 0);

  useEffect(() => {
    fetch('/api/disclaimer').then((r) => r.json())
      .then((d) => setDisclaimer(lang === 'zh' ? d.zh : d.en)).catch(() => {});
  }, [lang]);

  const submit = async () => {
    if (!sigBlob) return setError(t('kiosk.errSign'));
    setError(''); setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('payload', JSON.stringify({
        customer: { name: customer.name.trim(), phone: customer.phone, email: (customer.email || '').trim() },
        vehicle: { makeModel: vehicle.makeModel.trim(), make: vehicle.make || null, model: vehicle.model || null, size: vehicle.size },
        serviceIds: cart,
        inspectionNotes: (inspectionNotes || '').trim(),
        disclaimerLang: lang,
      }));
      fd.append('signature', sigBlob, 'signature.png');
      photos.forEach((p) => fd.append('photos', p.blob, `${p.label}.jpg`));
      fd.append('labels', JSON.stringify(photos.map((p) => p.label || null)));
      const res = await apiForm('/api/orders', fd);
      onDone(res.orderId);
    } catch {
      setError(t('kiosk.errSubmit'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="kiosk">
      <KioskHeader title={t('kiosk.signoff')} onBack={onBack} />
      <div className="card review-list">
        {selected.map((s) => (
          <div className="review-row" key={s.id}>
            <span className="name">{lang === 'zh' ? s.nameZh : s.nameEn}</span>
            <span>{fmtPrice(priceFor(s, vehicle.size))}</span>
          </div>
        ))}
        <div className="review-total"><span>{t('kiosk.total')}</span><span>{fmtPrice(total)}</span></div>
      </div>
      <p className="sub">{customer.name} · {fmtPhone(customer.phone)} · {vehicle.makeModel}</p>
      <div className="card disclaimer-box"><p>{disclaimer}</p></div>
      <SignaturePad onChange={setSigBlob} />
      {error && <p className="error">{error}</p>}
      <div className="order-bar">
        <span className="summary">{fmtPrice(total)}</span>
        <button className="btn btn-primary btn-xl" disabled={submitting || !sigBlob} onClick={submit}>
          {submitting ? t('kiosk.submitting') : t('kiosk.completeCheckIn')}
        </button>
      </div>
    </div>
  );
}
