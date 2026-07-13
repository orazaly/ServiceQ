import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';

export default function AdminLayout() {
  const { t, lang, setLang } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const [me, setMe] = useState(null);

  useEffect(() => {
    api('/api/admin/me')
      .then((data) => {
        if (!data.loggedIn) navigate('/admin/login');
        else setMe(data);
      })
      .catch(() => navigate('/admin/login'));
  }, [location.pathname, navigate]);

  if (!me) return <div className="admin"><p>{t('common.loading')}</p></div>;

  const logout = async () => {
    await api('/api/admin/logout', { method: 'POST' });
    navigate('/admin/login');
  };

  return (
    <div className="admin">
      <nav className="admin-nav">
        <span className="brand">YST Admin</span>
        <NavLink to="/admin" end>{t('admin.queue')}</NavLink>
        <NavLink to="/admin/customers">{t('admin.customers')}</NavLink>
        <NavLink to="/admin/services">{t('admin.services')}</NavLink>
        <NavLink to="/admin/settings">{t('admin.settings')}</NavLink>
        <span className="spacer" />
        <button className="lang-toggle" onClick={() => setLang(lang === 'en' ? 'zh' : 'en')}>
          {lang === 'en' ? '中文' : 'EN'}
        </button>
        <button className="btn" onClick={logout}>{t('admin.logout')}</button>
      </nav>
      {!me.passwordChanged && <div className="banner-warn">{t('admin.passwordWarning')}</div>}
      <Outlet />
    </div>
  );
}
