import { useI18n } from '../i18n.jsx';
import KioskHeader from './KioskHeader.jsx';
import { downscaleImage } from './image.js';

const ANGLES = [
  { key: 'front', labelKey: 'kiosk.angleFront' },
  { key: 'rear', labelKey: 'kiosk.angleRear' },
  { key: 'left', labelKey: 'kiosk.angleLeft' },
  { key: 'right', labelKey: 'kiosk.angleRight' },
];

export default function InspectionStep({ photos, setPhotos, notes, setNotes, onBack, onNext }) {
  const { t } = useI18n();

  const add = async (file, label) => {
    if (!file) return;
    const blob = await downscaleImage(file);
    const url = URL.createObjectURL(blob);
    setPhotos((prev) => [...prev, { id: `${Date.now()}-${Math.random()}`, blob, url, label }]);
  };
  const remove = (id) => setPhotos((prev) => {
    const p = prev.find((x) => x.id === id);
    if (p) URL.revokeObjectURL(p.url);
    return prev.filter((x) => x.id !== id);
  });

  const tile = (labelText, label) => (
    <label className="card angle-tile">
      📷 {labelText}
      <input type="file" accept="image/*" capture="environment" hidden
        onChange={(e) => { add(e.target.files[0], label); e.target.value = ''; }} />
    </label>
  );

  return (
    <div className="kiosk">
      <KioskHeader title={t('kiosk.inspection')} onBack={onBack} />
      <div className="angle-grid">
        {ANGLES.map((a) => <span key={a.key}>{tile(t(a.labelKey), a.key)}</span>)}
        {tile(t('kiosk.addPhoto'), 'other')}
      </div>
      <div className="photo-thumbs">
        {photos.map((p) => (
          <div key={p.id} className="thumb">
            <img src={p.url} alt={p.label} />
            <button className="x" onClick={() => remove(p.id)}>✕</button>
          </div>
        ))}
      </div>
      <label className="field">{t('kiosk.inspectionNotes')}
        <textarea rows="3" value={notes} placeholder={t('kiosk.inspectionNotesPlaceholder')}
          onChange={(e) => setNotes(e.target.value)} />
      </label>
      <div className="order-bar">
        <button className="btn btn-primary btn-xl" onClick={onNext}>{t('common.next')}</button>
      </div>
    </div>
  );
}
