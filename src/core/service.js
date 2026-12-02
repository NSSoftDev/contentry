/**
 * CmsService — all business rules of Contentry, independent of HTTP and of the database.
 * The GraphQL layer (schema.js) calls it; repositories (repo/*.js) only store data.
 *
 * Runs on the server (Next.js route handler + MongoRepo) and, unchanged, in the browser
 * for the static demo (MemoryRepo persisted to localStorage).
 */
import { validateModel, modelJsonSchema } from './models.js';
import { ValidationError, slugify, isFilled } from './fields.js';
import { STATUSES, applyChanges, assertPublishable, filledLocales, entryTitle, searchText, collectRefs } from './entries.js';
import { WEBHOOK_EVENTS, checkWebhookUrl, deliver } from './webhooks.js';
import { newId, randomHex, NotFoundError, ConflictError, AuthError, ForbiddenError } from './util.js';

export const ROLES = Object.freeze({ admin: 'Администратор', editor: 'Редактор' });
export const LOCALE_RE = /^[a-z]{2}(-[a-z]{2})?$/;
export const MEDIA_MAX_BYTES = 5 * 1024 * 1024;
const MEDIA_MIME = /^(image\/(png|jpeg|webp|gif|svg\+xml|avif)|application\/pdf|video\/mp4)$/;

/** 'pt-br' → 'PT_BR' (GraphQL enum value for a locale code). */
export const localeEnum = (code) => code.toUpperCase().replace('-', '_');
export const localeFromEnum = (v) => String(v).toLowerCase().replace('_', '-');

