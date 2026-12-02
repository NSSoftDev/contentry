'use client';
import { useState } from 'react';
import { slugify } from '../../core/fields.js';
import { MarkdownEditor } from './MarkdownEditor.js';
import { MediaPicker } from './MediaPicker.js';
import { EntryPicker } from './EntryPicker.js';
import { Switch, fileSize } from '../components/ui.js';
import { IconX, IconImage, IconRefresh, IconPlus } from '../components/Icons.js';

/** datetime-local value ⇄ ISO */
const toLocalInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

function JsonInput({ value, onChange, error }) {
  const [text, setText] = useState(() => (value == null ? '' : JSON.stringify(value, null, 2)));
  const [bad, setBad] = useState(false);
  return (
    <>
      <textarea
        className={`textarea mono${bad || error ? ' is-error' : ''}`}
        rows={6}
        value={text}
        spellCheck={false}
        onChange={(e) => {
          setText(e.target.value);
          if (!e.target.value.trim()) {
            setBad(false);
            onChange(null);
            return;
          }
          try {
            onChange(JSON.parse(e.target.value));
            setBad(false);
          } catch {
            setBad(true);
          }
        }}
        style={{ fontFamily: 'var(--mono)', fontSize: 13 }}
      />
      {bad && <div className="field-error">Некорректный JSON — значение не сохранится</div>}
    </>
  );
}

/**
 * Editor for one field value (already resolved for the current locale).
 * @param {{ field, value, onChange, ctx: { media: Map, entryTitles: Map, modelsById, onMediaAdded, titleValue } }} props
 */
export function FieldEditor({ field, value, onChange, ctx, error, big }) {
  const [picker, setPicker] = useState(null);
  const cls = `input${error ? ' is-error' : ''}`;

  switch (field.type) {
    case 'text':
      return big ? (
        <input className="title-input" value={value || ''} placeholder={field.name} onChange={(e) => onChange(e.target.value)} aria-label={field.name} />
      ) : (
        <input className={cls} value={value || ''} onChange={(e) => onChange(e.target.value)} aria-label={field.name} />
      );
    case 'uid':
      return (
        <div style={{ display: 'flex', gap: 8 }}>
          <input className={`${cls} mono`} value={value ? `/${value}` : ''} placeholder="/заполнится из заголовка" onChange={(e) => onChange(e.target.value.replace(/^\/+/, ''))} aria-label={field.name} />
          <button type="button" className="btn" title="Сгенерировать из заголовка" onClick={() => onChange(slugify(ctx.titleValue || ''))}>
            <IconRefresh size={16} />
          </button>
        </div>
      );
    case 'richText':
      return (
        <>
          <MarkdownEditor value={value} onChange={onChange} resolveMedia={(id) => ctx.media.get(id)?.url} onPickImage={(insert) => setPicker({ kind: 'md', insert })} initialMode={ctx.mdMode} />
          {picker?.kind === 'md' && (
            <MediaPicker
              onClose={() => setPicker(null)}
              onPick={(m) => {
                ctx.onMediaAdded(m);
                picker.insert(m);
                setPicker(null);
              }}
            />
          )}
        </>
      );
    case 'number':
      return <input className={cls} type="number" value={value ?? ''} min={field.min} max={field.max} step="any" onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} aria-label={field.name} />;
    case 'boolean':
      return (
        <label style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Switch on={Boolean(value)} onChange={onChange} label={field.name} /> <span className="muted">{value ? 'Да' : 'Нет'}</span>
        </label>
      );
    case 'date':
      return <input className={cls} type="datetime-local" value={toLocalInput(value)} onChange={(e) => onChange(e.target.value ? new Date(e.target.value).toISOString() : null)} aria-label={field.name} />;
    case 'enum':
      return (
        <div className="chips">
          {field.options.map((o) => (
            <button key={o} type="button" className={`chip${value === o ? ' is-active' : ''}`} onClick={() => onChange(value === o ? null : o)} style={{ height: 30 }}>
              {o}
            </button>
          ))}
        </div>
      );
    case 'media': {
      const m = value ? ctx.media.get(value) : null;
      return (
        <>
          <div className="media-field">
            <span className="media-thumb" style={m?.mime?.startsWith('image/') ? { backgroundImage: `url("${m.url}")` } : undefined}>
              {!m && <IconImage style={{ margin: 25, color: '#4a5060' }} />}
            </span>
            <span className="meta">
              {m ? (
                <>
                  <b>{m.name}</b>
                  <span className="muted">
                    {m.width && m.height ? `${m.width}×${m.height} · ` : ''}
                    {fileSize(m.size)}
                  </span>
                </>
              ) : (
                <span className="muted">{value ? 'Файл не найден' : 'Файл не выбран'}</span>
              )}
            </span>
            <button type="button" className="btn btn-sm" onClick={() => setPicker({ kind: 'media' })}>
              {m ? 'Заменить' : 'Выбрать'}
            </button>
            {value && (
              <button type="button" className="icon-btn" onClick={() => onChange(null)} title="Убрать">
                <IconX size={16} />
              </button>
            )}
          </div>
          {picker?.kind === 'media' && (
            <MediaPicker
              onClose={() => setPicker(null)}
              onPick={(picked) => {
                ctx.onMediaAdded(picked);
                onChange(picked.id);
                setPicker(null);
              }}
            />
          )}
        </>
      );
    }
    case 'reference': {
      const ids = [].concat(value || []);
      const target = ctx.modelsById[field.target];
      return (
        <>
          <div className="ref-list">
            {ids.map((id) => (
              <span key={id} className="ref-chip">
                {ctx.entryTitles.get(id) || id}
                <button type="button" aria-label="Убрать" onClick={() => onChange(field.many ? ids.filter((x) => x !== id) : null)}>
                  <IconX size={13} />
                </button>
              </span>
            ))}
            <button type="button" className="btn btn-sm" onClick={() => setPicker({ kind: 'ref' })} disabled={!target}>
              <IconPlus size={15} /> {ids.length && !field.many ? 'Изменить' : 'Выбрать'}
            </button>
          </div>
          {picker?.kind === 'ref' && target && (
            <EntryPicker
              model={target}
              many={field.many}
              selected={ids}
              onClose={() => setPicker(null)}
              onChange={(next) => {
                ctx.onEntriesPicked(next);
                onChange(field.many ? next : next[0] || null);
              }}
            />
          )}
        </>
      );
    }
    case 'json':
      return <JsonInput value={value} onChange={onChange} error={error} />;
    case 'geo':
      return (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <input className={cls} type="number" step="any" placeholder="Широта" value={value?.lat ?? ''} onChange={(e) => onChange(e.target.value === '' && value?.lng == null ? null : { lat: Number(e.target.value), lng: value?.lng ?? 0 })} aria-label="Широта" />
          <input className={cls} type="number" step="any" placeholder="Долгота" value={value?.lng ?? ''} onChange={(e) => onChange(e.target.value === '' && value?.lat == null ? null : { lat: value?.lat ?? 0, lng: Number(e.target.value) })} aria-label="Долгота" />
        </div>
      );
    case 'component':
      return (
        <div className="component-box">
          {(field.fields || []).map((sub) => (
            <div key={sub.apiId}>
              <div className="field-label">{sub.name}</div>
              <FieldEditor field={sub} value={value?.[sub.apiId] ?? null} ctx={{ ...ctx, mdMode: 'edit' }} onChange={(v) => onChange({ ...(value || {}), [sub.apiId]: v })} />
            </div>
          ))}
        </div>
      );
    default:
      return <div className="muted">Тип {field.type} не поддерживается редактором</div>;
  }
}
