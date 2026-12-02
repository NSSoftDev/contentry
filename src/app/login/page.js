'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { gql, setToken, IS_DEMO } from '../../client/api.js';
import { DEMO_EMAIL, DEMO_PASSWORD } from '../../core/seed.js';
import { IconDb } from '../../client/components/Icons.js';

export default function Login() {
  const router = useRouter();
  const [email, setEmail] = useState(IS_DEMO ? DEMO_EMAIL : '');
  const [password, setPassword] = useState(IS_DEMO ? DEMO_PASSWORD : '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { login } = await gql('mutation($e: String!, $p: String!) { login(email: $e, password: $p) { token } }', { e: email, p: password });
      setToken(login.token);
      router.replace('/entries/');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <form className="login-card" onSubmit={submit}>
        <div className="brand" style={{ padding: 0 }}>
          <span className="brand-logo">
            <IconDb size={17} />
          </span>
          Contentry
        </div>
        <div>
          <h1>Вход в CMS</h1>
          <p>Headless CMS с GraphQL API: модели, мультиязычный контент, медиа и вебхуки.</p>
        </div>
        {IS_DEMO && <p style={{ padding: '10px 14px', borderRadius: 12, background: 'rgba(34,211,238,.08)', color: '#a5f3fc', fontSize: 13.5 }}>Демо работает прямо в браузере: данные заполнены, просто нажмите «Войти».</p>}
        <label>
          <div className="field-label">Email</div>
          <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required />
        </label>
        <label>
          <div className="field-label">Пароль</div>
          <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        {error && <div className="error-box">{error}</div>}
        <button className="btn btn-primary" style={{ height: 46 }} disabled={busy}>
          {busy ? 'Вход…' : 'Войти'}
        </button>
      </form>
    </main>
  );
}
