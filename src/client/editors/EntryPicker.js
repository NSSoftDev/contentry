'use client';
import { useState } from 'react';
import { Modal, useGql, Spinner, StatusBadge } from '../components/ui.js';
import { IconSearch, IconCheck } from '../components/Icons.js';

const LIST = `query($model: String, $search: String) { entries(model: $model, search: $search, first: 40) { items { id title status } } }`;

/** Modal to select entries of the target model for a reference field. */
export function EntryPicker({ model, selected, many, onChange, onClose }) {
  const [q, setQ] = useState('');
  const { data, loading } = useGql(LIST, { model: model.apiId, search: q || null }, [model.apiId, q]);
  const [picked, setPicked] = useState(() => new Set(selected));

  const toggle = (id) => {
    if (!many) {
      onChange([id]);
      onClose();
      return;
    }
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };

  return (
    <Modal
      title={`Выбрать: ${model.name}`}
      onClose={onClose}
      footer={
        many && (
          <>
            <button type="button" className="btn" onClick={onClose}>Отмена</button>
            <button type="button" className="btn btn-primary" onClick={() => (onChange([...picked]), onClose())}>
              Готово · {picked.size}
            </button>
          </>
        )
      }
    >
      <label className="search-box">
        <IconSearch />
        <input className="input" style={{ width: '100%' }} autoFocus placeholder="Поиск" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      {loading && !data ? (
        <Spinner />
      ) : (
        <div className="picker-list">
          {data?.entries.items.map((e) => (
            <button key={e.id} type="button" className={`picker-item${picked.has(e.id) ? ' is-selected' : ''}`} onClick={() => toggle(e.id)}>
              <span style={{ width: 18, color: '#67e8f9' }}>{picked.has(e.id) && <IconCheck size={16} />}</span>
              <span style={{ flex: 1, fontWeight: 600 }}>{e.title}</span>
              <StatusBadge status={e.status} />
            </button>
          ))}
          {data && !data.entries.items.length && <div className="empty">Ничего не найдено</div>}
        </div>
      )}
    </Modal>
  );
}
