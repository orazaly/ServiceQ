import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { fmtPrice } from '../format.js';

const EMPTY = {
  category: 'package', nameEn: '', nameZh: '', descriptionEn: '', descriptionZh: '',
  priceSedan: 0, priceSuv: 0, priceTruckVan: 0, sortOrder: 0, active: true,
};

function ServiceForm({ initial, onSaved, onCancel }) {
  const { t } = useI18n();
  const [form, setForm] = useState(initial);
  const [error, setError] = useState('');

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const save = async (e) => {
    e.preventDefault();
    setError('');
    const body = {
      ...form,
      priceSedan: Number(form.priceSedan),
      priceSuv: Number(form.priceSuv),
      priceTruckVan: Number(form.priceTruckVan),
      sortOrder: Number(form.sortOrder),
    };
    try {
      if (form.id) await api(`/api/admin/services/${form.id}`, { method: 'PATCH', body });
      else await api('/api/admin/services', { method: 'POST', body });
      onSaved();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <form className="card panel" onSubmit={save}>
      <div className="form-grid">
        <label className="field">{t('admin.category')}
          <select value={form.category} onChange={set('category')}>
            <option value="package">{t('admin.package')}</option>
            <option value="addon">{t('admin.addon')}</option>
          </select>
        </label>
        <label className="field">{t('admin.nameEn')}<input value={form.nameEn} onChange={set('nameEn')} /></label>
        <label className="field">{t('admin.nameZh')}<input value={form.nameZh} onChange={set('nameZh')} /></label>
        <label className="field">{t('admin.descEn')}<input value={form.descriptionEn || ''} onChange={set('descriptionEn')} /></label>
        <label className="field">{t('admin.descZh')}<input value={form.descriptionZh || ''} onChange={set('descriptionZh')} /></label>
        <label className="field">{t('admin.priceSedan')}<input type="number" min="0" value={form.priceSedan} onChange={set('priceSedan')} /></label>
        <label className="field">{t('admin.priceSuv')}<input type="number" min="0" value={form.priceSuv} onChange={set('priceSuv')} /></label>
        <label className="field">{t('admin.priceTruckVan')}<input type="number" min="0" value={form.priceTruckVan} onChange={set('priceTruckVan')} /></label>
        <label className="field">{t('admin.sortOrder')}<input type="number" value={form.sortOrder} onChange={set('sortOrder')} /></label>
        <label className="field">{t('admin.active')}
          <input type="checkbox" checked={!!form.active} onChange={set('active')} style={{ width: 'auto' }} />
        </label>
      </div>
      {error && <p className="error">{error}</p>}
      <button className="btn btn-primary" type="submit">{t('common.save')}</button>{' '}
      <button className="btn" type="button" onClick={onCancel}>{t('common.cancel')}</button>
    </form>
  );
}

export default function Services() {
  const { t } = useI18n();
  const [services, setServices] = useState([]);
  const [editing, setEditing] = useState(null);

  const load = () => api('/api/admin/services').then(setServices).catch(() => {});
  useEffect(() => { load(); }, []);

  const onSaved = () => { setEditing(null); load(); };

  return (
    <div>
      <h2>
        {t('admin.services')}{' '}
        <button className="btn btn-primary" onClick={() => setEditing('new')}>{t('admin.addService')}</button>
      </h2>
      {editing === 'new' && <ServiceForm initial={EMPTY} onSaved={onSaved} onCancel={() => setEditing(null)} />}
      {editing && editing !== 'new' && (
        <ServiceForm
          key={editing.id}
          initial={{
            id: editing.id, category: editing.category,
            nameEn: editing.nameEn, nameZh: editing.nameZh,
            descriptionEn: editing.descriptionEn || '', descriptionZh: editing.descriptionZh || '',
            priceSedan: editing.prices.sedan, priceSuv: editing.prices.suv, priceTruckVan: editing.prices.truckVan,
            sortOrder: editing.sortOrder, active: editing.active,
          }}
          onSaved={onSaved}
          onCancel={() => setEditing(null)}
        />
      )}
      <table className="list">
        <thead>
          <tr>
            <th>{t('admin.category')}</th><th>{t('admin.nameEn')}</th><th>{t('admin.nameZh')}</th>
            <th>{t('admin.priceSedan')}</th><th>{t('admin.priceSuv')}</th><th>{t('admin.priceTruckVan')}</th>
            <th>{t('admin.active')}</th><th></th>
          </tr>
        </thead>
        <tbody>
          {services.map((s) => (
            <tr key={s.id} style={{ opacity: s.active ? 1 : 0.5 }}>
              <td>{t(s.category === 'package' ? 'admin.package' : 'admin.addon')}</td>
              <td>{s.nameEn}</td>
              <td>{s.nameZh}</td>
              <td>{fmtPrice(s.prices.sedan)}</td>
              <td>{fmtPrice(s.prices.suv)}</td>
              <td>{fmtPrice(s.prices.truckVan)}</td>
              <td>{s.active ? '✓' : '—'}</td>
              <td><button className="btn" onClick={() => setEditing(s)}>{t('admin.edit')}</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
