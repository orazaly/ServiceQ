import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { fmtPrice, fmtPhone } from '../format.js';
import { priceFor } from '../kiosk/price.js';
import { STATUS_LABEL, SIZE_LABEL } from './labels.js';

const ACTIONS = {
  waiting: [['in_progress', 'admin.startJob'], ['cancelled', 'admin.cancelOrder']],
  in_progress: [['done', 'admin.markDone'], ['cancelled', 'admin.cancelOrder']],
  done: [['in_progress', 'admin.reopen']],
  cancelled: [['waiting', 'admin.reopen']],
};

export default function OrderDetail() {
  const { t, lang } = useI18n();
  const { id } = useParams();
  const [order, setOrder] = useState(null);
  const [items, setItems] = useState([]);
  const [staffNotes, setStaffNotes] = useState('');
  const [services, setServices] = useState([]);
  const [addId, setAddId] = useState('');
  const [msg, setMsg] = useState(null);

  useEffect(() => {
    api(`/api/admin/orders/${id}`).then((o) => {
      setOrder(o);
      setItems(o.items);
      setStaffNotes(o.staffNotes || '');
    });
    api('/api/services').then(setServices).catch(() => {});
  }, [id]);

  if (!order) return <p>{t('common.loading')}</p>;

  // PATCH/PUT order responses (orderJson) omit `photos` — only GET /:id includes them.
  // Preserve the already-loaded photos so thumbnails don't vanish after a save/status action.
  const applyOrder = (o) => { setOrder((prev) => ({ ...o, photos: o.photos ?? prev?.photos })); setItems(o.items); };
  const setStatus = async (status) => {
    try {
      applyOrder(await api(`/api/admin/orders/${id}`, { method: 'PATCH', body: { status } }));
      setMsg(null);
    } catch (err) {
      setMsg({ text: err.message, ok: false });
    }
  };
  const saveNotes = async () => {
    try {
      applyOrder(await api(`/api/admin/orders/${id}`, { method: 'PATCH', body: { staffNotes } }));
      setMsg({ text: t('admin.saved'), ok: true });
    } catch (err) {
      setMsg({ text: err.message, ok: false });
    }
  };
  const saveItems = async () => {
    try {
      applyOrder(await api(`/api/admin/orders/${id}/items`, { method: 'PUT', body: { items } }));
      setMsg({ text: t('admin.saved'), ok: true });
    } catch (err) {
      setMsg({ text: err.message, ok: false });
    }
  };
  const addItem = () => {
    const svc = services.find((s) => s.id === Number(addId));
    if (!svc) return;
    setItems([...items, { serviceId: svc.id, nameEn: svc.nameEn, nameZh: svc.nameZh, price: priceFor(svc, order.vehicle.size) }]);
  };

  return (
    <div>
      <p><Link to="/admin">← {t('admin.queue')}</Link></p>
      <h2>
        {t('admin.ticket')} #{order.id}{' '}
        <span className={`badge ${order.status}`}>{t(STATUS_LABEL[order.status])}</span>
      </h2>
      <div className="detail-grid">
        <div>
          <div className="card panel">
            <h3>{t('admin.customer')}</h3>
            <p>{order.customer.name} · {fmtPhone(order.customer.phone)}</p>
            <p>{order.vehicle.makeModel} ({t(SIZE_LABEL[order.vehicle.size])})</p>
            {order.customerNotes && <p><strong>{t('admin.customerNotes')}:</strong> {order.customerNotes}</p>}
          </div>
          {(order.photos?.length > 0 || order.hasSignature || order.inspectionNotes) && (
            <div className="card panel">
              <h3>{t('admin.inspection')}</h3>
              {order.inspectionNotes && <p>{order.inspectionNotes}</p>}
              {order.photos?.length > 0 && (
                <div className="photo-thumbs">
                  {order.photos.map((p) => (
                    <a key={p.id} href={`/api/admin/orders/${order.id}/photos/${p.id}`} target="_blank" rel="noreferrer">
                      <img src={`/api/admin/orders/${order.id}/photos/${p.id}`} alt={p.label || 'photo'} />
                    </a>
                  ))}
                </div>
              )}
              {order.hasSignature && (
                <p><strong>{t('admin.signature')}:</strong><br />
                  <img className="sig-view" src={`/api/admin/orders/${order.id}/signature`} alt="signature" />
                </p>
              )}
              {order.signedAt && <p><small>{t('admin.signedAt')}: {order.signedAt}</small></p>}
              {order.disclaimerText && <p><small><strong>{t('admin.disclaimer')}:</strong> {order.disclaimerText}</small></p>}
            </div>
          )}
          <div className="card panel">
            <h3>{t('admin.staffNotes')}</h3>
            <textarea rows="3" value={staffNotes} onChange={(e) => setStaffNotes(e.target.value)} />
            <p><button className="btn" onClick={saveNotes}>{t('admin.saveNotes')}</button></p>
          </div>
          <div className="status-row">
            {ACTIONS[order.status].map(([status, key]) => (
              <button
                key={status}
                className={status === 'cancelled' ? 'btn btn-danger' : 'btn btn-primary'}
                onClick={() => setStatus(status)}
              >{t(key)}</button>
            ))}
          </div>
        </div>
        <div className="card panel">
          <h3>{t('admin.items')} — {fmtPrice(items.reduce((s, i) => s + Number(i.price || 0), 0))}</h3>
          {items.map((it, idx) => (
            <div className="item-row" key={idx}>
              <span className="name">{lang === 'zh' ? it.nameZh : it.nameEn}</span>
              <input
                className="price-input" type="number" min="0" step="1" value={it.price}
                onChange={(e) => setItems(items.map((x, i) => (i === idx ? { ...x, price: Number(e.target.value) } : x)))}
              />
              <button className="x" onClick={() => setItems(items.filter((_, i) => i !== idx))}>✕</button>
            </div>
          ))}
          <div className="item-row">
            <select className="name" value={addId} onChange={(e) => setAddId(e.target.value)}>
              <option value="">—</option>
              {services.map((s) => (
                <option key={s.id} value={s.id}>{lang === 'zh' ? s.nameZh : s.nameEn}</option>
              ))}
            </select>
            <button className="btn" onClick={addItem}>{t('admin.addItem')}</button>
          </div>
          <p>
            <button className="btn btn-primary" onClick={saveItems} disabled={items.length === 0}>{t('admin.saveItems')}</button>{' '}
            {msg && <span className={msg.ok ? 'success' : 'error'}>{msg.text}</span>}
          </p>
        </div>
      </div>
    </div>
  );
}
