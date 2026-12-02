'use client';
import { useState } from 'react';
import { Shell, useProject } from '../../client/components/Shell.js';
import { gql } from '../../client/api.js';
import { useToast, Switch } from '../../client/components/ui.js';
import { IconPlus, IconTrash, IconGlobe } from '../../client/components/Icons.js';

function Locales() {
  const toast = useToast();
  const { project, stats, refresh } = useProject();
  const [locales, setLocales] = useState(() => project.locales.map(({ code, name }) => ({ code, name })));
  const [def, setDef] = useState(project.defaultLocale);
  const [fallback, setFallback] = useState(project.fallback);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      await gql('mutation($i: JSON!) { saveProject(input: $i) { name } }', { i: { locales, defaultLocale: def, fallback } });
      toast('Локали сохранены — enum Locale в GraphQL обновлён');
      refresh();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Локали</h1>
          <p>Языки контента. Для каждого поля модели можно включить перевод; в API язык выбирается аргументом locale.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={save} disabled={busy}>
          Сохранить
        </button>
      </header>
      <div className="settings-grid">
        <section className="panel">
          <table className="table">
            <thead>
              <tr>
                <th>Код</th>
                <th>Название</th>
                <th>В GraphQL</th>
                <th>Основная</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {locales.map((l) => (
                <tr key={l.code} style={{ cursor: 'default' }}>
                  <td>
                    <span className="loc is-on">{l.code.toUpperCase()}</span>
                  </td>
                  <td>
                    <input className="input" style={{ height: 36 }} value={l.name} onChange={(e) => setLocales(locales.map((x) => (x.code === l.code ? { ...x, name: e.target.value } : x)))} />
                  </td>
                  <td className="mono muted">{l.code.toUpperCase().replace('-', '_')}</td>
                  <td>
                    <input type="radio" name="default" checked={def === l.code} onChange={() => setDef(l.code)} aria-label={`Сделать ${l.name} основной`} style={{ accentColor: '#3b82f6', width: 17, height: 17 }} />
                  </td>
                  <td>
                    <button type="button" className="icon-btn" disabled={def === l.code} onClick={() => setLocales(locales.filter((x) => x.code !== l.code))} aria-label="Удалить локаль">
                      <IconTrash size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ display: 'flex', gap: 8, padding: 16, borderTop: '1px solid var(--line)' }}>
            <input className="input mono" style={{ width: 110 }} placeholder="kk" value={code} onChange={(e) => setCode(e.target.value.toLowerCase())} aria-label="Код локали" />
            <input className="input" placeholder="Қазақша" value={name} onChange={(e) => setName(e.target.value)} aria-label="Название локали" />
            <button
              type="button"
              className="btn"
              disabled={!/^[a-z]{2}(-[a-z]{2})?$/.test(code) || locales.some((l) => l.code === code)}
              onClick={() => {
                setLocales([...locales, { code, name: name || code }]);
                setCode('');
                setName('');
              }}
            >
              <IconPlus size={16} /> Добавить
            </button>
          </div>
        </section>
        <section className="panel panel-pad" style={{ display: 'grid', gap: 16 }}>
          <h2 className="panel-title" style={{ margin: 0 }}>
            <IconGlobe size={17} style={{ verticalAlign: -3, color: '#67e8f9' }} /> Поведение API
          </h2>
          <label style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <Switch on={fallback} onChange={setFallback} label="Fallback" />
            <span>
              Fallback на основную локаль
              <div className="field-hint" style={{ marginTop: 2 }}>
                Если перевода нет, API вернёт значение на {locales.find((l) => l.code === def)?.name || def}. Можно отключить в запросе: <code>fallback: false</code>.
              </div>
            </span>
          </label>
          <pre className="json-view">{`query {
  articles(locale: ${locales[1]?.code.toUpperCase() || 'EN'}, fallback: ${fallback}) {
    title
  }
}`}</pre>
          <p className="muted" style={{ margin: 0, fontSize: 13.5 }}>
            Записей в проекте: {stats.entries}. Удаление локали скрывает её переводы из API, но не удаляет данные.
          </p>
        </section>
      </div>
    </>
  );
}

export default function LocalesPage() {
  return (
    <Shell>
      <Locales />
    </Shell>
  );
}
