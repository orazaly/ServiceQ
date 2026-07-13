import { useI18n } from '../i18n.jsx';
import { fmtPrice, fmtPhone } from '../format.js';
import { priceFor } from './price.js';
import KioskHeader from './KioskHeader.jsx';

export default function ReviewStep({ services, customer, vehicle, cart, setCart, onBack, onNext }) {
  const { t, lang } = useI18n();
  const selected = services.filter((s) => cart.includes(s.id));
  const total = selected.reduce((sum, s) => sum + priceFor(s, vehicle.size), 0);
  const hasPackage = selected.some((s) => s.category === 'package');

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
        <p className="disclaimer">{t('kiosk.priceDisclaimer')}</p>
      </div>
      <div className="order-bar">
        <span className="summary">{fmtPrice(total)}</span>
        {!hasPackage && <span className="hint">{t('kiosk.needPackageHint')}</span>}
        <button className="btn btn-primary btn-xl" disabled={!hasPackage} onClick={onNext}>{t('common.next')}</button>
      </div>
    </div>
  );
}
