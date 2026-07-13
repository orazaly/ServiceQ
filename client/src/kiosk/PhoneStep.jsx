import { useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { fmtPhone } from '../format.js';
import KioskHeader from './KioskHeader.jsx';

export default function PhoneStep({ shopName, onFound, onNew }) {
  const { t } = useI18n();
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const digits = phone.replace(/\D/g, '');
  const ready = digits.length >= 10 && digits.length <= 11;

  const lookUp = async () => {
    setError('');
    setBusy(true);
    try {
      const res = await api(`/api/customers/lookup?phone=${encodeURIComponent(digits)}`);
      if (res.found) onFound(res.customer);
      else onNew(digits);
    } catch {
      setError(t('kiosk.errLookup'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="kiosk">
      <KioskHeader title={shopName} onBack={null} />
      <label className="field field-xl">{t('kiosk.enterPhone')}
        <input
          inputMode="tel"
          autoFocus
          value={phone}
          onChange={(e) => setPhone(fmtPhone(e.target.value))}
        />
      </label>
      {error && <p className="error">{error}</p>}
      <div className="order-bar">
        <button className="btn btn-primary btn-xl" disabled={!ready || busy} onClick={lookUp}>
          {busy ? t('kiosk.submitting') : t('kiosk.lookUp')}
        </button>
      </div>
    </div>
  );
}
