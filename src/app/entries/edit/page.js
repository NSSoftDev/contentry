'use client';
/**
 * Entry editor: per-locale editing of every field type, save with optimistic locking,
 * workflow (review / schedule / publish / unpublish), version history with restore and
 * a preview rendered from the GraphQL content API (`preview: true`).
 */
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Shell, useProject } from '../../../client/components/Shell.js';
import { gql } from '../../../client/api.js';
import { FieldEditor } from '../../../client/editors/FieldEditor.js';
import { Modal, Dropdown, StatusBadge, Spinner, useToast, shortAgo, timeAgo, plural } from '../../../client/components/ui.js';
import { IconDoc, IconEye, IconCheck, IconMore, IconGlobe, IconClock, IconTrash, IconPen } from '../../../client/components/Icons.js';
import { filledLocales } from '../../../core/entries.js';
import { MEDIA_LIST } from '../../../client/editors/MediaPicker.js';

const ENTRY = `id model status changed locales data published version publishedAt scheduledAt createdAt updatedAt usedIn updatedBy { name color } createdBy { name }`;
const SIDE_TYPES = ['reference', 'date', 'boolean', 'enum', 'number', 'geo'];

/** GraphQL selection that renders an entry of this model in the preview pane. */
function previewSelection(model, modelsById) {
  const parts = [];
  for (const f of model.fields) {
    if (['text', 'uid', 'number', 'boolean', 'date', 'enum', 'json'].includes(f.type)) parts.push(f.apiId);
    else if (f.type === 'richText') parts.push(`${f.apiId}Html`);
    else if (f.type === 'media') parts.push(`${f.apiId} { url name width height }`);
    else if (f.type === 'geo') parts.push(`${f.apiId} { lat lng }`);
    else if (f.type === 'reference') parts.push(`${f.apiId} { id ${modelsById[f.target]?.titleField || ''} }`);
    else if (f.type === 'component') parts.push(`${f.apiId} { ${(f.fields || []).map((s) => (s.type === 'richText' ? `${s.apiId}Html` : s.type === 'media' ? `${s.apiId} { url }` : s.apiId)).join(' ')} }`);
  }
  return parts.join('\n    ');
}

function Preview({ model, entryId, locale, project, modelsById, stale }) {
  const enumValue = project.locales.find((l) => l.code === locale)?.enumValue;
  const query = `query Preview($id: ID!, $locale: Locale) {\n  item: ${model.apiId}(id: $id, preview: true, locale: $locale) {\n    ${previewSelection(model, modelsById)}\n  }\n}`;
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    let alive = true;
    setState({ loading: true });
    gql(query, { id: entryId, locale: enumValue })
      .then((d) => alive && setState({ data: d.item }))
      .catch((e) => alive && setState({ error: e }));
    return () => {
      alive = false;
    };
  }, [query, entryId, enumValue]);
  if (state.loading) return <Spinner />;
  if (state.error) return <div className="error-box">{state.error.message}</div>;
  const item = state.data;
  const cover = model.fields.find((f) => f.type === 'media' && item[f.apiId]?.url);
  return (
    <div className="panel preview-pane">
      <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>
        Превью из GraphQL API: <code>{model.apiId}(id, preview: true, locale: {enumValue})</code>
        {stale && ' · показана сохранённая версия — есть несохранённые правки'}
      </p>
      {cover && <img src={item[cover.apiId].url} alt="" style={{ width: '100%', borderRadius: 16, marginBottom: 18, aspectRatio: '16 / 9', objectFit: 'cover' }} />}
      <h1 style={{ fontSize: 34, margin: '0 0 18px', lineHeight: 1.2 }}>{item[model.titleField]}</h1>
      {model.fields
        .filter((f) => f.type === 'richText')
        .map((f) => (item[`${f.apiId}Html`] ? <div key={f.apiId} className="prose" dangerouslySetInnerHTML={{ __html: item[`${f.apiId}Html`] }} /> : null))}
      <details style={{ marginTop: 22 }}>
        <summary className="muted" style={{ cursor: 'pointer' }}>
          GraphQL-запрос и ответ
        </summary>
        <pre className="json-view" style={{ marginTop: 10 }}>{query}</pre>
        <pre className="json-view" style={{ marginTop: 10 }}>{JSON.stringify(item, null, 2)}</pre>
      </details>
    </div>
  );
}

