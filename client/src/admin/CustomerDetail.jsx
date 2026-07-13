import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { fmtPrice } from '../format.js';
import { STATUS_LABEL, SIZE_LABEL } from './labels.js';

export default function CustomerDetail({ isNew = false }) {
  const { t, lang } = useI18n();
  const { id } = useParams();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', phone: '', email: '', notes: '' });
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    if (isNew) return;
    api(`/api/admin/customers/${id}`).then((d) => {
      setDetail(d);
      setForm({ name: d.name, phone: d.phone, email: d.email || '', notes: d.notes || '' });
    });
  }, [id, isNew]);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const save = async (e) => {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      if (isNew) {
        const created = await api('/api/admin/customers', { method: 'POST', body: form });
        navigate(`/admin/customers/${created.id}`);
      } else {
        const updated = await api(`/api/admin/customers/${id}`, { method: 'PATCH', body: form });
        setDetail({ ...detail, ...updated });
        setMsg(t('admin.saved'));
      }
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <p><Link to="/admin/customers">← {t('admin.customers')}</Link></p>
      <form className="card panel" onSubmit={save}>
        <h3>{isNew ? t('admin.newCustomer') : form.name}</h3>
        <div className="form-grid">
          <label className="field">{t('admin.name')}<input value={form.name} onChange={set('name')} /></label>
          <label className="field">{t('admin.phone')}<input value={form.phone} onChange={set('phone')} /></label>
          <label className="field">{t('admin.email')}<input value={form.email} onChange={set('email')} /></label>
          <label className="field">{t('admin.notes')}<input value={form.notes} onChange={set('notes')} /></label>
        </div>
        {error && <p className="error">{error}</p>}
        <button className="btn btn-primary" type="submit">{t('common.save')}</button> <span className="success">{msg}</span>
      </form>
      {detail && (
        <>
          <div className="card panel">
            <h3>{t('admin.vehicles')}</h3>
            {detail.vehicles.map((v) => (
              <p key={v.id}>{v.makeModel} <span className="badge">{t(SIZE_LABEL[v.size])}</span></p>
            ))}
          </div>
          <div className="card panel">
            <h3>{t('admin.history')} — {t('admin.lifetimeTotal')}: {fmtPrice(detail.lifetimeTotal)}</h3>
            {detail.orders.length === 0 && <p>{t('admin.noOrders')}</p>}
            {detail.orders.map((o) => (
              <p key={o.id}>
                <Link to={`/admin/orders/${o.id}`}>#{o.id}</Link> · {o.createdAt.slice(0, 10)} ·{' '}
                <span className={`badge ${o.status}`}>{t(STATUS_LABEL[o.status])}</span> · {fmtPrice(o.total)}
                <br />
                <small>{o.items.map((i) => (lang === 'zh' ? i.nameZh : i.nameEn)).join(', ')}</small>
              </p>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
