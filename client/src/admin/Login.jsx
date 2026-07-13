import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';

export default function Login({ onSuccess }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    try {
      await api('/api/admin/login', { method: 'POST', body: { username, password } });
      if (onSuccess) onSuccess(); else navigate('/admin');
    } catch {
      setError(t('admin.loginFailed'));
    }
  };

  return (
    <form className="card login-box" onSubmit={submit}>
      <h2>{t('admin.login')}</h2>
      <label className="field">{t('admin.username')}
        <input value={username} onChange={(e) => setUsername(e.target.value)} />
      </label>
      <label className="field">{t('admin.password')}
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      {error && <p className="error">{error}</p>}
      <button className="btn btn-primary" type="submit">{t('admin.signIn')}</button>
    </form>
  );
}
