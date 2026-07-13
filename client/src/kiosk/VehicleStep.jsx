import { useI18n } from '../i18n.jsx';
import KioskHeader from './KioskHeader.jsx';
import MakeModelPicker from './MakeModelPicker.jsx';

const SIZES = [
  { key: 'sedan', icon: '🚗', labelKey: 'kiosk.sizeSedan' },
  { key: 'suv', icon: '🚙', labelKey: 'kiosk.sizeSuv' },
  { key: 'truck_van', icon: '🛻', labelKey: 'kiosk.sizeTruckVan' },
];

export default function VehicleStep({ vehicle, setVehicle, onBack, onNext }) {
  const { t } = useI18n();
  const setMakeModel = ({ make, model }) =>
    setVehicle({ ...vehicle, make, model, makeModel: `${make} ${model}`.trim() });
  const ready = vehicle.size && vehicle.makeModel.trim();
  return (
    <div className="kiosk">
      <KioskHeader title={t('kiosk.chooseVehicle')} onBack={onBack} />
      <div className="size-grid">
        {SIZES.map((s) => (
          <button
            key={s.key}
            className={`card size-card ${vehicle.size === s.key ? 'selected' : ''}`}
            onClick={() => setVehicle({ ...vehicle, size: s.key })}
          >
            <span className="icon">{s.icon}</span>{t(s.labelKey)}
          </button>
        ))}
      </div>
      <MakeModelPicker make={vehicle.make} model={vehicle.model} onChange={setMakeModel} />
      <div className="order-bar">
        <button className="btn btn-primary btn-xl" disabled={!ready} onClick={onNext}>{t('common.next')}</button>
      </div>
    </div>
  );
}
