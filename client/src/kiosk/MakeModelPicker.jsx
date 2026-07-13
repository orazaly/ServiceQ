import { useMemo } from 'react';
import { useI18n } from '../i18n.jsx';
import VEHICLES from '../data/vehicles.json';

export default function MakeModelPicker({ make, model, onChange }) {
  const { t } = useI18n();
  const models = useMemo(() => {
    const found = VEHICLES.find((x) => x.make.toLowerCase() === (make || '').trim().toLowerCase());
    return found ? found.models : [];
  }, [make]);

  return (
    <>
      <label className="field">{t('kiosk.make')}
        <input
          list="make-list"
          value={make}
          placeholder={t('kiosk.selectMake')}
          onChange={(e) => onChange({ make: e.target.value, model })}
        />
        <datalist id="make-list">
          {VEHICLES.map((x) => <option key={x.make} value={x.make} />)}
        </datalist>
      </label>
      <label className="field">{t('kiosk.model')}
        <input
          list="model-list"
          value={model}
          placeholder={t('kiosk.selectModel')}
          onChange={(e) => onChange({ make, model: e.target.value })}
        />
        <datalist id="model-list">
          {models.map((m) => <option key={m} value={m} />)}
        </datalist>
      </label>
    </>
  );
}
