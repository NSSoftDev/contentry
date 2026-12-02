'use client';
import { useState } from 'react';
import { Shell, useProject } from '../../client/components/Shell.js';
import { gql, IS_DEMO } from '../../client/api.js';
import { useGql, useToast, Modal, Switch, Spinner, timeAgo } from '../../client/components/ui.js';
import { IconPlus, IconZap, IconPlay, IconTrash, IconPen } from '../../client/components/Icons.js';
import { WEBHOOK_EVENTS } from '../../core/webhooks.js';

const Q = `{
  webhooks { id name url events models enabled secret createdAt }
  webhookDeliveries(first: 25) { id webhookName event entryTitle status ok durationMs at error simulated }
}`;

function WebhookForm({ initial, models, onClose, onSaved }) {
  const toast = useToast();
  const [w, setW] = useState(() => initial || { name: '', url: 'https://', events: ['entry.publish'], models: [], enabled: true });
  const [busy, setBusy] = useState(false);
  const toggle = (key, value) => setW((x) => ({ ...x, [key]: x[key].includes(value) ? x[key].filter((v) => v !== value) : [...x[key], value] }));
  async function save() {
    setBusy(true);
    try {
      const { id, name, url, events, models: m, enabled } = w;
      await gql('mutation($i: JSON!) { saveWebhook(input: $i) { id } }', { i: { id, name, url, events, models: m, enabled } });
      toast(initial ? 'Вебхук сохранён' : 'Вебхук создан');
      onSaved();
    } catch (e) {
      toast(e.message, 'error');
      setBusy(false);
    }
  }
  return (
    <Modal
      title={initial ? `Вебхук «${initial.name}»` : 'Новый вебхук'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>Отмена</button>
          <button type="button" className="btn btn-primary" onClick={save} disabled={busy}>Сохранить</button>
        </>
      }
    >
      <label>
        <div className="field-label">Название</div>
        <input className="input" value={w.name} onChange={(e) => setW({ ...w, name: e.target.value })} placeholder="Пересборка сайта" />
      </label>
      <label>
        <div className="field-label">URL (https)</div>
        <input className="input mono" value={w.url} onChange={(e) => setW({ ...w, url: e.target.value })} />
      </label>
      <div>
        <div className="field-label">События</div>
        <div className="check-grid">
          {Object.entries(WEBHOOK_EVENTS).map(([k, label]) => (
            <label key={k} className="check">
              <input type="checkbox" checked={w.events.includes(k)} onChange={() => toggle('events', k)} /> {label}
            </label>
          ))}
        </div>
      </div>
      <div>
        <div className="field-label">Модели (пусто — все)</div>
        <div className="chips">
          {models.map((m) => (
            <button key={m.apiId} type="button" className={`chip${w.models.includes(m.apiId) ? ' is-active' : ''}`} style={{ height: 30 }} onClick={() => toggle('models', m.apiId)}>
              {m.name}
            </button>
          ))}
        </div>
      </div>
      <p className="field-hint" style={{ margin: 0 }}>
        Каждый запрос подписан: заголовок <code>X-Contentry-Signature: sha256=…</code> — HMAC тела запроса с секретом вебхука.
      </p>
    </Modal>
  );
}

function Webhooks() {
  const toast = useToast();
  const { models } = useProject();
  const { data, loading, reload } = useGql(Q, null, []);
  const [form, setForm] = useState(null);

  async function toggleEnabled(w) {
    try {
      await gql('mutation($i: JSON!) { saveWebhook(input: $i) { id } }', { i: { id: w.id, name: w.name, url: w.url, events: w.events, models: w.models, enabled: !w.enabled } });
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  }
  async function test(w) {
    try {
      const { testWebhook } = await gql('mutation($id: ID!) { testWebhook(id: $id) { status ok durationMs error } }', { id: w.id });
      toast(testWebhook.ok ? `Тест: ${testWebhook.status} за ${testWebhook.durationMs} мс` : `Тест не прошёл: ${testWebhook.error || testWebhook.status}`, testWebhook.ok ? 'ok' : 'error');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  }
  async function remove(w) {
    if (!window.confirm(`Удалить вебхук «${w.name}»?`)) return;
    await gql('mutation($id: ID!) { deleteWebhook(id: $id) }', { id: w.id });
    reload();
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Вебхуки</h1>
          <p>Подписанные HTTP-уведомления о событиях контента: пересборка сайта, сброс кэша, чат-оповещения.{IS_DEMO && ' В демо доставка эмулируется.'}</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setForm({})}>
          <IconPlus /> Добавить вебхук
        </button>
      </header>
      {loading && !data ? (
        <Spinner />
      ) : (
        <div style={{ display: 'grid', gap: 20 }}>
          <div className="wh-list">
            {data?.webhooks.map((w) => (
              <article key={w.id} className="wh-card">
                <div style={{ display: 'grid', gap: 6 }}>
                  <h3>
                    <IconZap size={17} style={{ color: '#67e8f9' }} /> {w.name}
                  </h3>
                  <div className="wh-url">POST {w.url}</div>
                  <div className="chips" style={{ gap: 6 }}>
                    {w.events.map((e) => (
                      <span key={e} className="badge badge-model">
                        {e}
                      </span>
                    ))}
                    {w.models.length > 0 && <span className="badge badge-REVIEW">{w.models.join(', ')}</span>}
                  </div>
                  <div className="wh-url">секрет: {w.secret ? `${w.secret.slice(0, 10)}…${w.secret.slice(-4)}` : '—'}</div>
                </div>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                  <Switch on={w.enabled} onChange={() => toggleEnabled(w)} label="Включён" />
                  <button type="button" className="btn btn-sm" onClick={() => test(w)}>
                    <IconPlay size={13} /> Тест
                  </button>
                  <button type="button" className="icon-btn" onClick={() => setForm(w)} aria-label="Изменить">
                    <IconPen size={16} />
                  </button>
                  <button type="button" className="icon-btn" onClick={() => remove(w)} aria-label="Удалить">
                    <IconTrash size={16} />
                  </button>
                </div>
              </article>
            ))}
          </div>
          <section className="panel">
            <div className="panel-pad" style={{ paddingBottom: 0 }}>
              <h2 className="panel-title">Журнал доставок</h2>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Статус</th>
                    <th>Событие</th>
                    <th>Запись</th>
                    <th>Вебхук</th>
                    <th>Время</th>
                    <th>Когда</th>
                  </tr>
                </thead>
                <tbody>
                  {data?.webhookDeliveries.map((d) => (
                    <tr key={d.id} style={{ cursor: 'default' }}>
                      <td className={d.ok ? 'code-ok' : 'code-err'} style={{ fontFamily: 'var(--mono)', fontWeight: 600 }}>
                        {d.status || 'ERR'} {d.error ? <span className="muted" style={{ fontFamily: 'var(--font)', fontWeight: 400 }}>· {d.error}</span> : null}
                      </td>
                      <td className="mono">{d.event}</td>
                      <td>{d.entryTitle || '—'}</td>
                      <td>{d.webhookName}</td>
                      <td className="time-cell">{d.durationMs} мс</td>
                      <td className="time-cell">{timeAgo(d.at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!data?.webhookDeliveries.length && <div className="empty">Доставок пока не было</div>}
            </div>
          </section>
        </div>
      )}
      {form && <WebhookForm initial={form.id ? form : null} models={models} onClose={() => setForm(null)} onSaved={() => (setForm(null), reload())} />}
    </>
  );
}

export default function WebhooksPage() {
  return (
    <Shell>
      <Webhooks />
    </Shell>
  );
}
