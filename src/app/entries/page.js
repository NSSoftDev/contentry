'use client';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Shell, useProject } from '../../client/components/Shell.js';
import { useGql, StatusBadge, LocaleChips, Avatar, Dropdown, Spinner, timeAgo, grouped, plural } from '../../client/components/ui.js';
import { IconSearch, IconPlus } from '../../client/components/Icons.js';
import { STATUS_LABELS } from '../../core/entries.js';

const PAGE = 25;
const LIST = `query($model: String, $search: String, $status: Status, $first: Int, $skip: Int) {
  entries(model: $model, search: $search, status: $status, first: $first, skip: $skip) {
    total
    items { id model modelName color title status changed locales updatedAt updatedBy { name color } cover { url } data }
  }
}`;

function Entries() {
  const router = useRouter();
  const params = useSearchParams();
  const { models, stats, localeCodes, project, modelsById } = useProject();
  const [model, setModel] = useState(params.get('model') || '');
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(query.trim());
      setPage(0);
    }, 250);
    return () => clearTimeout(t);
  }, [query]);

  const vars = { model: model || null, search: search || null, status: status || null, first: PAGE, skip: page * PAGE };
  const { data, loading, error } = useGql(LIST, vars, [model, search, status, page]);
  const total = data?.entries.total ?? 0;

  const slugOf = (e) => {
    const m = modelsById[e.model];
    const uid = m?.fields.find((f) => f.type === 'uid');
    return uid ? e.data?.[uid.apiId] : '';
  };
  const thumbStyle = (e) => (e.cover?.url ? { backgroundImage: `url("${e.cover.url}")` } : { background: `linear-gradient(135deg, ${e.color || '#4f8df9'}, #8b5cf6)` });
  const sortedModels = useMemo(() => models, [models]);

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Записи</h1>
          <p>
            {grouped(stats.entries)} {plural(stats.entries, ['запись', 'записи', 'записей'])} · {models.length} {plural(models.length, ['модель', 'модели', 'моделей'])} · {project.locales.length}{' '}
            {plural(project.locales.length, ['локаль', 'локали', 'локалей'])}
          </p>
        </div>
        <div className="page-actions">
          <label className="search-box">
            <IconSearch />
            <input className="input" type="search" placeholder="Поиск по контенту" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Поиск по контенту" />
          </label>
          <Dropdown
            trigger={({ toggle }) => (
              <button type="button" className="btn btn-primary" onClick={toggle} data-testid="create-entry">
                <IconPlus /> Создать запись
              </button>
            )}
          >
            {sortedModels.map((m) => (
              <button key={m.apiId} type="button" onClick={() => router.push(`/entries/edit/?model=${m.apiId}`)}>
                <span className="dot" style={{ background: m.color }} /> {m.name}
              </button>
            ))}
          </Dropdown>
        </div>
      </header>

      <div className="chips" style={{ marginBottom: 18 }}>
        <button type="button" className={`chip${!model ? ' is-active' : ''}`} onClick={() => (setModel(''), setPage(0))}>
          Все модели
        </button>
        {sortedModels.map((m) => (
          <button key={m.apiId} type="button" className={`chip${model === m.apiId ? ' is-active' : ''}`} onClick={() => (setModel(m.apiId), setPage(0))}>
            {m.name} <small>· {stats.byModel[m.apiId] || 0}</small>
          </button>
        ))}
        <select className="select" style={{ width: 170, height: 34, marginLeft: 'auto' }} value={status} onChange={(e) => (setStatus(e.target.value), setPage(0))} aria-label="Статус">
          <option value="">Все статусы</option>
          {Object.entries(STATUS_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v} · {stats.byStatus[k] || 0}
            </option>
          ))}
        </select>
      </div>

      <section className="panel">
        {error && <div className="error-box" style={{ margin: 16 }}>{error.message}</div>}
        {loading && !data ? (
          <Spinner />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Заголовок</th>
                  <th>Модель</th>
                  <th>Локали</th>
                  <th>Автор</th>
                  <th>Обновлено</th>
                  <th>Статус</th>
                </tr>
              </thead>
              <tbody style={{ opacity: loading ? 0.6 : 1 }}>
                {data?.entries.items.map((e) => (
                  <tr key={e.id} onClick={() => router.push(`/entries/edit/?id=${e.id}`)} data-entry-id={e.id}>
                    <td>
                      <div className="entry-cell">
                        <span className="entry-thumb" style={thumbStyle(e)} />
                        <span>
                          <div className="entry-title">{e.title}</div>
                          {slugOf(e) && <div className="entry-sub">/{slugOf(e)}</div>}
                        </span>
                      </div>
                    </td>
                    <td>
                      <span className="badge badge-model">{e.modelName}</span>
                    </td>
                    <td>
                      <LocaleChips all={localeCodes.filter((c) => e.locales.includes(c) || c === project.defaultLocale)} filled={e.locales} />
                    </td>
                    <td>
                      <span className="author-cell">
                        <Avatar user={e.updatedBy} size={24} /> {e.updatedBy?.name}
                      </span>
                    </td>
                    <td className="time-cell">{timeAgo(e.updatedAt)}</td>
                    <td>
                      <StatusBadge status={e.status} changed={e.changed} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {data && !data.entries.items.length && <div className="empty">{search ? `Ничего не найдено по «${search}»` : 'Записей пока нет'}</div>}
          </div>
        )}
        {total > PAGE && (
          <div className="table-foot">
            <span>
              {page * PAGE + 1}–{Math.min(total, (page + 1) * PAGE)} из {total}
            </span>
            <span style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                Назад
              </button>
              <button type="button" className="btn btn-sm" disabled={(page + 1) * PAGE >= total} onClick={() => setPage((p) => p + 1)}>
                Дальше
              </button>
            </span>
          </div>
        )}
      </section>
    </>
  );
}

export default function EntriesPage() {
  return (
    <Shell>
      <Suspense fallback={<Spinner />}>
        <Entries />
      </Suspense>
    </Shell>
  );
}
