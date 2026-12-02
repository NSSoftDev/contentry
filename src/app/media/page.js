'use client';
import { useState } from 'react';
import { Shell, useProject } from '../../client/components/Shell.js';
import { gql } from '../../client/api.js';
import { useGql, useToast, Spinner, fileSize, timeAgo, plural } from '../../client/components/ui.js';
import { IconSearch, IconUpload, IconCopy, IconTrash, IconDoc } from '../../client/components/Icons.js';
import { MEDIA_LIST, uploadFile } from '../../client/editors/MediaPicker.js';

function Media() {
  const toast = useToast();
  const { refresh } = useProject();
  const [q, setQ] = useState('');
  const { data, loading, reload } = useGql(MEDIA_LIST, { search: q || null }, [q]);
  const [selected, setSelected] = useState(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [alt, setAlt] = useState('');
  const [usage, setUsage] = useState(null);
  const items = data?.media.items || [];
  const current = items.find((m) => m.id === selected);

  async function select(m) {
    setSelected(m.id);
    setAlt(m.alt || '');
    setUsage(null);
    const r = await gql('query($id: ID!) { mediaUsage(id: $id) }', { id: m.id });
    setUsage(r.mediaUsage);
  }

  async function upload(files) {
    setBusy(true);
    try {
      for (const file of files) {
        const m = await uploadFile(file);
        toast(`«${m.name}» загружен`);
      }
      await reload();
      refresh();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function saveAlt() {
    try {
      await gql('mutation($id: ID!, $alt: String) { updateMedia(id: $id, alt: $alt) { id } }', { id: current.id, alt });
      toast('Alt-текст сохранён');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  async function remove() {
    try {
      await gql('mutation($id: ID!) { deleteMedia(id: $id) }', { id: current.id });
      toast('Файл удалён');
      setSelected(null);
      reload();
      refresh();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Медиатека</h1>
          <p>
            {data ? `${data.media.total} ${plural(data.media.total, ['файл', 'файла', 'файлов'])}` : '…'} · PNG, JPEG, WebP, GIF, SVG, AVIF, PDF и MP4 до 5 МБ
          </p>
        </div>
        <div className="page-actions">
          <label className="search-box">
            <IconSearch />
            <input className="input" type="search" placeholder="Поиск по имени или alt" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <label className="btn btn-primary" style={{ cursor: 'pointer' }}>
            <IconUpload /> {busy ? 'Загрузка…' : 'Загрузить'}
            <input type="file" hidden multiple onChange={(e) => (upload([...e.target.files]), (e.target.value = ''))} />
          </label>
        </div>
      </header>
      <div
        className={`dropzone${over ? ' is-over' : ''}`}
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          upload([...e.dataTransfer.files]);
        }}
      >
        <IconUpload size={22} />
        Перетащите файлы сюда — они появятся в медиатеке и станут доступны в API
      </div>
      <div className="media-layout">
        {loading && !data ? (
          <Spinner />
        ) : (
          <div className="media-grid">
            {items.map((m) => (
              <button key={m.id} type="button" className={`media-card${selected === m.id ? ' is-selected' : ''}`} onClick={() => select(m)}>
                <span className="thumb" style={m.mime.startsWith('image/') ? { backgroundImage: `url("${m.url}")` } : { display: 'grid', placeItems: 'center' }}>
                  {!m.mime.startsWith('image/') && <IconDoc size={28} />}
                </span>
                <b>{m.name}</b>
                <small>
                  {m.width && m.height ? `${m.width}×${m.height} · ` : ''}
                  {fileSize(m.size)}
                </small>
              </button>
            ))}
            {!items.length && <div className="empty">Ничего не найдено</div>}
          </div>
        )}
        <aside className="panel panel-pad" style={{ position: 'sticky', top: 20 }}>
          {current ? (
            <div style={{ display: 'grid', gap: 14 }}>
              {current.mime.startsWith('image/') && <img src={current.url} alt={current.alt} style={{ width: '100%', borderRadius: 12, background: '#1b1e27' }} />}
              <h2 className="panel-title" style={{ margin: 0, wordBreak: 'break-all' }}>
                {current.name}
              </h2>
              <dl className="kv">
                <dt>Тип</dt>
                <dd>{current.mime}</dd>
                <dt>Размер</dt>
                <dd>{fileSize(current.size)}</dd>
                {current.width && (
                  <>
                    <dt>Размеры</dt>
                    <dd>
                      {current.width}×{current.height}
                    </dd>
                  </>
                )}
                <dt>Загружен</dt>
                <dd>{timeAgo(current.createdAt)}</dd>
                <dt>Используется</dt>
                <dd>{usage == null ? '…' : usage ? `в ${usage} ${plural(usage, ['записи', 'записях', 'записях'])}` : 'нигде'}</dd>
                <dt>ID</dt>
                <dd className="mono">{current.id}</dd>
              </dl>
              <label>
                <div className="field-label">Alt-текст</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input className="input" value={alt} onChange={(e) => setAlt(e.target.value)} />
                  <button type="button" className="btn" onClick={saveAlt} disabled={alt === (current.alt || '')}>
                    OK
                  </button>
                </div>
              </label>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn"
                  style={{ flex: 1 }}
                  onClick={() => {
                    navigator.clipboard?.writeText(current.url.startsWith('data:') ? current.id : new URL(current.url, window.location.href).href);
                    toast(current.url.startsWith('data:') ? 'ID файла скопирован' : 'Ссылка скопирована');
                  }}
                >
                  <IconCopy size={16} /> {current.url.startsWith('data:') ? 'Копировать ID' : 'Копировать URL'}
                </button>
                <button type="button" className="btn btn-danger" onClick={remove} disabled={usage > 0} title={usage > 0 ? 'Файл используется в записях' : 'Удалить'}>
                  <IconTrash size={16} />
                </button>
              </div>
            </div>
          ) : (
            <p className="muted" style={{ margin: 0 }}>Выберите файл, чтобы увидеть детали, изменить alt-текст или скопировать ссылку.</p>
          )}
        </aside>
      </div>
    </>
  );
}

export default function MediaPage() {
  return (
    <Shell>
      <Media />
    </Shell>
  );
}
