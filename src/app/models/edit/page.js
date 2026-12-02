'use client';
/**
 * Model builder: fields with drag-and-drop ordering, per-field settings, a palette of
 * field types, a relations diagram and the JSON Schema of the model.
 */
import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Shell, useProject } from '../../../client/components/Shell.js';
import { gql } from '../../../client/api.js';
import { Modal, Spinner, Switch, useToast, plural } from '../../../client/components/ui.js';
import { FIELD_ICONS, IconGrip, IconGear, IconPlus, IconCode, IconTrash } from '../../../client/components/Icons.js';
import { FIELD_TYPES, COMPONENT_SUBTYPES, slugify } from '../../../core/fields.js';
import { modelJsonSchema, MODEL_COLORS } from '../../../core/models.js';

const PALETTE = ['text', 'richText', 'number', 'date', 'media', 'reference', 'json', 'component', 'boolean', 'geo', 'uid', 'enum'];

/** "Дата публикации" → "dataPublikatsii" */
const camel = (s) => {
  const parts = slugify(s).split(/[-/]/).filter(Boolean);
  const id = parts.map((p, i) => (i ? p[0].toUpperCase() + p.slice(1) : p)).join('');
  return /^[a-z]/.test(id) ? id.slice(0, 40) : `f${id}`.slice(0, 40);
};

function typeLabel(f, modelsById) {
  if (f.type === 'reference') return `Ссылка → ${modelsById[f.target]?.name || f.target || '?'}`;
  if (f.type === 'text') return 'Короткий текст';
  if (f.type === 'date') return 'Дата и время';
  return FIELD_TYPES[f.type]?.label || f.type;
}

function Relations({ def, modelsById }) {
  const rels = def.fields.filter((f) => ['reference', 'media', 'component'].includes(f.type));
  const nodes = rels.map((f) => (f.type === 'reference' ? modelsById[f.target]?.name || f.target : f.type === 'media' ? 'Медиа' : f.name));
  const unique = [...new Set(nodes)];
  const W = 400;
  const H = 230;
  const cx = W / 2;
  const cy = H / 2;
  // Nodes alternate left/right, spread evenly from top to bottom on each side.
  const rows = Math.ceil(unique.length / 2);
  const pos = unique.map((_, i) => {
    const row = Math.floor(i / 2);
    const y = rows <= 1 ? cy : 36 + (row / (rows - 1)) * (H - 72);
    return { x: i % 2 === 0 ? 70 : W - 70, y };
  });
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Связи модели">
      <defs>
        <linearGradient id="relg" x1="0" x2="1">
          <stop offset="0" stopColor="#22d3ee" />
          <stop offset="1" stopColor="#8b5cf6" />
        </linearGradient>
      </defs>
      {pos.map((p, i) => (
        <line key={`l${i}`} x1={cx} y1={cy} x2={p.x} y2={p.y} stroke="#3b82f6" strokeWidth="1.6" strokeDasharray="5 5" opacity=".75" />
      ))}
      {unique.map((name, i) => (
        <g key={name} transform={`translate(${pos[i].x - 50}, ${pos[i].y - 17})`}>
          <rect width="100" height="34" rx="10" fill="#171a22" stroke="#2f3442" />
          <text x="50" y="22" textAnchor="middle" fill="#e5e7ee" fontSize="13" fontWeight="600" fontFamily="Inter, sans-serif">
            {name.length > 12 ? `${name.slice(0, 11)}…` : name}
          </text>
        </g>
      ))}
      <g transform={`translate(${cx - 56}, ${cy - 19})`}>
        <rect width="112" height="38" rx="11" fill="url(#relg)" />
        <text x="56" y="24" textAnchor="middle" fill="#fff" fontSize="14" fontWeight="700" fontFamily="Inter, sans-serif">
          {(def.name || 'Модель').slice(0, 13)}
        </text>
      </g>
      {!unique.length && (
        <text x={cx} y={H - 30} textAnchor="middle" fill="#636a7a" fontSize="13" fontFamily="Inter, sans-serif">
          Добавьте поле «Ссылка», «Медиа» или «Компонент»
        </text>
      )}
    </svg>
  );
}

