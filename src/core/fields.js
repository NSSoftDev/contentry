/**
 * Field type registry.
 *
 * Every field of a content model has a `type` from this registry. A type knows how to:
 *   • validate and normalise a value coming from an editor or the API (`coerce`);
 *   • report whether a value counts as "filled" (for required checks and locale badges);
 *   • describe itself in JSON Schema (model export).
 * GraphQL output/input types are derived in schema.js from the same `type` names.
 */

export const FIELD_TYPES = Object.freeze({
  text: { label: 'Текст', icon: 'pen', localizable: true, description: 'Короткая строка до 500 символов' },
  richText: { label: 'Rich text', icon: 'doc', localizable: true, description: 'Markdown с превью, отдаётся в API и как HTML' },
  uid: { label: 'UID', icon: 'hash', localizable: false, description: 'Уникальный slug для URL' },
  number: { label: 'Число', icon: 'hash', localizable: false, description: 'Целое или дробное число' },
  boolean: { label: 'Boolean', icon: 'check', localizable: false, description: 'Да / нет' },
  date: { label: 'Дата', icon: 'calendar', localizable: false, description: 'Дата и время в ISO 8601' },
  enum: { label: 'Список', icon: 'list', localizable: false, description: 'Одно значение из заданных вариантов' },
  media: { label: 'Медиа', icon: 'image', localizable: true, description: 'Картинка или файл из медиатеки' },
  reference: { label: 'Ссылка', icon: 'link', localizable: false, description: 'Связь с записями другой модели' },
  json: { label: 'JSON', icon: 'code', localizable: false, description: 'Произвольная JSON-структура' },
  component: { label: 'Компонент', icon: 'layers', localizable: true, description: 'Группа вложенных полей (например, SEO)' },
  geo: { label: 'Гео', icon: 'globe', localizable: false, description: 'Координаты: широта и долгота' },
});

/** Types allowed inside a component (no nesting of components or references). */
export const COMPONENT_SUBTYPES = Object.freeze(['text', 'richText', 'number', 'boolean', 'date', 'enum', 'media']);

export const TEXT_MAX = 500;
export const RICH_TEXT_MAX = 100_000;
export const API_ID_RE = /^[a-z][a-zA-Z0-9]{0,39}$/;
export const ENUM_VALUE_RE = /^[A-Z][A-Z0-9_]{0,39}$/;

export class ValidationError extends Error {
  /** @param {string} message  @param {Record<string,string>} [fields] field apiId → message */
  constructor(message, fields = {}) {
    super(message);
    this.name = 'ValidationError';
    this.fields = fields;
  }
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Validates and normalises one (non-localized) value for a field definition.
 * Returns `null` for "empty". Throws a plain Error with a Russian message on bad input.
 */
export function coerceValue(field, value) {
  if (value === undefined || value === null || value === '') return null;
  switch (field.type) {
    case 'text': {
      const s = String(value).replace(/\s+/g, ' ').trim();
      if (s.length > TEXT_MAX) throw new Error(`не длиннее ${TEXT_MAX} символов`);
      return s || null;
    }
    case 'richText': {
      const s = String(value).replace(/\r\n/g, '\n');
      if (s.length > RICH_TEXT_MAX) throw new Error('текст слишком длинный');
      return s.trim() ? s : null;
    }
    case 'uid': {
      const s = slugify(String(value));
      if (!s) throw new Error('только латиница, цифры и дефисы');
      return s;
    }
    case 'number': {
      const n = typeof value === 'number' ? value : Number(String(value).replace(',', '.'));
      if (!Number.isFinite(n)) throw new Error('должно быть числом');
      if (field.min != null && n < field.min) throw new Error(`не меньше ${field.min}`);
      if (field.max != null && n > field.max) throw new Error(`не больше ${field.max}`);
      return n;
    }
    case 'boolean':
      if (typeof value === 'boolean') return value;
      if (value === 'true' || value === 1) return true;
      if (value === 'false' || value === 0) return false;
      throw new Error('должно быть true или false');
    case 'date': {
      const d = new Date(value);
      if (Number.isNaN(d.getTime())) throw new Error('некорректная дата');
      return d.toISOString();
    }
    case 'enum': {
      const s = String(value);
      if (!(field.options || []).includes(s)) throw new Error(`одно из: ${(field.options || []).join(', ')}`);
      return s;
    }
    case 'media':
      if (typeof value !== 'string' || !/^[\w-]{1,64}$/.test(value)) throw new Error('некорректный id файла');
      return value;
    case 'reference': {
      const ids = Array.isArray(value) ? value : [value];
      if (!ids.every((id) => typeof id === 'string' && /^[\w-]{1,64}$/.test(id))) throw new Error('некорректная ссылка');
      const unique = [...new Set(ids)];
      if (field.many) return unique.length ? unique : null;
      if (unique.length > 1) throw new Error('можно выбрать только одну запись');
      return unique[0] || null;
    }
    case 'json': {
      let v = value;
      if (typeof v === 'string') {
        try {
          v = JSON.parse(v);
        } catch {
          throw new Error('некорректный JSON');
        }
      }
      if (JSON.stringify(v).length > 50_000) throw new Error('JSON слишком большой');
      return v;
    }
    case 'component': {
      if (!isPlainObject(value)) throw new Error('ожидается объект');
      const out = {};
      for (const sub of field.fields || []) {
        try {
          const v = coerceValue(sub, value[sub.apiId]);
          if (v !== null) out[sub.apiId] = v;
        } catch (e) {
          throw new Error(`${sub.name}: ${e.message}`);
        }
      }
      return Object.keys(out).length ? out : null;
    }
    case 'geo': {
      if (!isPlainObject(value)) throw new Error('ожидается { lat, lng }');
      const lat = Number(value.lat);
      const lng = Number(value.lng);
      if (!Number.isFinite(lat) || lat < -90 || lat > 90) throw new Error('широта от -90 до 90');
      if (!Number.isFinite(lng) || lng < -180 || lng > 180) throw new Error('долгота от -180 до 180');
      return { lat, lng };
    }
    default:
      throw new Error(`неизвестный тип поля ${field.type}`);
  }
}

/** Whether a stored (non-localized) value counts as filled. */
export const isFilled = (v) => !(v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0));

