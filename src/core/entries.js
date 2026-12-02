/**
 * Entry data rules: applying edits per locale, required checks before publishing,
 * locale coverage, titles and the denormalised search string.
 *
 * Stored entry:
 *   { id, model, data, published, status, changed, scheduledAt, publishedAt,
 *     createdAt, updatedAt, createdBy, updatedBy, version, locales, search }
 * `data` is the working copy; `published` is the snapshot the content API serves.
 * Localized fields store an object keyed by locale code: { ru: '…', en: '…' }.
 */
import { coerceValue, isFilled, ValidationError } from './fields.js';

export const STATUSES = Object.freeze(['DRAFT', 'REVIEW', 'SCHEDULED', 'PUBLISHED']);

export const STATUS_LABELS = Object.freeze({
  DRAFT: 'Черновик',
  REVIEW: 'На ревью',
  SCHEDULED: 'Запланировано',
  PUBLISHED: 'Опубликовано',
});

/**
 * Applies `changes` (apiId → value for `locale`) on top of `data`.
 * Localized fields are written only for that locale; others are shared by all locales.
 * Unknown keys are rejected so typos in API calls do not silently disappear.
 */
export function applyChanges(model, data, changes, locale) {
  const next = structuredClone(data || {});
  const errors = {};
  const byId = new Map(model.fields.map((f) => [f.apiId, f]));
  for (const [key, raw] of Object.entries(changes || {})) {
    const field = byId.get(key);
    if (!field) {
      errors[key] = 'нет такого поля в модели';
      continue;
    }
    try {
      const value = coerceValue(field, raw);
      if (field.localized) {
        const loc = { ...(next[key] && typeof next[key] === 'object' && !Array.isArray(next[key]) ? next[key] : {}) };
        if (value === null) delete loc[locale];
        else loc[locale] = value;
        if (Object.keys(loc).length) next[key] = loc;
        else delete next[key];
      } else if (value === null) delete next[key];
      else next[key] = value;
    } catch (e) {
      errors[key] = `${field.name}: ${e.message}`;
    }
  }
  if (Object.keys(errors).length) throw new ValidationError(Object.values(errors)[0], errors);
  return next;
}

/** Value of a field for a locale, falling back to another locale when empty. */
export function readValue(field, data, locale, fallback) {
  const raw = data?.[field.apiId];
  if (!field.localized) return raw ?? null;
  if (!raw || typeof raw !== 'object') return null;
  if (isFilled(raw[locale])) return raw[locale];
  return fallback && isFilled(raw[fallback]) ? raw[fallback] : null;
}

/** Required fields must be filled (localized ones in the default locale) before publishing. */
export function assertPublishable(model, data, defaultLocale) {
  const errors = {};
  for (const f of model.fields) {
    if (!f.required) continue;
    const v = f.localized ? data?.[f.apiId]?.[defaultLocale] : data?.[f.apiId];
    if (!isFilled(v)) errors[f.apiId] = `«${f.name}» обязательно${f.localized ? ` (${defaultLocale.toUpperCase()})` : ''}`;
  }
  if (Object.keys(errors).length) throw new ValidationError(`Нельзя опубликовать: ${Object.values(errors)[0]}`, errors);
}

/** Locales in which the entry has its title filled. */
export function filledLocales(model, data, locales) {
  const title = model.fields.find((f) => f.apiId === model.titleField);
  const localized = model.fields.filter((f) => f.localized);
  return locales.filter((code) => {
    if (title?.localized) return isFilled(data?.[title.apiId]?.[code]);
    return localized.some((f) => isFilled(data?.[f.apiId]?.[code])) || (!localized.length && code === locales[0]);
  });
}

export function entryTitle(model, data, locale, fallback) {
  const f = model.fields.find((x) => x.apiId === model.titleField);
  if (!f) return 'Без названия';
  return readValue(f, data, locale, fallback) || readValue(f, data, fallback, fallback) || 'Без названия';
}

/** Lower-cased text of all text-like fields in all locales, for simple full-text search. */
export function searchText(model, data) {
  const parts = [];
  const push = (v) => {
    if (typeof v === 'string') parts.push(v);
  };
  for (const f of model.fields) {
    if (!['text', 'uid', 'richText'].includes(f.type)) continue;
    const v = data?.[f.apiId];
    if (f.localized && v && typeof v === 'object') Object.values(v).forEach(push);
    else push(v);
  }
  return parts.join(' \n ').toLowerCase().slice(0, 20000);
}

/** Ids of every entry/media this data references (for "used in" counters and cleanup). */
export function collectRefs(model, data) {
  const entries = new Set();
  const media = new Set();
  const visit = (field, v) => {
    if (v == null) return;
    if (field.type === 'reference') (Array.isArray(v) ? v : [v]).forEach((id) => entries.add(id));
    if (field.type === 'media') media.add(v);
    if (field.type === 'component') for (const sub of field.fields || []) visit(sub, v[sub.apiId]);
  };
  for (const f of model.fields) {
    const v = data?.[f.apiId];
    if (f.localized && v && typeof v === 'object' && !Array.isArray(v)) Object.values(v).forEach((x) => visit(f, x));
    else visit(f, v);
  }
  return { entries: [...entries], media: [...media] };
}

/** Number of words in markdown (for the editor footer). */
export const wordCount = (md) => (String(md || '').replace(/[#>*_`[\]()!-]/g, ' ').match(/[\p{L}\p{N}]+/gu) || []).length;