function FieldSettings({ field, models, ownApiId, onSave, onDelete, onClose, isNew, locked }) {
  const [f, setF] = useState(() => structuredClone(field));
  const [apiTouched, setApiTouched] = useState(!isNew);
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const meta = FIELD_TYPES[f.type];
  return (
    <Modal
      title={isNew ? `Новое поле · ${meta.label}` : `Поле «${field.name}»`}
      onClose={onClose}
      footer={
        <>
          {!isNew && (
            <button type="button" className="btn btn-danger" style={{ marginRight: 'auto' }} onClick={onDelete}>
              <IconTrash size={16} /> Удалить поле
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>Отмена</button>
          <button type="button" className="btn btn-primary" onClick={() => onSave(f)} data-testid="field-ok">
            {isNew ? 'Добавить' : 'Готово'}
          </button>
        </>
      }
    >
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <label>
          <div className="field-label">Название</div>
          <input className="input" autoFocus value={f.name} onChange={(e) => set({ name: e.target.value, ...(apiTouched ? {} : { apiId: camel(e.target.value) }) })} />
        </label>
        <label>
          <div className="field-label">API ID</div>
          <input className="input mono" value={f.apiId} disabled={locked} onChange={(e) => (setApiTouched(true), set({ apiId: e.target.value.replace(/[^a-zA-Z0-9]/g, '') }))} />
        </label>
      </div>
      <p className="field-hint" style={{ margin: 0 }}>
        {meta.description}. В GraphQL: <code>{f.apiId || '…'}</code>
        {locked ? ' · тип и локализацию нельзя менять, пока в модели есть записи' : ''}
      </p>
      <div className="check-grid">
        <label className="check">
          <input type="checkbox" checked={f.required} onChange={(e) => set({ required: e.target.checked })} /> Обязательное
        </label>
        {meta.localizable && (
          <label className="check">
            <input type="checkbox" checked={f.localized} disabled={locked} onChange={(e) => set({ localized: e.target.checked })} /> Локализуемое
          </label>
        )}
        {['text', 'number'].includes(f.type) && (
          <label className="check">
            <input type="checkbox" checked={f.unique} onChange={(e) => set({ unique: e.target.checked })} /> Уникальное
          </label>
        )}
      </div>
      {f.type === 'number' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <label>
            <div className="field-label">Минимум</div>
            <input className="input" type="number" value={f.min ?? ''} onChange={(e) => set({ min: e.target.value === '' ? undefined : Number(e.target.value) })} />
          </label>
          <label>
            <div className="field-label">Максимум</div>
            <input className="input" type="number" value={f.max ?? ''} onChange={(e) => set({ max: e.target.value === '' ? undefined : Number(e.target.value) })} />
          </label>
        </div>
      )}
      {f.type === 'enum' && (
        <label>
          <div className="field-label">Варианты (через запятую, латиницей)</div>
          <input className="input mono" value={(f.options || []).join(', ')} onChange={(e) => set({ options: e.target.value.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean) })} placeholder="DRAFT, LIVE, ARCHIVED" />
        </label>
      )}
      {f.type === 'reference' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 12, alignItems: 'end' }}>
          <label>
            <div className="field-label">Модель</div>
            <select className="select" value={f.target || ''} disabled={locked} onChange={(e) => set({ target: e.target.value })}>
              <option value="">— выберите —</option>
              {models.map((m) => (
                <option key={m.apiId} value={m.apiId}>
                  {m.name}
                  {m.apiId === ownApiId ? ' (эта модель)' : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="check" style={{ height: 42 }}>
            <input type="checkbox" checked={Boolean(f.many)} disabled={locked} onChange={(e) => set({ many: e.target.checked })} /> Несколько (N:N)
          </label>
        </div>
      )}
      {f.type === 'component' && (
        <div className="component-box">
          <div className="field-label" style={{ margin: 0 }}>Поля компонента</div>
          {(f.fields || []).map((sub, i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 130px 34px', gap: 8 }}>
              <input className="input" value={sub.name} placeholder="Название" onChange={(e) => set({ fields: f.fields.map((x, j) => (j === i ? { ...x, name: e.target.value, apiId: x.apiIdTouched ? x.apiId : camel(e.target.value) } : x)) })} />
              <input className="input mono" value={sub.apiId} placeholder="apiId" onChange={(e) => set({ fields: f.fields.map((x, j) => (j === i ? { ...x, apiId: e.target.value, apiIdTouched: true } : x)) })} />
              <select className="select" value={sub.type} onChange={(e) => set({ fields: f.fields.map((x, j) => (j === i ? { ...x, type: e.target.value } : x)) })}>
                {COMPONENT_SUBTYPES.filter((t) => t !== 'enum').map((t) => (
                  <option key={t} value={t}>
                    {FIELD_TYPES[t].label}
                  </option>
                ))}
              </select>
              <button type="button" className="icon-btn" onClick={() => set({ fields: f.fields.filter((_, j) => j !== i) })} aria-label="Убрать">
                <IconTrash size={15} />
              </button>
            </div>
          ))}
          <button type="button" className="btn btn-sm" onClick={() => set({ fields: [...(f.fields || []), { name: '', apiId: '', type: 'text' }] })}>
            <IconPlus size={15} /> Поле компонента
          </button>
        </div>
      )}
    </Modal>
  );
}

function Builder() {
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const { models, modelsById, project, refresh } = useProject();
  const apiIdParam = params.get('apiId');
  const existing = apiIdParam ? modelsById[apiIdParam] : null;
  const [def, setDef] = useState(null);
  const [editing, setEditing] = useState(null); // { index, isNew, field }
  const [showJson, setShowJson] = useState(false);
  const [dragIndex, setDragIndex] = useState(null);
  const [overIndex, setOverIndex] = useState(null);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (existing) setDef(structuredClone({ apiId: existing.apiId, pluralId: existing.pluralId, name: existing.name, color: existing.color, titleField: existing.titleField, description: existing.description || '', fields: existing.fields }));
    else if (!apiIdParam) setDef({ apiId: '', pluralId: '', name: '', color: MODEL_COLORS[models.length % MODEL_COLORS.length], titleField: '', description: '', fields: [] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiIdParam, existing?.apiId]);

  const schema = useMemo(() => (def ? modelJsonSchema({ ...def, fields: def.fields }, project.locales) : null), [def, project.locales]);

  if (apiIdParam && !existing) return <div className="error-box">Модель «{apiIdParam}» не найдена</div>;
  if (!def) return <Spinner />;

  const isNewModel = !existing;
  const entryCount = existing?.entryCount || 0;
  const update = (patch) => {
    setDef((d) => ({ ...d, ...patch }));
    setDirty(true);
  };

  function addField(type) {
    const base = camel(FIELD_TYPES[type].label);
    let apiId = base;
    for (let n = 2; def.fields.some((f) => f.apiId === apiId); n++) apiId = `${base}${n}`;
    const field = { apiId, name: FIELD_TYPES[type].label, type, required: false, localized: false, unique: false };
    if (type === 'reference') field.target = models[0]?.apiId;
    if (type === 'enum') field.options = ['OPTION_A', 'OPTION_B'];
    if (type === 'component') field.fields = [{ name: 'Заголовок', apiId: 'title', type: 'text' }];
    setEditing({ index: def.fields.length, isNew: true, field });
  }

  function onDrop(to) {
    if (dragIndex === null || dragIndex === to) return;
    const next = [...def.fields];
    const [moved] = next.splice(dragIndex, 1);
    next.splice(to, 0, moved);
    update({ fields: next });
    setDragIndex(null);
    setOverIndex(null);
  }

  async function save() {
    setBusy(true);
    try {
      const input = { ...def, fields: def.fields.map(({ apiIdTouched, ...f }) => ({ ...f, fields: f.fields?.map(({ apiIdTouched: _t, ...s }) => s) })), originalApiId: existing?.apiId || null };
      const { saveModel } = await gql('mutation($i: JSON!) { saveModel(input: $i) { apiId } }', { i: input });
      toast(`Модель «${def.name}» сохранена — GraphQL-схема обновлена`);
      setDirty(false);
      await refresh();
      if (saveModel.apiId !== apiIdParam) router.replace(`/models/edit/?apiId=${saveModel.apiId}`);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function removeModel() {
    if (!window.confirm(`Удалить модель «${def.name}»?`)) return;
    try {
      await gql('mutation($a: String!) { deleteModel(apiId: $a) }', { a: existing.apiId });
      toast('Модель удалена');
      await refresh();
      router.push('/models/');
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1>{isNewModel ? 'Новая модель' : `Модель «${def.name}»`}</h1>
          <p>
            API ID: <code>{def.apiId || '—'}</code> · {def.fields.length} {plural(def.fields.length, ['поле', 'поля', 'полей'])} · {entryCount} {plural(entryCount, ['запись', 'записи', 'записей'])}
            {dirty && <span style={{ color: '#fbbf24' }}> · не сохранено</span>}
          </p>
        </div>
        <div className="page-actions">
          {!isNewModel && entryCount === 0 && (
            <button type="button" className="btn btn-danger" onClick={removeModel}>
              <IconTrash size={16} />
            </button>
          )}
          <button type="button" className="btn" onClick={() => setShowJson(true)} data-testid="json-schema">
            <IconCode /> JSON-схема
          </button>
          <button type="button" className="btn btn-primary" onClick={save} disabled={busy} data-testid="save-model">
            Сохранить модель
          </button>
        </div>
      </header>

      <div className="builder">
        <section className="panel">
          {isNewModel && (
            <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr 1fr', gap: 12, padding: '20px 20px 0' }}>
              <label>
                <div className="field-label">Название</div>
                <input className="input" value={def.name} placeholder="Например, Событие" onChange={(e) => update({ name: e.target.value, apiId: def.apiIdTouched ? def.apiId : camel(e.target.value), pluralId: def.apiIdTouched ? def.pluralId : `${camel(e.target.value)}s` })} />
              </label>
              <label>
                <div className="field-label">API ID</div>
                <input className="input mono" value={def.apiId} onChange={(e) => update({ apiId: e.target.value.replace(/[^a-zA-Z0-9]/g, ''), apiIdTouched: true })} />
              </label>
              <label>
                <div className="field-label">API ID списка</div>
                <input className="input mono" value={def.pluralId} onChange={(e) => update({ pluralId: e.target.value.replace(/[^a-zA-Z0-9]/g, ''), apiIdTouched: true })} />
              </label>
            </div>
          )}
          <div className="field-rows">
            {def.fields.map((f, i) => {
              const Icon = FIELD_ICONS[f.type] || FIELD_ICONS.text;
              return (
                <div
                  key={`${f.apiId}-${i}`}
                  className={`field-row${dragIndex === i ? ' is-dragging' : ''}${overIndex === i && dragIndex !== i ? ' is-over' : ''}`}
                  draggable
                  onDragStart={(e) => {
                    setDragIndex(i);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setOverIndex(i);
                  }}
                  onDragEnd={() => (setDragIndex(null), setOverIndex(null))}
                  onDrop={() => onDrop(i)}
                  data-field={f.apiId}
                >
                  <span className="drag-handle" title="Перетащите, чтобы изменить порядок">
                    <IconGrip />
                  </span>
                  <span className="field-icon">
                    <Icon size={17} />
                  </span>
                  <span className="field-name">
                    <b>{f.name}</b>
                    <code>{f.apiId}</code>
                  </span>
                  <span className="field-type">{typeLabel(f, modelsById)}</span>
                  <span className="field-flags">
                    {f.required && <span className="flag">Обязательное</span>}
                    {f.localized && <span className="flag">Локализуемое</span>}
                    {f.unique && <span className="flag">Уникальное</span>}
                    {f.type === 'reference' && <span className="flag">{f.many ? 'N:N' : '1:N'}</span>}
                    {def.titleField === f.apiId && <span className="flag" style={{ background: '#251b3d', color: '#c4b5fd' }}>Заголовок</span>}
                  </span>
                  <button type="button" className="icon-btn" onClick={() => setEditing({ index: i, isNew: false, field: f })} aria-label={`Настройки поля ${f.name}`}>
                    <IconGear size={17} />
                  </button>
                </div>
              );
            })}
            <button type="button" className="add-field" onClick={() => document.getElementById('palette')?.scrollIntoView({ behavior: 'smooth' })}>
              <IconPlus size={16} /> Добавить поле — выберите тип справа
            </button>
          </div>
        </section>

        <aside style={{ display: 'grid', gap: 18 }}>
          <section className="panel panel-pad" id="palette">
            <h2 className="panel-title">Типы полей</h2>
            <div className="type-grid">
              {PALETTE.map((t) => {
                const Icon = FIELD_ICONS[t];
                return (
                  <button key={t} type="button" className="type-btn" onClick={() => addField(t)} data-type={t}>
                    <Icon size={17} /> {FIELD_TYPES[t].label}
                  </button>
                );
              })}
            </div>
          </section>
          <section className="panel panel-pad relations">
            <h2 className="panel-title">Связи модели</h2>
            <Relations def={def} modelsById={modelsById} />
          </section>
          {!isNewModel && (
            <section className="panel panel-pad">
              <h2 className="panel-title">В GraphQL</h2>
              <pre className="json-view" style={{ maxHeight: 200 }}>{`query {
  ${def.pluralId}(locale: ${project.locales[0].enumValue}, first: 10) {
    id
${def.fields.slice(0, 4).map((f) => `    ${f.apiId}${['reference', 'media', 'component', 'geo'].includes(f.type) ? ' { … }' : ''}`).join('\n')}
  }
  ${def.pluralId}Count
}`}</pre>
            </section>
          )}
        </aside>
      </div>

      {editing && (
        <FieldSettings
          field={editing.field}
          isNew={editing.isNew}
          models={def.apiId ? [...models.filter((m) => m.apiId !== existing?.apiId), { apiId: def.apiId, name: def.name || def.apiId }] : models}
          ownApiId={def.apiId}
          locked={!editing.isNew && entryCount > 0}
          onClose={() => setEditing(null)}
          onDelete={() => {
            update({ fields: def.fields.filter((_, j) => j !== editing.index) });
            setEditing(null);
          }}
          onSave={(f) => {
            const fields = [...def.fields];
            if (editing.isNew) fields.push(f);
            else fields[editing.index] = f;
            update({ fields, titleField: def.titleField || (f.type === 'text' ? f.apiId : def.titleField) });
            setEditing(null);
          }}
        />
      )}
      {showJson && (
        <Modal title={`JSON Schema · ${def.name || 'модель'}`} onClose={() => setShowJson(false)} wide>
          <pre className="json-view">{JSON.stringify(schema, null, 2)}</pre>
        </Modal>
      )}
    </>
  );
}

export default function ModelEditPage() {
  return (
    <Shell>
      <Suspense fallback={<Spinner />}>
        <Builder />
      </Suspense>
    </Shell>
  );
}
