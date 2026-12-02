'use client';
import { useState } from 'react';
import { Shell, useProject } from '../../client/components/Shell.js';
import { gql, IS_DEMO, endpointUrl, setToken } from '../../client/api.js';
import { useGql, useToast, Avatar } from '../../client/components/ui.js';
import { IconCopy, IconRefresh, IconTrash } from '../../client/components/Icons.js';

function Settings() {
  const toast = useToast();
  const { project, me, refresh } = useProject();
  const [name, setName] = useState(project.name);
  const { data } = useGql('{ users { id name email role color } }', null, []);
  const isAdmin = me.role === 'admin';

  async function saveName() {
    try {
      await gql('mutation($i: JSON!) { saveProject(input: $i) { name } }', { i: { name } });
      toast('Название сохранено');
      refresh();
    } catch (e) {
      toast(e.message, 'error');
    }
  }
  async function regenerate() {
    if (!window.confirm('Старый токен перестанет работать. Продолжить?')) return;
    try {
      await gql('mutation { regenerateDeliveryToken { name } }');
      toast('Новый токен создан');
      refresh();
    } catch (e) {
      toast(e.message, 'error');
    }
  }
  async function resetDemo() {
    if (!window.confirm('Сбросить все демо-данные к исходным?')) return;
    const { resetDemo: reset } = await import('../../client/demo-engine.js');
    reset();
    setToken(null);
    window.location.href = `${process.env.NEXT_PUBLIC_BASE_PATH || ''}/login/`;
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Настройки</h1>
          <p>Проект, доступ к API и команда.</p>
        </div>
      </header>
      <div className="settings-grid">
        <section className="panel panel-pad" style={{ display: 'grid', gap: 14 }}>
          <h2 className="panel-title" style={{ margin: 0 }}>Проект</h2>
          <label>
            <div className="field-label">Название</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} disabled={!isAdmin} />
              <button type="button" className="btn" onClick={saveName} disabled={!isAdmin || name === project.name}>
                OK
              </button>
            </div>
          </label>
          <div>
            <div className="field-label">GraphQL endpoint</div>
            <div className="endpoint" style={{ minWidth: 0 }}>{endpointUrl()}</div>
          </div>
          {IS_DEMO && (
            <button type="button" className="btn btn-danger" onClick={resetDemo}>
              <IconTrash size={16} /> Сбросить демо-данные
            </button>
          )}
        </section>
        <section className="panel panel-pad" style={{ display: 'grid', gap: 14 }}>
          <h2 className="panel-title" style={{ margin: 0 }}>Токен Content API</h2>
          <p className="muted" style={{ margin: 0, fontSize: 13.5 }}>
            Даёт сайту доступ на чтение опубликованного контента. Передавайте его в заголовке <code>Authorization: Bearer …</code>.
          </p>
          <div className="token-box">
            <input className="input" readOnly value={project.deliveryToken || ''} aria-label="Delivery token" />
            <button
              type="button"
              className="btn"
              onClick={() => {
                navigator.clipboard?.writeText(project.deliveryToken);
                toast('Токен скопирован');
              }}
              aria-label="Копировать"
            >
              <IconCopy size={16} />
            </button>
            {isAdmin && (
              <button type="button" className="btn" onClick={regenerate} aria-label="Перевыпустить">
                <IconRefresh size={16} />
              </button>
            )}
          </div>
          <pre className="json-view">{`fetch('${endpointUrl().startsWith('http') ? endpointUrl() : 'https://cms.example.com/api/graphql'}', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    Authorization: 'Bearer ${(project.deliveryToken || '').slice(0, 12)}…',
  },
  body: JSON.stringify({ query: '{ articles { title slug } }' }),
});`}</pre>
        </section>
        <section className="panel panel-pad">
          <h2 className="panel-title">Команда</h2>
          {data?.users.map((u) => (
            <div key={u.id} className="user-row" style={{ padding: '8px 0' }}>
              <Avatar user={u} size={32} />
              <span>
                {u.name} {u.id === me.id && <span className="muted">(вы)</span>}
                <small>{u.email}</small>
              </span>
              <span className={`badge ${u.role === 'admin' ? 'badge-REVIEW' : 'badge-model'}`}>{u.role === 'admin' ? 'Администратор' : 'Редактор'}</span>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}

export default function SettingsPage() {
  return (
    <Shell>
      <Settings />
    </Shell>
  );
}
