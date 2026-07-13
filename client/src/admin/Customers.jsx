import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { fmtPhone } from '../format.js';

export default function Customers() {
  const { t } = useI18n();
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState([]);

  useEffect(() => {
    const timer = setTimeout(() => {
      api(`/api/admin/customers?search=${encodeURIComponent(search)}`).then(setRows).catch(() => {});
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  return (
    <div>
      <h2>{t('admin.customers')}</h2>
      <p style={{ display: 'flex', gap: 10 }}>
        <input placeholder={t('admin.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
        <Link className="btn btn-primary" to="/admin/customers/new" style={{ whiteSpace: 'nowrap' }}>
          {t('admin.newCustomer')}
        </Link>
      </p>
      <table className="list">
        <thead>
          <tr><th>{t('admin.name')}</th><th>{t('admin.phone')}</th><th>{t('admin.vehicles')}</th></tr>
        </thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.id}>
              <td><Link to={`/admin/customers/${c.id}`}>{c.name}</Link></td>
              <td>{fmtPhone(c.phone)}</td>
              <td>{c.vehicles.map((v) => v.makeModel).join(', ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