function Editor() {
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const { modelsById, project, localeCodes, refresh } = useProject();
  const id = params.get('id');
  const [entry, setEntry] = useState(null);
  const [modelId, setModelId] = useState(params.get('model'));
  const [draft, setDraft] = useState({});
  const [dirty, setDirty] = useState({});
  const [locale, setLocale] = useState(project.defaultLocale);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [versions, setVersions] = useState([]);
  const [media, setMedia] = useState(() => new Map());
  const [titles, setTitles] = useState(() => new Map());
  const [preview, setPreview] = useState(false);
  const [modal, setModal] = useState(null);
  const [loadError, setLoadError] = useState(null);

  const model = modelsById[modelId];

  const loadTitles = useCallback(async (ids) => {
    const missing = ids.filter(Boolean);
    if (!missing.length) return;
    const { entries } = await gql('query($ids: [ID!]) { entries(ids: $ids, first: 100) { items { id title } } }', { ids: missing });
    setTitles((t) => {
      const n = new Map(t);
      entries.items.forEach((e) => n.set(e.id, e.title));
      return n;
    });
  }, []);

  const load = useCallback(async () => {
    try {
      const mediaRes = await gql(MEDIA_LIST, { search: null });
      setMedia(new Map(mediaRes.media.items.map((m) => [m.id, m])));
      if (!id) return;
      const res = await gql(`query($id: ID!) { entry(id: $id) { ${ENTRY} } versions(entryId: $id, first: 8) { version note at by { name } } }`, { id });
      if (!res.entry) throw new Error('Запись не найдена');
      setEntry(res.entry);
      setModelId(res.entry.model);
      setDraft(res.entry.data);
      setDirty({});
      setVersions(res.versions);
      const m = modelsById[res.entry.model];
      const refIds = m.fields.filter((f) => f.type === 'reference').flatMap((f) => [].concat(res.entry.data[f.apiId] || []));
      await loadTitles(refIds);
    } catch (e) {
      setLoadError(e);
    }
  }, [id, modelsById, loadTitles]);

  useEffect(() => {
    load();
  }, [load]);

  const isDirty = Object.keys(dirty).length > 0;

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    if (!isDirty) return undefined;
    const onBefore = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBefore);
    return () => window.removeEventListener('beforeunload', onBefore);
  }, [isDirty]);

  const valueOf = (f) => (f.localized ? draft[f.apiId]?.[locale] ?? null : draft[f.apiId] ?? null);
  const setValue = (f, v) => {
    setDraft((d) => {
      const next = { ...d };
      if (f.localized) next[f.apiId] = { ...(d[f.apiId] || {}), [locale]: v };
      else next[f.apiId] = v;
      return next;
    });
    setDirty((d) => ({ ...d, [`${f.localized ? locale : '*'}|${f.apiId}`]: true }));
    setErrors((e) => ({ ...e, [f.apiId]: undefined }));
  };

  /** Saves dirty fields: one request per locale, chained with optimistic locking. */
  const save = useCallback(
    async ({ silent = false } = {}) => {
      if (!model) return null;
      const groups = new Map();
      for (const key of Object.keys(dirty)) {
        const [loc, apiId] = key.split('|');
        const f = model.fields.find((x) => x.apiId === apiId);
        if (!f) continue;
        const target = loc === '*' ? locale : loc;
        if (!groups.has(target)) groups.set(target, {});
        groups.get(target)[apiId] = f.localized ? draft[apiId]?.[loc] ?? null : draft[apiId] ?? null;
      }
      if (!entry && !groups.size) groups.set(locale, {});
      setBusy(true);
      try {
        let current = entry;
        for (const [loc, changes] of groups) {
          if (!current) {
            const res = await gql(`mutation($m: String!, $d: JSON!, $l: String) { createEntry(model: $m, data: $d, locale: $l) { ${ENTRY} } }`, { m: model.apiId, d: changes, l: loc });
            current = res.createEntry;
          } else {
            const res = await gql(`mutation($id: ID!, $d: JSON, $l: String, $v: Int) { updateEntry(id: $id, data: $d, locale: $l, expectedVersion: $v) { ${ENTRY} } }`, { id: current.id, d: changes, l: loc, v: current.version });
            current = res.updateEntry;
          }
        }
        setEntry(current);
        setDraft(current.data);
        setDirty({});
        setErrors({});
        if (!silent) toast('Сохранено');
        if (!entry) router.replace(`/entries/edit/?id=${current.id}`);
        const v = await gql('query($id: ID!) { versions(entryId: $id, first: 8) { version note at by { name } } }', { id: current.id });
        setVersions(v.versions);
        refresh();
        return current;
      } catch (e) {
        setErrors(e.fields || {});
        toast(e.code === 'CONFLICT' ? `${e.message}` : e.message, 'error');
        return null;
      } finally {
        setBusy(false);
      }
    },
    [model, dirty, draft, entry, locale, toast, router, refresh],
  );

  async function workflow(mutation, vars = {}, okText) {
    let current = entry;
    if (isDirty || !current) current = await save({ silent: true });
    if (!current) return;
    setBusy(true);
    try {
      const res = await gql(mutation, { id: current.id, ...vars });
      const next = Object.values(res)[0];
      if (next && typeof next === 'object') {
        setEntry(next);
        setDraft(next.data);
      }
      toast(okText);
      const v = await gql('query($id: ID!) { versions(entryId: $id, first: 8) { version note at by { name } } }', { id: current.id });
      setVersions(v.versions);
      refresh();
    } catch (e) {
      setErrors(e.fields || {});
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  const publish = () => workflow(`mutation($id: ID!) { publishEntry(id: $id) { ${ENTRY} } }`, {}, 'Опубликовано — вебхуки отправлены');
  const setStatus = (status, extra = {}) => workflow(`mutation($id: ID!, $s: Status, $at: DateTime) { updateEntry(id: $id, status: $s, scheduledAt: $at) { ${ENTRY} } }`, { s: status, at: extra.at || null }, status === 'SCHEDULED' ? 'Публикация запланирована' : 'Статус изменён');

  async function restore(version) {
    if (isDirty && !window.confirm('Несохранённые правки будут потеряны. Восстановить версию?')) return;
    await workflow(`mutation($id: ID!, $v: Int!) { restoreVersion(id: $id, version: $v) { ${ENTRY} } }`, { v: version }, `Восстановлена версия ${version}`);
  }

  async function remove() {
    setBusy(true);
    try {
      await gql('mutation($id: ID!) { deleteEntry(id: $id) }', { id: entry.id });
      toast('Запись удалена');
      setDirty({});
      refresh();
      router.push('/entries/');
    } catch (e) {
      toast(e.message, 'error');
      setBusy(false);
      setModal(null);
    }
  }

  // Ctrl/Cmd+S saves.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (isDirty || !entry) save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [save, isDirty, entry]);

  const filled = useMemo(() => (model ? filledLocales(model, draft, localeCodes) : []), [model, draft, localeCodes]);

  if (loadError) return <div className="error-box">{loadError.message}</div>;
  if (!model) return modelId ? <div className="error-box">Модель «{modelId}» не найдена</div> : <Spinner />;
  if (id && !entry) return <Spinner />;

  const titleField = model.fields.find((f) => f.apiId === model.titleField);
  const mainFields = model.fields.filter((f) => !SIDE_TYPES.includes(f.type));
  const sideFields = model.fields.filter((f) => SIDE_TYPES.includes(f.type));
  const ctx = {
    media,
    modelsById,
    entryTitles: titles,
    titleValue: titleField ? (titleField.localized ? draft[titleField.apiId]?.[project.defaultLocale] : draft[titleField.apiId]) : '',
    onMediaAdded: (m) => setMedia((map) => new Map(map).set(m.id, m)),
    onEntriesPicked: (ids) => loadTitles(ids.filter((x) => !titles.has(x))),
  };
  const title = (titleField && valueOf(titleField)) || (titleField?.localized ? draft[titleField.apiId]?.[project.defaultLocale] : '') || (entry ? 'Без названия' : 'Новая запись');

  const renderField = (f, { side = false } = {}) => {
    const isTitle = f.apiId === model.titleField;
    const shared = !f.localized && locale !== project.defaultLocale;
    return (
      <div key={f.apiId} className={side ? 'side-field' : undefined} data-field={f.apiId}>
        <div className="field-label">
          {f.name}
          {f.required && <span className="req">*</span>}
          {f.localized && <span className="loc-tag">{locale.toUpperCase()}</span>}
          {shared && <span className="shared-hint">· общее для всех локалей</span>}
        </div>
        <FieldEditor field={f} value={valueOf(f)} onChange={(v) => setValue(f, v)} ctx={ctx} error={errors[f.apiId]} big={isTitle && !side} />
        {errors[f.apiId] && <div className="field-error">{errors[f.apiId]}</div>}
      </div>
    );
  };

  return (
    <>
      <header className="editor-head">
        <div className="crumbs">
          <IconDoc className="muted" />
          <Link href={`/entries/?model=${model.apiId}`}>{model.name} /</Link>
          <h1>{title}</h1>
          {entry ? <StatusBadge status={entry.status} changed={entry.changed} /> : <span className="badge badge-DRAFT">Новая</span>}
          {isDirty && <span className="badge" style={{ background: '#2a2117', color: '#fbbf24' }}>не сохранено</span>}
        </div>
        <div className="page-actions">
          {entry && (
            <button type="button" className={`btn${preview ? ' is-on' : ''}`} onClick={() => setPreview((v) => !v)} data-testid="preview">
              {preview ? <IconPen /> : <IconEye />} {preview ? 'Редактор' : 'Превью'}
            </button>
          )}
          {(isDirty || !entry) && (
            <button type="button" className="btn" onClick={() => save()} disabled={busy} data-testid="save">
              Сохранить
            </button>
          )}
          <button type="button" className="btn btn-primary" onClick={publish} disabled={busy || (entry?.status === 'PUBLISHED' && !entry.changed && !isDirty)} data-testid="publish">
            {entry?.status === 'PUBLISHED' ? (entry.changed || isDirty ? 'Опубликовать изменения' : 'Опубликовано') : 'Опубликовать'}
          </button>
          {entry && (
            <Dropdown
              trigger={({ toggle }) => (
                <button type="button" className="btn" onClick={toggle} aria-label="Ещё">
                  <IconMore />
                </button>
              )}
            >
              {entry.status !== 'REVIEW' && entry.status !== 'PUBLISHED' && <button type="button" onClick={() => setStatus('REVIEW')}>Отправить на ревью</button>}
              {entry.status !== 'DRAFT' && entry.status !== 'PUBLISHED' && <button type="button" onClick={() => setStatus('DRAFT')}>Вернуть в черновики</button>}
              <button type="button" onClick={() => setModal('schedule')}>
                <IconClock size={16} /> Запланировать публикацию
              </button>
              {entry.status === 'PUBLISHED' && <button type="button" onClick={() => workflow(`mutation($id: ID!) { unpublishEntry(id: $id) { ${ENTRY} } }`, {}, 'Снято с публикации')}>Снять с публикации</button>}
              <hr />
              <button type="button" className="btn-danger" onClick={() => setModal('delete')}>
                <IconTrash size={16} /> Удалить запись
              </button>
            </Dropdown>
          )}
        </div>
      </header>

      <div className="locale-tabs" role="tablist" aria-label="Локали">
        {project.locales.map((l) => (
          <button key={l.code} type="button" role="tab" aria-selected={locale === l.code} className={`locale-tab${locale === l.code ? ' is-active' : ''}`} onClick={() => setLocale(l.code)}>
            <IconGlobe size={14} /> {l.name}
            {filled.includes(l.code) && <IconCheck size={13} className="tick" />}
          </button>
        ))}
      </div>

      <div className="editor-layout">
        <div style={{ minWidth: 0 }}>
          {preview && entry ? (
            <Preview model={model} entryId={entry.id} locale={locale} project={project} modelsById={modelsById} stale={isDirty} key={`${locale}-${entry.version}`} />
          ) : (
            <section className="panel editor-card">{mainFields.map((f) => renderField(f))}</section>
          )}
        </div>

        <aside className="side-panel">
          {sideFields.length > 0 && (
            <section className="panel side-section">
              <h3>Поля записи</h3>
              {sideFields.map((f) => renderField(f, { side: true }))}
            </section>
          )}
          {entry && (
            <section className="panel side-section">
              <h3>Публикация</h3>
              <div className="version-row">
                <span className="muted">Статус</span>
                <StatusBadge status={entry.status} />
              </div>
              {entry.publishedAt && (
                <div className="version-row">
                  <span className="muted">Опубликовано</span>
                  <span>{timeAgo(entry.publishedAt)}</span>
                </div>
              )}
              {entry.scheduledAt && (
                <div className="version-row">
                  <span className="muted">Публикация</span>
                  <span>{timeAgo(entry.scheduledAt)}</span>
                </div>
              )}
              <div className="version-row">
                <span className="muted">Изменено</span>
                <span>
                  {timeAgo(entry.updatedAt)} · {entry.updatedBy?.name}
                </span>
              </div>
            </section>
          )}
          {entry && (
            <section className="panel side-section">
              <h3>История версий</h3>
              {versions.map((v, i) => (
                <div key={v.version} className="version-row">
                  <span>
                    v{v.version} · {v.by?.name?.split(' ')[0] || '—'} <span className="muted">· {v.note}</span>
                  </span>
                  {i === 0 ? (
                    <small>{shortAgo(v.at)}</small>
                  ) : (
                    <button type="button" onClick={() => restore(v.version)} title={`Восстановить v${v.version}`}>
                      вернуть
                    </button>
                  )}
                </div>
              ))}
            </section>
          )}
          {entry && (
            <section className="panel side-section">
              <h3>Ссылки</h3>
              <p className="muted" style={{ margin: 0, fontSize: 13.5 }}>
                {entry.usedIn ? `Используется в ${entry.usedIn} ${plural(entry.usedIn, ['записи', 'записях', 'записях'])}` : 'На запись пока никто не ссылается'}
              </p>
            </section>
          )}
        </aside>
      </div>

      {modal === 'delete' && (
        <Modal
          title="Удалить запись?"
          onClose={() => setModal(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setModal(null)}>Отмена</button>
              <button type="button" className="btn btn-danger" onClick={remove} disabled={busy}>Удалить</button>
            </>
          }
        >
          <p style={{ margin: 0 }}>«{title}» и вся история версий будут удалены без возможности восстановления.</p>
        </Modal>
      )}
      {modal === 'schedule' && <ScheduleModal onClose={() => setModal(null)} onSchedule={(at) => (setModal(null), setStatus('SCHEDULED', { at }))} />}
    </>
  );
}

function ScheduleModal({ onClose, onSchedule }) {
  const tomorrow = new Date(Date.now() + 86400000);
  tomorrow.setHours(10, 0, 0, 0);
  const pad = (n) => String(n).padStart(2, '0');
  const [value, setValue] = useState(`${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())}T10:00`);
  return (
    <Modal
      title="Запланировать публикацию"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>Отмена</button>
          <button type="button" className="btn btn-primary" onClick={() => onSchedule(new Date(value).toISOString())}>Запланировать</button>
        </>
      }
    >
      <label>
        <div className="field-label">Дата и время публикации</div>
        <input className="input" type="datetime-local" value={value} onChange={(e) => setValue(e.target.value)} />
      </label>
      <p className="muted" style={{ margin: 0, fontSize: 13.5 }}>Запись опубликуется автоматически, а вебхуки уведомят сайт.</p>
    </Modal>
  );
}

export default function EditPage() {
  return (
    <Shell>
      <Suspense fallback={<Spinner />}>
        <Editor />
      </Suspense>
    </Shell>
  );
}
