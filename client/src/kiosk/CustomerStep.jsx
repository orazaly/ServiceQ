import { useState } from 'react';
import { useI18n } from '../i18n.jsx';
import { fmtPhone } from '../format.js';
import { SIZE_LABEL } from '../admin/labels.js';
import KioskHeader from './KioskHeader.jsx';

export default function CustomerStep({ customer, existing, onBack, onPickVehicle, onNewVehicle, onContinue, setCustomer }) {
  const { t } = useI18n();

  if (existing) {
    return (
      <div className="kiosk">
        <KioskHeader title={customer.name} onBack={onBack} />
        <p className="sub">
          {t('kiosk.returningCustomer')} · {fmtPhone(customer.phone)}
          {customer.hasMembership && <span className="badge"> {t('kiosk.member')}</span>}
        </p>
        <h3>{t('kiosk.savedVehicles')}</h3>
        <div className="size-grid">
          {customer.vehicles.map((v) => (
            <button key={v.id} className="card size-card" onClick={() => onPickVehicle(v)}>
              <span className="icon">🚗</span>{v.makeModel}
              <small>{t(SIZE_LABEL[v.size])}</small>
            </button>
          ))}
        </div>
        <div className="order-bar">
          <button className="btn btn-xl" onClick={onNewVehicle}>{t('kiosk.addVehicle')}</button>
        </div>
      </div>
    );
  }

  const ready = customer.name.trim().length > 0;
  return (
    <div className="kiosk">
      <KioskHeader title={t('kiosk.newCustomerTitle')} onBack={onBack} />
      <p className="sub">{fmtPhone(customer.phone)}</p>
      <label className="field">{t('kiosk.customerName')}
        <input autoFocus value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} />
      </label>
      <label className="field">{t('kiosk.email')}
        <input inputMode="email" value={customer.email} onChange={(e) => setCustomer({ ...customer, email: e.target.value })} />
      </label>
      <div className="order-bar">
        <button className="btn btn-primary btn-xl" disabled={!ready} onClick={onNewVehicle}>{t('kiosk.continue')}</button>
      </div>
    </div>
  );
}
