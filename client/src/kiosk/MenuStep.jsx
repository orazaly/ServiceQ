import { useState } from 'react';
import { useI18n } from '../i18n.jsx';
import { fmtPrice } from '../format.js';
import { priceFor } from './price.js';
import KioskHeader from './KioskHeader.jsx';

const ICONS = {
  package: ['🚿', '🧽', '🚗', '✨', '♨️', '🪞'],
  addon: ['🫧', '🛋️', '🪣', '💨', '🐾', '🔧'],
};

export default function MenuStep({ services, vehicle, cart, setCart, onBack, onNext }) {
  const { t, lang } = useI18n();
  const [tab, setTab] = useState('package');

  const toggle = (id) => setCart(cart.includes(id) ? cart.filter((x) => x !== id) : [...cart, id]);
  const selected = services.filter((s) => cart.includes(s.id));
  const total = selected.reduce((sum, s) => sum + priceFor(s, vehicle.size), 0);
  const hasPackage = selected.some((s) => s.category === 'package');
  const shown = services.filter((s) => s.category === tab);

  return (
    <div className="kiosk">
      <KioskHeader title={vehicle.makeModel} onBack={onBack} />
      <div className="menu-layout">
        <nav className="cat-rail">
          <button className={tab === 'package' ? 'active' : ''} onClick={() => setTab('package')}>{t('kiosk.packages')}</button>
          <button className={tab === 'addon' ? 'active' : ''} onClick={() => setTab('addon')}>{t('kiosk.addons')}</button>
        </nav>
        <div className="svc-grid">
          {shown.map((s, i) => (
            <button
              key={s.id}
              className={`card svc-card ${cart.includes(s.id) ? 'selected' : ''}`}
              onClick={() => toggle(s.id)}
            >
              {cart.includes(s.id) && <span className="check">✓</span>}
              <span className="icon">{ICONS[s.category][i % ICONS[s.category].length]}</span>
              <h3>{lang === 'zh' ? s.nameZh : s.nameEn}</h3>
              <p>{(lang === 'zh' ? s.descriptionZh : s.descriptionEn) || ''}</p>
              <span className="price">{fmtPrice(priceFor(s, vehicle.size))}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="order-bar">
        <span className="summary">{cart.length} {t('kiosk.items')} · {fmtPrice(total)}</span>
        {!hasPackage && <span className="hint">{t('kiosk.needPackageHint')}</span>}
        <button className="btn btn-primary btn-xl" disabled={!hasPackage} onClick={onNext}>{t('kiosk.viewOrder')}</button>
      </div>
    </div>
  );
}