/** Cyrillic → Latin transliteration used for slugs. */
const TRANSLIT = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o',
  п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu',
  я: 'ya', ў: 'o', қ: 'q', ғ: 'g', ҳ: 'h',
};

/** "Как мы ускорили API в 4 раза" → "kak-my-uskorili-api-v-4-raza" */
export function slugify(input) {
  return String(input)
    .toLowerCase()
    .split('')
    .map((ch) => (ch in TRANSLIT ? TRANSLIT[ch] : ch))
    .join('')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9/]+/g, '-')
    .replace(/\/+/g, '/')
    .replace(/(^[-/]+|[-/]+$)/g, '')
    .slice(0, 96);
}

/** JSON Schema fragment for one field (used by "JSON-схема" export). */
export function fieldJsonSchema(field, locales) {
  const base = (() => {
    switch (field.type) {
      case 'text':
        return { type: 'string', maxLength: TEXT_MAX };
      case 'richText':
        return { type: 'string', contentMediaType: 'text/markdown' };
      case 'uid':
        return { type: 'string', pattern: '^[a-z0-9]+(?:[-/][a-z0-9]+)*$' };
      case 'number':
        return { type: 'number', ...(field.min != null ? { minimum: field.min } : {}), ...(field.max != null ? { maximum: field.max } : {}) };
      case 'boolean':
        return { type: 'boolean' };
      case 'date':
        return { type: 'string', format: 'date-time' };
      case 'enum':
        return { type: 'string', enum: field.options || [] };
      case 'media':
        return { type: 'string', description: 'Media id' };
      case 'reference':
        return field.many
          ? { type: 'array', items: { type: 'string' }, description: `→ ${field.target}` }
          : { type: 'string', description: `→ ${field.target}` };
      case 'json':
        return {};
      case 'component':
        return {
          type: 'object',
          properties: Object.fromEntries((field.fields || []).map((f) => [f.apiId, fieldJsonSchema({ ...f, localized: false }, locales)])),
        };
      case 'geo':
        return { type: 'object', properties: { lat: { type: 'number' }, lng: { type: 'number' } }, required: ['lat', 'lng'] };
      default:
        return {};
    }
  })();
  const schema = { title: field.name, ...base };
  if (!field.localized) return schema;
  return { title: field.name, type: 'object', properties: Object.fromEntries(locales.map((l) => [l, base])), additionalProperties: false };
}
