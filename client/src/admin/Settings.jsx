import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';

export default function Settings() {
  const { t } = useI18n();
  const [form, setForm] = useState({ shopName: '', defaultLanguage: 'en', disclaimerEn: '', disclaimerZh: '' });
  const [saved, setSaved] = useState(null);
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '' });
  const [pwMsg, setPwMsg] = useState({ text: '', ok: true });

  useEffect(() => {
    api('/api/admin/settings')
      .then((s) => setForm({
        shopName: s.shopName, defaultLanguage: s.defaultLanguage,
        disclaimerEn: s.disclaimerEn || '', disclaimerZh: s.disclaimerZh || '',
      }))
      .catch(() => {});
  }, []);

  const save = async (e) => {
    e.preventDefault();
    try {
      await api('/api/admin/settings', { method: 'PATCH', body: form });
      setSaved({ text: t('admin.saved'), ok: true });
    } catch (err) {
      setSaved({ text: err.message, ok: false });
    }
  };

  const changePw = async (e) => {
    e.preventDefault();
    try {
      await api('/api/admin/settings/password', { method: 'PUT', body: pw });
      setPwMsg({ text: t('admin.passwordChanged'), ok: true });
      setPw({ currentPassword: '', newPassword: '' });
    } catch (err) {
      setPwMsg({ text: err.message, ok: false });
    }
  };

  return (
    <div>
      <h2>{t('admin.settings')}</h2>
      <form className="card panel" onSubmit={save}>
        <label className="field">{t('admin.shopName')}
          <input value={form.shopName} onChange={(e) => setForm({ ...form, shopName: e.target.value })} />
        </label>
        <label className="field">{t('admin.defaultLanguage')}
          <select value={form.defaultLanguage} onChange={(e) => setForm({ ...form, defaultLanguage: e.target.value })}>
            <option value="en">English</option>
            <option value="zh">中文</option>
          </select>
        </label>
        <label className="field">{t('admin.disclaimerEn')}
          <textarea rows="4" value={form.disclaimerEn} onChange={(e) => setForm({ ...form, disclaimerEn: e.target.value })} />
        </label>
        <label className="field">{t('admin.disclaimerZh')}
          <textarea rows="4" value={form.disclaimerZh} onChange={(e) => setForm({ ...form, disclaimerZh: e.target.value })} />
        </label>
        <button className="btn btn-primary" type="submit">{t('common.save')}</button> {saved && <span className={saved.ok ? 'success' : 'error'}>{saved.text}</span>}
      </form>
      <form className="card panel" onSubmit={changePw}>
        <h3>{t('admin.changePassword')}</h3>
        <label className="field">{t('admin.currentPassword')}
          <input type="password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} />
        </label>
        <label className="field">{t('admin.newPassword')}
          <input type="password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} />
        </label>
        <button className="btn btn-primary" type="submit">{t('admin.changePassword')}</button>{' '}
        <span className={pwMsg.ok ? 'success' : 'error'}>{pwMsg.text}</span>
      </form>
    </div>
  );
}
