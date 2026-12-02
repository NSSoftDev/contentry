'use client';
import { useState } from 'react';
import { gql } from '../api.js';
import { Modal, useToast, readFile, fileSize, useGql, Spinner } from '../components/ui.js';
import { IconUpload, IconSearch } from '../components/Icons.js';

export const MEDIA_LIST = `query($search: String) { media(search: $search, first: 120) { total items { id name url mime size width height alt createdAt } } }`;
export const UPLOAD = `mutation($name: String!, $mime: String!, $data: String!, $width: Int, $height: Int, $alt: String) {
  uploadMedia(name: $name, mime: $mime, data: $data, width: $width, height: $height, alt: $alt) { id name url mime size width height alt createdAt }
}`;

/** Uploads a File through the GraphQL API. */
export async function uploadFile(file) {
  if (file.size > 5 * 1024 * 1024) throw new Error(`«${file.name}» больше 5 МБ`);
  const { url, width, height } = await readFile(file);
  const { uploadMedia } = await gql(UPLOAD, { name: file.name, mime: file.type || 'application/octet-stream', data: url, width, height, alt: file.name.replace(/\.[^.]+$/, '') });
  return uploadMedia;
}

/** Modal to choose an asset from the library or upload a new one. */
export function MediaPicker({ onPick, onClose, imagesOnly = true }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const { data, loading, reload } = useGql(MEDIA_LIST, { search: q || null }, [q]);
  const [busy, setBusy] = useState(false);
  const items = (data?.media.items || []).filter((m) => !imagesOnly || m.mime.startsWith('image/'));

  async function onUpload(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const m = await uploadFile(file);
      toast(`«${m.name}» загружен`);
      onPick(m);
    } catch (err) {
      toast(err.message, 'error');
      reload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Медиатека" onClose={onClose} wide>
      <div style={{ display: 'flex', gap: 10 }}>
        <label className="search-box" style={{ flex: 1 }}>
          <IconSearch />
          <input className="input" style={{ width: '100%' }} placeholder="Поиск по имени или alt" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <label className="btn btn-primary" style={{ cursor: 'pointer' }}>
          <IconUpload /> {busy ? 'Загрузка…' : 'Загрузить'}
          <input type="file" hidden accept={imagesOnly ? 'image/*' : undefined} onChange={onUpload} disabled={busy} />
        </label>
      </div>
      {loading && !data ? (
        <Spinner />
      ) : (
        <div className="media-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))' }}>
          {items.map((m) => (
            <button key={m.id} type="button" className="media-card" onClick={() => onPick(m)}>
              <span className="thumb" style={{ backgroundImage: m.mime.startsWith('image/') ? `url("${m.url}")` : undefined }} />
              <b>{m.name}</b>
              <small>
                {m.width && m.height ? `${m.width}×${m.height} · ` : ''}
                {fileSize(m.size)}
              </small>
            </button>
          ))}
          {!items.length && <div className="empty">Файлов нет</div>}
        </div>
      )}
    </Modal>
  );
}
