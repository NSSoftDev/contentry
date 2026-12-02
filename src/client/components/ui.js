'use client';
/**
 * Shared UI atoms, toasts, modal, dropdown and the data-fetching hook.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { gql } from '../api.js';
import { IconCheck, IconAlert, IconX } from './Icons.js';
import { STATUS_LABELS } from '../../core/entries.js';

// ── Data hook ──────────────────────────────────────────────────────────────
/** Runs a GraphQL query on mount and whenever `deps` change. */
export function useGql(query, variables, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const seq = useRef(0);
  const run = useCallback(async () => {
    const n = ++seq.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await gql(query, variables);
      if (n === seq.current) setState({ data, error: null, loading: false });
    } catch (error) {
      if (n === seq.current) setState({ data: null, error, loading: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    run();
  }, [run]);
  return { ...state, reload: run };
}

// ── Toasts ─────────────────────────────────────────────────────────────────
const ToastContext = createContext(() => {});
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((text, kind = 'ok') => {
    const id = Math.random().toString(36).slice(2);
    setItems((list) => [...list.slice(-3), { id, text, kind }]);
    setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), kind === 'error' ? 6000 : 3200);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast is-${t.kind}`}>
            {t.kind === 'error' ? <IconAlert /> : <IconCheck />} {t.text}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
export const useToast = () => useContext(ToastContext);

// ── Modal ──────────────────────────────────────────────────────────────────
export function Modal({ title, onClose, children, footer, wide }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Закрыть">
            <IconX />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

// ── Dropdown ───────────────────────────────────────────────────────────────
export function Dropdown({ trigger, children, align = 'right' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  return (
    <div className="dropdown" ref={ref}>
      {trigger({ open, toggle: () => setOpen((v) => !v) })}
      {open && (
        <div className="menu" style={align === 'left' ? { left: 0, right: 'auto' } : undefined} onClick={() => setOpen(false)}>
          {children}
        </div>
      )}
    </div>
  );
}

// ── Small pieces ───────────────────────────────────────────────────────────
export const StatusBadge = ({ status, changed }) => (
  <span style={{ display: 'inline-flex', gap: 6 }}>
    <span className={`badge badge-${status}`}>{STATUS_LABELS[status] || status}</span>
    {changed && <span className="badge badge-changed">Есть изменения</span>}
  </span>
);

export function Avatar({ user, size = 26 }) {
  const initials = (user?.name || '?').split(' ').map((p) => p[0]).slice(0, 2).join('');
  const c = user?.color || '#4f8df9';
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.38, background: `linear-gradient(135deg, ${c}, #e0457b)` }} title={user?.name}>
      {initials}
    </span>
  );
}

export const LocaleChips = ({ all, filled = [] }) => (
  <span className="locs">
    {all.map((code) => (
      <span key={code} className={`loc${filled.includes(code) ? ' is-on' : ''}`}>
        {code.toUpperCase()}
      </span>
    ))}
  </span>
);

export const Spinner = () => (
  <div className="loading">
    <div className="spinner" />
  </div>
);

export const Switch = ({ on, onChange, label }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch${on ? ' is-on' : ''}`} onClick={() => onChange(!on)} />
);

/** "5 мин назад", "вчера", "3 дня назад", "14 ноября" */
export function timeAgo(iso) {
  if (!iso) return '—';
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 0) {
    const d = new Date(iso);
    return `${d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}, ${d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`;
  }
  if (diff < 60) return 'только что';
  if (diff < 3600) return `${Math.floor(diff / 60)} мин назад`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} ч назад`;
  if (diff < 172800) return 'вчера';
  if (diff < 86400 * 7) {
    const n = Math.floor(diff / 86400);
    return `${n} ${n < 5 ? 'дня' : 'дней'} назад`;
  }
  return new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
}

export function shortAgo(iso) {
  const s = timeAgo(iso);
  return s.replace(' назад', '');
}

export const fileSize = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1).replace('.', ',')} МБ` : b >= 1024 ? `${Math.round(b / 1024)} КБ` : `${b} Б`);

export function plural(n, forms) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return forms[2];
  if (b > 1 && b < 5) return forms[1];
  if (b === 1) return forms[0];
  return forms[2];
}

export const grouped = (n) => Number(n || 0).toLocaleString('ru-RU').replace(/\s/g, ' ');

/** Reads a File into a data: URL plus image dimensions (when it is an image). */
export function readFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
    reader.onload = () => {
      const url = String(reader.result);
      if (!file.type.startsWith('image/')) return resolve({ url, width: null, height: null });
      const img = new Image();
      img.onload = () => resolve({ url, width: img.naturalWidth || null, height: img.naturalHeight || null });
      img.onerror = () => resolve({ url, width: null, height: null });
      img.src = url;
    };
    reader.readAsDataURL(file);
  });
}
