/**
 * Webhooks: signed JSON notifications about content events.
 *
 * Request: POST <url>, body JSON { event, deliveryId, sentAt, entry: { id, model, title, status, locales } }
 * Headers: X-Contentry-Event, X-Contentry-Delivery, X-Contentry-Signature: sha256=<HMAC(secret, body)>
 * The receiver recomputes the HMAC over the raw body to verify authenticity.
 */
import { hmacHex, newId } from './util.js';

export const WEBHOOK_EVENTS = Object.freeze({
  'entry.create': 'Запись создана',
  'entry.update': 'Запись изменена',
  'entry.publish': 'Запись опубликована',
  'entry.unpublish': 'Публикация снята',
  'entry.delete': 'Запись удалена',
  'media.upload': 'Файл загружен',
});

const PRIVATE_HOST = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.0\.0\.0|\[?::1\]?$|\[?f[cd][0-9a-f]{2}:)/i;

/** Validates a webhook URL. Private/loopback hosts are refused unless explicitly allowed (SSRF guard). */
export function checkWebhookUrl(url, { allowPrivate = false } = {}) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return 'Некорректный URL';
  }
  if (!['https:', 'http:'].includes(u.protocol)) return 'Только http(s)';
  if (!allowPrivate && u.protocol !== 'https:') return 'Нужен https://';
  if (!allowPrivate && PRIVATE_HOST.test(u.hostname)) return 'Внутренние адреса запрещены';
  return null;
}

export async function signPayload(secret, body) {
  return `sha256=${await hmacHex(secret, body)}`;
}

/**
 * Delivers one event to one webhook.
 * @param {object} hook webhook document (with secret)
 * @param {string} event
 * @param {object} payload
 * @param {{ fetch?: typeof fetch, simulate?: boolean, now?: () => number, timeoutMs?: number }} opts
 * @returns delivery record (without secret), never throws
 */
export async function deliver(hook, event, payload, { fetch: doFetch = globalThis.fetch, simulate = false, now = Date.now, timeoutMs = 5000 } = {}) {
  const id = newId('dl_');
  const body = JSON.stringify({ event, deliveryId: id, sentAt: new Date(now()).toISOString(), ...payload });
  const signature = await signPayload(hook.secret, body);
  const started = now();
  const record = {
    id,
    webhookId: hook.id,
    webhookName: hook.name,
    url: hook.url,
    event,
    entryTitle: payload.entry?.title || payload.media?.name || '',
    at: new Date(started).toISOString(),
    signature,
    simulated: simulate,
  };
  if (simulate) {
    // Static demo: no network. Pretend the endpoint answered quickly.
    return { ...record, status: 200, ok: true, durationMs: 40 + Math.round(Math.random() * 120) };
  }
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await doFetch(hook.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Contentry-Webhooks/1.0',
        'X-Contentry-Event': event,
        'X-Contentry-Delivery': id,
        'X-Contentry-Signature': signature,
      },
      body,
      signal: ctrl.signal,
      redirect: 'manual',
    });
    clearTimeout(timer);
    return { ...record, status: res.status, ok: res.ok, durationMs: now() - started };
  } catch (err) {
    return { ...record, status: 0, ok: false, durationMs: now() - started, error: err.name === 'AbortError' ? `таймаут ${timeoutMs} мс` : String(err.message || err) };
  }
}