const equal = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export class CmsService {
  /**
   * @param {object} deps
   * @param {object} deps.repo MemoryRepo | MongoRepo
   * @param {{ verifyPassword(p: string, hash: string): Promise<boolean>, issueToken(userId: string): Promise<string>, verifyToken(t: string): Promise<string|null> }} deps.auth
   * @param {(media: object) => string} [deps.mediaUrl] public URL of an asset
   * @param {{ simulate?: boolean, allowPrivate?: boolean, fetch?: typeof fetch }} [deps.webhooks]
   * @param {() => number} [deps.now]
   * @param {boolean} [deps.inlineMedia] keep uploads as data: URLs on the asset (static demo)
   */
  constructor({ repo, auth, mediaUrl, webhooks = {}, now = () => Date.now(), inlineMedia = false }) {
    this.inlineMedia = inlineMedia;
    this.repo = repo;
    this.auth = auth;
    this.now = now;
    this.mediaUrlFn = mediaUrl || ((m) => m.url || `/api/media/${m.id}`);
    this.webhookOpts = webhooks;
    this.pending = new Set();
  }

  nowIso() {
    return new Date(this.now()).toISOString();
  }

  /** Resolves when all background webhook deliveries have finished (tests, graceful shutdown). */
  async idle() {
    while (this.pending.size) await Promise.allSettled([...this.pending]);
  }

  background(promise) {
    const p = promise.catch((err) => console.error('[contentry] background task failed', err)).finally(() => this.pending.delete(p));
    this.pending.add(p);
    return p;
  }

  // ── Settings ───────────────────────────────────────────────────────────

  async settings() {
    const s = await this.repo.getSettings();
    if (!s) throw new Error('Проект не инициализирован: выполните npm run seed');
    return s;
  }

  async localeCodes() {
    return (await this.settings()).locales.map((l) => l.code);
  }

  /** Normalises a locale argument (enum value or code) and checks it exists. */
  async resolveLocale(input) {
    const s = await this.settings();
    if (!input) return s.defaultLocale;
    const code = localeFromEnum(input);
    if (!s.locales.some((l) => l.code === code)) throw new ValidationError(`Локаль «${input}» не включена в проекте`);
    return code;
  }

  async saveProject(user, input) {
    this.requireRole(user, 'admin');
    const cur = await this.settings();
    const locales = [];
    const seen = new Set();
    for (const l of input.locales || cur.locales) {
      const code = String(l.code || '').trim().toLowerCase();
      if (!LOCALE_RE.test(code)) throw new ValidationError(`Код локали «${l.code}» — формат ru или pt-br`);
      if (seen.has(code)) continue;
      seen.add(code);
      locales.push({ code, name: String(l.name || code).trim().slice(0, 40) });
    }
    if (!locales.length) throw new ValidationError('Нужна хотя бы одна локаль');
    const defaultLocale = locales.some((l) => l.code === input.defaultLocale) ? input.defaultLocale : locales[0].code;
    const next = {
      ...cur,
      project: { ...cur.project, name: String(input.name ?? cur.project.name).trim().slice(0, 60) || cur.project.name },
      locales,
      defaultLocale,
      fallback: input.fallback ?? cur.fallback,
    };
    await this.repo.saveSettings(next);
    if (!equal(next.locales, cur.locales) || next.defaultLocale !== cur.defaultLocale) await this.repo.bumpRevision();
    return next;
  }

  async regenerateDeliveryToken(user) {
    this.requireRole(user, 'admin');
    const s = await this.settings();
    const next = { ...s, deliveryToken: `ctd_${randomHex(20)}` };
    await this.repo.saveSettings(next);
    return next;
  }

  // ── Auth ───────────────────────────────────────────────────────────────

  async login(email, password) {
    const user = await this.repo.getUserByEmail(String(email || '').trim().toLowerCase());
    if (!user || !(await this.auth.verifyPassword(String(password || ''), user.passwordHash))) throw new AuthError('Неверный email или пароль');
    return { token: await this.auth.issueToken(user.id), user: CmsService.publicUser(user) };
  }

  /**
   * Access level for a bearer token: a signed-in user (management) or the project's
   * delivery token (read-only published content).
   */
  async authenticate(token) {
    if (!token) return { user: null, delivery: false };
    const s = await this.settings();
    if (s.deliveryToken && token === s.deliveryToken) return { user: null, delivery: true };
    const id = await this.auth.verifyToken(token);
    const user = id ? await this.repo.getUser(id) : null;
    return { user: user ? CmsService.publicUser(user) : null, delivery: false };
  }

  static publicUser(u) {
    return { id: u.id, name: u.name, email: u.email, role: u.role, color: u.color || '#4f8df9' };
  }

  requireUser(user) {
    if (!user) throw new AuthError();
    return user;
  }

  requireRole(user, role) {
    this.requireUser(user);
    if (role === 'admin' && user.role !== 'admin') throw new ForbiddenError('Действие доступно только администратору');
    return user;
  }

  // ── Models ─────────────────────────────────────────────────────────────

  listModels() {
    return this.repo.listModels();
  }

  async getModel(apiId) {
    const m = await this.repo.getModel(apiId);
    if (!m) throw new NotFoundError(`Модель «${apiId}» не найдена`);
    return m;
  }

  async modelSchema(apiId) {
    const [model, settings] = await Promise.all([this.getModel(apiId), this.settings()]);
    return modelJsonSchema(model, settings.locales);
  }

  /** Creates or updates a model. `input.originalApiId` identifies the model being edited. */
  async saveModel(user, input) {
    this.requireRole(user, 'admin');
    const all = await this.repo.listModels();
    const originalId = input.originalApiId || null;
    const existing = originalId ? all.find((m) => m.apiId === originalId) : null;
    if (originalId && !existing) throw new NotFoundError(`Модель «${originalId}» не найдена`);
    const others = all.filter((m) => m.apiId !== originalId);
    const model = validateModel(input, others);
    const counts = await this.repo.countByModel();
    const entryCount = existing ? counts[existing.apiId] || 0 : 0;

    if (existing) {
      if (existing.apiId !== model.apiId) {
        if (entryCount) throw new ConflictError('Нельзя сменить API ID модели, в которой есть записи');
        if (others.some((m) => m.fields.some((f) => f.target === existing.apiId))) throw new ConflictError('На модель ссылаются другие модели — сначала уберите ссылки');
      }
      if (entryCount) {
        for (const f of model.fields) {
          const old = existing.fields.find((x) => x.apiId === f.apiId);
          if (old && (old.type !== f.type || old.localized !== f.localized || Boolean(old.many) !== Boolean(f.many))) {
            throw new ConflictError(`Поле «${f.name}»: нельзя менять тип, локализацию или множественность, пока в модели есть записи`);
          }
        }
      }
      const saved = { ...model, position: existing.position ?? 0, createdAt: existing.createdAt, updatedAt: this.nowIso() };
      if (existing.apiId !== model.apiId) {
        await this.repo.deleteModel(existing.apiId);
        await this.repo.insertModel(saved);
      } else await this.repo.updateModel(model.apiId, saved);
      await this.repo.bumpRevision();
      return saved;
    }
    const saved = { ...model, position: all.length, createdAt: this.nowIso(), updatedAt: this.nowIso() };
    await this.repo.insertModel(saved);
    await this.repo.bumpRevision();
    return saved;
  }

  async deleteModel(user, apiId) {
    this.requireRole(user, 'admin');
    await this.getModel(apiId);
    const count = (await this.repo.countByModel())[apiId] || 0;
    if (count) throw new ConflictError(`В модели ${count} записей — сначала удалите их`);
    const referrers = (await this.repo.listModels()).filter((m) => m.apiId !== apiId && m.fields.some((f) => f.target === apiId));
    if (referrers.length) throw new ConflictError(`На модель ссылается «${referrers[0].name}»`);
    await this.repo.deleteModel(apiId);
    await this.repo.bumpRevision();
    return true;
  }

  // ── Entries ────────────────────────────────────────────────────────────

  async getEntry(id) {
    const e = await this.repo.getEntry(id);
    if (!e) throw new NotFoundError('Запись не найдена');
    return e;
  }

  /** Admin listing with filters (works on the working copy, all statuses). */
  async listEntries(user, { model, search, status, ids, first = 30, skip = 0 } = {}) {
    this.requireUser(user);
    if (status && !STATUSES.includes(status)) throw new ValidationError('Неизвестный статус');
    return this.repo.queryEntries({
      model: model || undefined,
      ids: Array.isArray(ids) ? ids.slice(0, 100) : undefined,
      status: status || undefined,
      search: search?.trim() || undefined,
      sort: { path: 'updatedAt', dir: -1 },
      skip: Math.max(0, skip),
      limit: Math.min(Math.max(1, first), 100),
    });
  }

  /** Fills an empty UID field from the title and makes it unique with a numeric suffix. */
  async autofillUid(model, data, defaultLocale, excludeId) {
    const uid = model.fields.find((f) => f.type === 'uid');
    if (!uid || isFilled(data[uid.apiId])) return data;
    const title = model.fields.find((f) => f.apiId === model.titleField);
    const source = title?.localized ? data[title.apiId]?.[defaultLocale] : data[title?.apiId];
    if (!source) return data;
    const base = slugify(source) || 'entry';
    let candidate = base;
    for (let n = 2; await this.repo.findDuplicate(model.apiId, `data.${uid.apiId}`, candidate, excludeId); n++) candidate = `${base}-${n}`;
    return { ...data, [uid.apiId]: candidate };
  }

  /** Unique fields: no other entry of the model may hold the same value (per locale if localized). */
  async assertUnique(model, data, locales, excludeId) {
    for (const f of model.fields.filter((x) => x.unique)) {
      const checks = f.localized ? locales.map((l) => [`data.${f.apiId}.${l}`, data[f.apiId]?.[l], l]) : [[`data.${f.apiId}`, data[f.apiId], null]];
      for (const [path, value, loc] of checks) {
        if (!isFilled(value)) continue;
        const dup = await this.repo.findDuplicate(model.apiId, path, value, excludeId);
        if (dup) throw new ValidationError(`«${f.name}»${loc ? ` (${loc.toUpperCase()})` : ''}: значение «${value}» уже занято`, { [f.apiId]: 'уже занято' });
      }
    }
  }

  derived(model, data, locales) {
    const refs = collectRefs(model, data);
    return { locales: filledLocales(model, data, locales), search: searchText(model, data), refs: refs.entries, mediaRefs: refs.media };
  }

  async createEntry(user, modelId, changes, { locale, status = 'DRAFT' } = {}) {
    this.requireUser(user);
    const model = await this.getModel(modelId);
    const s = await this.settings();
    const loc = await this.resolveLocale(locale);
    const codes = s.locales.map((l) => l.code);
    let data = applyChanges(model, {}, changes, loc);
    const id = newId();
    data = await this.autofillUid(model, data, s.defaultLocale, id);
    await this.assertUnique(model, data, codes, id);
    await this.assertRefsExist(model, data);
    const now = this.nowIso();
    const entry = {
      id,
      model: model.apiId,
      data,
      published: null,
      status: status === 'REVIEW' ? 'REVIEW' : 'DRAFT',
      changed: false,
      scheduledAt: null,
      publishedAt: null,
      firstPublishedAt: null,
      createdAt: now,
      updatedAt: now,
      createdBy: user.id,
      updatedBy: user.id,
      version: 1,
      ...this.derived(model, data, codes),
    };
    await this.repo.insertEntry(entry);
    await this.repo.insertVersion({ entryId: id, version: 1, data, status: entry.status, by: user.id, at: now, note: 'Создана' });
    this.dispatch('entry.create', entry, model);
    if (status === 'PUBLISHED') return this.publishEntry(user, id);
    return entry;
  }

  /** Referenced entries must exist and belong to the field's target model. */
  async assertRefsExist(model, data) {
    for (const f of model.fields.filter((x) => x.type === 'reference')) {
      const ids = [].concat(data[f.apiId] || []);
      if (!ids.length) continue;
      const found = await this.repo.getEntries(ids);
      const ok = new Set(found.filter((e) => e.model === f.target).map((e) => e.id));
      const missing = ids.find((id) => !ok.has(id));
      if (missing) throw new ValidationError(`«${f.name}»: запись ${missing} не найдена в модели «${f.target}»`, { [f.apiId]: 'не найдена' });
    }
  }

  /**
   * Saves changes for one locale and/or moves the entry through the workflow.
   * `expectedVersion` enables optimistic locking: if someone saved in between, a
   * ConflictError is thrown instead of silently overwriting their work.
   */
  async updateEntry(user, id, changes = {}, { locale, status, scheduledAt, expectedVersion } = {}) {
    this.requireUser(user);
    const cur = await this.getEntry(id);
    const model = await this.getModel(cur.model);
    const s = await this.settings();
    const codes = s.locales.map((l) => l.code);
    const loc = await this.resolveLocale(locale);
    if (expectedVersion != null && expectedVersion !== cur.version) throw this.conflict(cur);

    let data = applyChanges(model, cur.data, changes, loc);
    data = await this.autofillUid(model, data, s.defaultLocale, id);
    await this.assertUnique(model, data, codes, id);
    await this.assertRefsExist(model, data);

    let nextStatus = cur.status;
    let nextScheduled = cur.scheduledAt;
    if (status && status !== cur.status) {
      if (!STATUSES.includes(status)) throw new ValidationError('Неизвестный статус');
      if (status === 'SCHEDULED') {
        const at = new Date(scheduledAt || '');
        if (Number.isNaN(at.getTime()) || at.getTime() <= this.now()) throw new ValidationError('Укажите дату публикации в будущем');
        assertPublishable(model, data, s.defaultLocale);
        nextScheduled = at.toISOString();
      } else nextScheduled = null;
      if (status !== 'PUBLISHED') nextStatus = status;
    }

    const patch = {
      data,
      status: nextStatus,
      scheduledAt: nextScheduled,
      changed: cur.published ? !equal(data, cur.published) : false,
      updatedAt: this.nowIso(),
      updatedBy: user.id,
      version: cur.version + 1,
      ...this.derived(model, data, codes),
    };
    const saved = await this.repo.updateEntry(id, patch, cur.version);
    if (!saved) throw this.conflict(await this.getEntry(id));
    await this.repo.insertVersion({ entryId: id, version: saved.version, data, status: saved.status, by: user.id, at: saved.updatedAt, note: noteFor(cur, saved) });
    this.dispatch('entry.update', saved, model);
    if (status === 'PUBLISHED') return this.publishEntry(user, id);
    return saved;
  }

  conflict(current) {
    return new ConflictError(`Запись уже изменили (версия ${current.version}) — обновите страницу, чтобы не потерять чужие правки`);
  }

  async publishEntry(user, id) {
    this.requireUser(user);
    const cur = await this.getEntry(id);
    const model = await this.getModel(cur.model);
    const s = await this.settings();
    assertPublishable(model, cur.data, s.defaultLocale);
    await this.assertUnique(model, cur.data, s.locales.map((l) => l.code), id);
    const now = this.nowIso();
    const saved = await this.repo.updateEntry(
      id,
      {
        published: cur.data,
        status: 'PUBLISHED',
        changed: false,
        scheduledAt: null,
        publishedAt: now,
        firstPublishedAt: cur.firstPublishedAt || now,
        updatedAt: now,
        updatedBy: user.id,
        version: cur.version + 1,
      },
      cur.version,
    );
    if (!saved) throw this.conflict(await this.getEntry(id));
    await this.repo.insertVersion({ entryId: id, version: saved.version, data: saved.data, status: 'PUBLISHED', by: user.id, at: now, note: 'Опубликована' });
    this.dispatch('entry.publish', saved, model);
    return saved;
  }

  async unpublishEntry(user, id) {
    this.requireUser(user);
    const cur = await this.getEntry(id);
    if (!cur.published) return cur;
    const model = await this.getModel(cur.model);
    const now = this.nowIso();
    const saved = await this.repo.updateEntry(id, { published: null, status: 'DRAFT', changed: false, updatedAt: now, updatedBy: user.id, version: cur.version + 1 }, cur.version);
    if (!saved) throw this.conflict(await this.getEntry(id));
    await this.repo.insertVersion({ entryId: id, version: saved.version, data: saved.data, status: 'DRAFT', by: user.id, at: now, note: 'Снята с публикации' });
    this.dispatch('entry.unpublish', saved, model);
    return saved;
  }

  async deleteEntry(user, id) {
    this.requireUser(user);
    const cur = await this.getEntry(id);
    const used = await this.repo.countRefsTo(id);
    if (used) throw new ConflictError(`Запись используется в ${used} ${used === 1 ? 'другой записи' : 'других записях'} — сначала уберите ссылки`);
    const model = await this.repo.getModel(cur.model);
    await this.repo.deleteEntry(id);
    if (model) this.dispatch('entry.delete', cur, model);
    return true;
  }

  async restoreVersion(user, id, version) {
    this.requireUser(user);
    const v = await this.repo.getVersion(id, Number(version));
    if (!v) throw new NotFoundError(`Версия ${version} не найдена`);
    const cur = await this.getEntry(id);
    const model = await this.getModel(cur.model);
    const codes = await this.localeCodes();
    const now = this.nowIso();
    const saved = await this.repo.updateEntry(
      id,
      { data: v.data, changed: cur.published ? !equal(v.data, cur.published) : false, updatedAt: now, updatedBy: user.id, version: cur.version + 1, ...this.derived(model, v.data, codes) },
      cur.version,
    );
    if (!saved) throw this.conflict(await this.getEntry(id));
    await this.repo.insertVersion({ entryId: id, version: saved.version, data: v.data, status: saved.status, by: user.id, at: now, note: `Восстановлена v${v.version}` });
    return saved;
  }

  versions(id, limit = 20) {
    return this.repo.listVersions(id, limit);
  }

  /** Publishes scheduled entries whose time has come. Called lazily on requests and by a timer. */
  async runScheduled() {
    const due = await this.repo.dueScheduled(this.nowIso());
    const system = { id: 'system', name: 'Планировщик', role: 'admin' };
    const done = [];
    for (const e of due) {
      try {
        done.push(await this.publishEntry(system, e.id));
      } catch (err) {
        console.error(`[contentry] scheduled publish of ${e.id} failed: ${err.message}`);
      }
    }
    return done;
  }

  // ── Content delivery (generated GraphQL API) ───────────────────────────

  /**
   * Builds the repository query for a content API call.
   * Published content reads the `published` snapshot; preview reads the working copy.
   */
  contentQuery(model, { locale, where = {}, orderBy, preview, first = 20, skip = 0 }) {
    const root = preview ? 'data' : 'published';
    const fields = new Map(model.fields.map((f) => [f.apiId, f]));
    const conds = [];
    let search;
    let status;
    for (const [key, value] of Object.entries(where || {})) {
      if (value === undefined || value === null) continue;
      if (key === 'id_in') conds.push({ path: 'id', op: 'in', value });
      else if (key === 'search') search = String(value);
      else if (key === 'status') status = value;
      else {
        const f = fields.get(key);
        if (!f) continue;
        const path = `${root}.${f.apiId}${f.localized ? `.${locale}` : ''}`;
        conds.push({ path, op: Array.isArray(value) ? 'in' : 'eq', value });
      }
    }
    let sort = { path: 'publishedAt', dir: -1 };
    if (orderBy) {
      const m = /^(.+)_(ASC|DESC)$/.exec(orderBy);
      if (m) {
        const [, key, dir] = m;
        const f = fields.get(key);
        const path = ['publishedAt', 'updatedAt', 'createdAt'].includes(key) ? key : f ? `${root}.${f.apiId}${f.localized ? `.${locale}` : ''}` : 'publishedAt';
        sort = { path, dir: dir === 'ASC' ? 1 : -1 };
      }
    }
    return {
      model: model.apiId,
      published: !preview,
      status: preview && status ? status : undefined,
      search,
      where: conds,
      sort,
      skip: Math.max(0, skip | 0),
      limit: Math.min(Math.max(0, first | 0), 100),
    };
  }

  async queryContent(model, args) {
    return this.repo.queryEntries(this.contentQuery(model, args));
  }

  // ── Media ──────────────────────────────────────────────────────────────

  mediaUrl(m) {
    return this.mediaUrlFn(m);
  }

  /**
   * @param {{ name: string, mime: string, data: string, width?: number, height?: number, alt?: string }} input
   *   data is base64 or a data: URL
   */
  async uploadMedia(user, input) {
    this.requireUser(user);
    const mime = String(input.mime || '').toLowerCase();
    if (!MEDIA_MIME.test(mime)) throw new ValidationError('Поддерживаются PNG, JPEG, WebP, GIF, SVG, AVIF, PDF и MP4');
    const raw = String(input.data || '');
    const base64 = raw.startsWith('data:') ? raw.slice(raw.indexOf(',') + 1) : raw;
    if (!/^[A-Za-z0-9+/=\s]+$/.test(base64)) throw new ValidationError('Файл повреждён');
    const clean = base64.replace(/\s/g, '');
    const size = Math.floor((clean.length * 3) / 4) - (clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0);
    if (size <= 0) throw new ValidationError('Пустой файл');
    if (size > MEDIA_MAX_BYTES) throw new ValidationError('Файл больше 5 МБ');
    const name = String(input.name || 'file').split(/[\\/]/).pop().replace(/[\u0000-\u001f]/g, '').slice(0, 120) || 'file';
    const m = {
      id: newId('md_'),
      name,
      mime,
      size,
      width: Number.isFinite(Number(input.width)) ? Math.round(Number(input.width)) : null,
      height: Number.isFinite(Number(input.height)) ? Math.round(Number(input.height)) : null,
      alt: String(input.alt || '').trim().slice(0, 200),
      createdAt: this.nowIso(),
      createdBy: user.id,
    };
    if (this.inlineMedia) m.url = `data:${mime};base64,${clean}`; // static demo: no file server
    await this.repo.insertMedia(m, this.inlineMedia ? null : clean);
    this.dispatchMedia(m);
    return m;
  }

  async updateMedia(user, id, { alt }) {
    this.requireUser(user);
    const m = await this.repo.updateMedia(id, { alt: String(alt || '').trim().slice(0, 200) });
    if (!m) throw new NotFoundError('Файл не найден');
    return m;
  }

  async deleteMedia(user, id) {
    this.requireUser(user);
    const used = await this.repo.countMediaRefs(id);
    if (used) throw new ConflictError(`Файл используется в ${used} ${used === 1 ? 'записи' : 'записях'}`);
    if (!(await this.repo.deleteMedia(id))) throw new NotFoundError('Файл не найден');
    return true;
  }

  // ── Webhooks ───────────────────────────────────────────────────────────

  async listWebhooks(user) {
    this.requireRole(user, 'admin');
    return this.repo.listWebhooks();
  }

  async saveWebhook(user, input) {
    this.requireRole(user, 'admin');
    const name = String(input.name || '').trim().slice(0, 60);
    if (!name) throw new ValidationError('Укажите название вебхука');
    const url = String(input.url || '').trim();
    const urlError = checkWebhookUrl(url, { allowPrivate: this.webhookOpts.allowPrivate });
    if (urlError) throw new ValidationError(urlError, { url: urlError });
    const events = [...new Set(input.events || [])].filter((e) => e in WEBHOOK_EVENTS);
    if (!events.length) throw new ValidationError('Выберите хотя бы одно событие');
    const models = Array.isArray(input.models) ? input.models.filter((m) => typeof m === 'string') : [];
    if (input.id) {
      const w = await this.repo.updateWebhook(input.id, { name, url, events, models, enabled: input.enabled !== false, updatedAt: this.nowIso() });
      if (!w) throw new NotFoundError('Вебхук не найден');
      return w;
    }
    return this.repo.insertWebhook({ id: newId('wh_'), name, url, events, models, enabled: input.enabled !== false, secret: `whsec_${randomHex(16)}`, createdAt: this.nowIso() });
  }

  async deleteWebhook(user, id) {
    this.requireRole(user, 'admin');
    if (!(await this.repo.deleteWebhook(id))) throw new NotFoundError('Вебхук не найден');
    return true;
  }

  async testWebhook(user, id) {
    this.requireRole(user, 'admin');
    const hook = await this.repo.getWebhook(id);
    if (!hook) throw new NotFoundError('Вебхук не найден');
    const d = await deliver(hook, 'entry.update', { test: true, entry: { id: 'test', model: 'article', title: 'Тестовое событие', status: 'DRAFT', locales: [] } }, { ...this.webhookOpts, now: this.now });
    await this.repo.insertDelivery(d);
    return d;
  }

  deliveries(user, limit = 30) {
    this.requireRole(user, 'admin');
    return this.repo.listDeliveries(limit);
  }

  /** Fires matching webhooks in the background; the content operation never waits for them. */
  dispatch(event, entry, model) {
    this.background(
      (async () => {
        const hooks = (await this.repo.listWebhooks()).filter((h) => h.enabled && h.events.includes(event) && (!h.models?.length || h.models.includes(model.apiId)));
        if (!hooks.length) return;
        const s = await this.settings();
        const payload = {
          entry: { id: entry.id, model: model.apiId, title: entryTitle(model, entry.data, s.defaultLocale, s.defaultLocale), status: entry.status, locales: entry.locales || [], version: entry.version },
        };
        for (const hook of hooks) await this.repo.insertDelivery(await deliver(hook, event, payload, { ...this.webhookOpts, now: this.now }));
      })(),
    );
  }

  dispatchMedia(media) {
    this.background(
      (async () => {
        const hooks = (await this.repo.listWebhooks()).filter((h) => h.enabled && h.events.includes('media.upload'));
        for (const hook of hooks) {
          await this.repo.insertDelivery(await deliver(hook, 'media.upload', { media: { id: media.id, name: media.name, mime: media.mime, size: media.size } }, { ...this.webhookOpts, now: this.now }));
        }
      })(),
    );
  }

  // ── Overview ───────────────────────────────────────────────────────────

  async stats(user) {
    this.requireUser(user);
    const [byModel, byStatus, models, media, s] = await Promise.all([this.repo.countByModel(), this.repo.countByStatus(), this.repo.listModels(), this.repo.listMedia({ limit: 0 }), this.settings()]);
    return {
      entries: Object.values(byModel).reduce((a, b) => a + b, 0),
      models: models.length,
      locales: s.locales.length,
      media: media.total,
      byModel,
      byStatus,
    };
  }

  listUsers(user) {
    this.requireUser(user);
    return this.repo.listUsers().then((list) => list.map(CmsService.publicUser));
  }
}

function noteFor(before, after) {
  if (before.status !== after.status) return `Статус: ${after.status}`;
  return 'Сохранена';
}
