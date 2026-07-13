import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { fmtPrice } from '../format.js';
import { STATUS_LABEL } from './labels.js';

const COLUMNS = ['waiting', 'in_progress', 'done'];

export default function Queue() {
  const { t } = useI18n();
  const [orders, setOrders] = useState([]);

  useEffect(() => {
    let alive = true;
    const load = () => api('/api/admin/orders').then((data) => { if (alive) setOrders(data); }).catch(() => {});
    load();
    const timer = setInterval(load, 5000);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  return (
    <div>
      <h2>{t('admin.queue')}</h2>
      <div className="board">
        {COLUMNS.map((col) => (
          <div key={col}>
            <h3>{t(STATUS_LABEL[col])} ({orders.filter((o) => o.status === col).length})</h3>
            {orders.filter((o) => o.status === col).map((o) => (
              <Link className="card order-card" key={o.id} to={`/admin/orders/${o.id}`}>
                <div className="top"><span>#{o.id}</span><span>{fmtPrice(o.total)}</span></div>
                <div className="sub">{o.customer.name} · {o.vehicle.makeModel}</div>
                <div className="sub">{o.createdAt.slice(11, 16)} · {o.items.length} {t('kiosk.items')}</div>
              </Link>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
