/**
 * In-memory repository. Used by the in-browser demo (persisted to localStorage through
 * the `persist` callback) and by unit tests. Implements exactly the same contract as
 * MongoRepo — both are checked by test/repo-contract.js.
 *
 * Query descriptor accepted by queryEntries():
 *   { model, status, search, ids, published, where: [{ path, op: 'eq'|'in', value }],
 *     sort: { path, dir: 1|-1 }, skip, limit }
 * `path` is a dotted path inside the stored entry, e.g. "published.slug" or "data.title.ru".
 */

const clone = (v) => (v === undefined ? undefined : structuredClone(v));

export function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

function compare(a, b) {
  if (a == null && b == null) return 0;
  if (a == null) return 1; // nulls last
  if (b == null) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), 'ru');
}

/** Same matching rules MongoRepo builds into a Mongo filter. */
export function matchEntry(e, q) {
  if (q.model && e.model !== q.model) return false;
  if (q.status && e.status !== q.status) return false;
  if (q.published && !e.published) return false;
  if (q.ids && !q.ids.includes(e.id)) return false;
  if (q.search && !(e.search || '').includes(q.search.toLowerCase())) return false;
  for (const w of q.where || []) {
    const v = getPath(e, w.path);
    const values = Array.isArray(v) ? v : [v];
    if (w.op === 'in' && !values.some((x) => w.value.includes(x))) return false;
    if (w.op !== 'in' && !values.includes(w.value)) return false;
  }
  return true;
}

export class MemoryRepo {
  /**
   * @param {{ state?: object, persist?: (state: object) => void }} [opts]
   */
  constructor({ state, persist } = {}) {
    this.s = state || MemoryRepo.emptyState();
    this.persist = persist || null;
  }

  static emptyState() {
    return { settings: null, revision: 1, users: {}, models: {}, entries: {}, versions: [], media: {}, mediaData: {}, webhooks: {}, deliveries: [] };
  }

  /** Raw state (for persistence / export). */
  snapshot() {
    return this.s;
  }

  save() {
    this.persist?.(this.s);
  }

  // ── Settings & schema revision ──────────────────────────────────────────
  async getSettings() {
    return clone(this.s.settings);
  }
  async saveSettings(settings) {
    this.s.settings = clone(settings);
    this.save();
  }
  async getRevision() {
    return this.s.revision;
  }
  async bumpRevision() {
    this.s.revision += 1;
    this.save();
    return this.s.revision;
  }

  // ── Users ───────────────────────────────────────────────────────────────
  async insertUser(u) {
    this.s.users[u.id] = clone(u);
    this.save();
  }
  async getUser(id) {
    return clone(this.s.users[id]) || null;
  }
  async getUserByEmail(email) {
    return clone(Object.values(this.s.users).find((u) => u.email === email)) || null;
  }
  async listUsers() {
    return clone(Object.values(this.s.users));
  }

  // ── Models ──────────────────────────────────────────────────────────────
  async listModels() {
    return clone(Object.values(this.s.models).sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || a.name.localeCompare(b.name, 'ru')));
  }
  async getModel(apiId) {
    return clone(this.s.models[apiId]) || null;
  }
  async insertModel(m) {
    if (this.s.models[m.apiId]) throw new Error(`duplicate model ${m.apiId}`);
    this.s.models[m.apiId] = clone(m);
    this.save();
  }
  async updateModel(apiId, m) {
    if (!this.s.models[apiId]) return null;
    this.s.models[apiId] = clone(m);
    this.save();
    return clone(m);
  }
  async deleteModel(apiId) {
    const had = Boolean(this.s.models[apiId]);
    delete this.s.models[apiId];
    this.save();
    return had;
  }

  // ── Entries ─────────────────────────────────────────────────────────────
  async insertEntry(e) {
    if (this.s.entries[e.id]) throw new Error(`duplicate entry ${e.id}`);
    this.s.entries[e.id] = clone(e);
    this.save();
    return clone(e);
  }
  async getEntry(id) {
    return clone(this.s.entries[id]) || null;
  }
  async getEntries(ids) {
    return ids.map((id) => this.s.entries[id]).filter(Boolean).map(clone);
  }
  /** Optimistic update: applies `patch` only if the stored version equals `expectedVersion`. */
  async updateEntry(id, patch, expectedVersion) {
    const cur = this.s.entries[id];
    if (!cur || (expectedVersion != null && cur.version !== expectedVersion)) return null;
    this.s.entries[id] = { ...cur, ...clone(patch) };
    this.save();
    return clone(this.s.entries[id]);
  }
  async deleteEntry(id) {
    const had = Boolean(this.s.entries[id]);
    delete this.s.entries[id];
    this.s.versions = this.s.versions.filter((v) => v.entryId !== id);
    this.save();
    return had;
  }
  async queryEntries(q) {
    let list = Object.values(this.s.entries).filter((e) => matchEntry(e, q));
    const sort = q.sort || { path: 'updatedAt', dir: -1 };
    list.sort((a, b) => compare(getPath(a, sort.path), getPath(b, sort.path)) * (sort.dir || 1) || compare(a.id, b.id));
    const total = list.length;
    list = list.slice(q.skip || 0, (q.skip || 0) + (q.limit ?? 50));
    return { items: list.map(clone), total };
  }
  async countByModel() {
    const out = {};
    for (const e of Object.values(this.s.entries)) out[e.model] = (out[e.model] || 0) + 1;
    return out;
  }
  async countByStatus() {
    const out = {};
    for (const e of Object.values(this.s.entries)) out[e.status] = (out[e.status] || 0) + 1;
    return out;
  }
  /** Id of another entry of `model` whose `path` equals `value`, or null. */
  async findDuplicate(model, path, value, excludeId) {
    const hit = Object.values(this.s.entries).find((e) => e.model === model && e.id !== excludeId && getPath(e, path) === value);
    return hit ? hit.id : null;
  }
  async countRefsTo(entryId) {
    return Object.values(this.s.entries).filter((e) => (e.refs || []).includes(entryId)).length;
  }
  async countMediaRefs(mediaId) {
    return Object.values(this.s.entries).filter((e) => (e.mediaRefs || []).includes(mediaId)).length;
  }
  async dueScheduled(nowIso) {
    return Object.values(this.s.entries)
      .filter((e) => e.status === 'SCHEDULED' && e.scheduledAt && e.scheduledAt <= nowIso)
      .map(clone);
  }

  // ── Versions ────────────────────────────────────────────────────────────
  async insertVersion(v, keep = 50) {
    this.s.versions.push(clone(v));
    const mine = this.s.versions.filter((x) => x.entryId === v.entryId).sort((a, b) => b.version - a.version);
    if (mine.length > keep) {
      const drop = new Set(mine.slice(keep).map((x) => x.version));
      this.s.versions = this.s.versions.filter((x) => x.entryId !== v.entryId || !drop.has(x.version));
    }
    this.save();
  }
  async listVersions(entryId, limit = 20) {
    return clone(this.s.versions.filter((v) => v.entryId === entryId).sort((a, b) => b.version - a.version).slice(0, limit));
  }
  async getVersion(entryId, version) {
    return clone(this.s.versions.find((v) => v.entryId === entryId && v.version === version)) || null;
  }

  // ── Media ───────────────────────────────────────────────────────────────
  /** `data` is base64 (or a data: URL in the browser demo). */
  async insertMedia(m, data) {
    this.s.media[m.id] = clone(m);
    if (data != null) this.s.mediaData[m.id] = data;
    this.save();
    return clone(m);
  }
  async getMedia(id) {
    return clone(this.s.media[id]) || null;
  }
  /** Synchronous lookup (used to resolve media: links inside Markdown). */
  peekMedia(id) {
    return this.s.media[id] || null;
  }
  async getMediaMany(ids) {
    return ids.map((id) => this.s.media[id]).filter(Boolean).map(clone);
  }
  async listMedia({ search, skip = 0, limit = 60 } = {}) {
    const q = (search || '').toLowerCase();
    const list = Object.values(this.s.media)
      .filter((m) => !q || m.name.toLowerCase().includes(q) || (m.alt || '').toLowerCase().includes(q))
      .sort((a, b) => compare(b.createdAt, a.createdAt));
    return { items: clone(list.slice(skip, skip + limit)), total: list.length };
  }
  async updateMedia(id, patch) {
    if (!this.s.media[id]) return null;
    this.s.media[id] = { ...this.s.media[id], ...clone(patch) };
    this.save();
    return clone(this.s.media[id]);
  }
  async deleteMedia(id) {
    const had = Boolean(this.s.media[id]);
    delete this.s.media[id];
    delete this.s.mediaData[id];
    this.save();
    return had;
  }
  async getMediaData(id) {
    const m = this.s.media[id];
    const data = this.s.mediaData[id];
    return m && data != null ? { mime: m.mime, data } : null;
  }

  // ── Webhooks ────────────────────────────────────────────────────────────
  async listWebhooks() {
    return clone(Object.values(this.s.webhooks).sort((a, b) => compare(a.createdAt, b.createdAt)));
  }
  async getWebhook(id) {
    return clone(this.s.webhooks[id]) || null;
  }
  async insertWebhook(w) {
    this.s.webhooks[w.id] = clone(w);
    this.save();
    return clone(w);
  }
  async updateWebhook(id, patch) {
    if (!this.s.webhooks[id]) return null;
    this.s.webhooks[id] = { ...this.s.webhooks[id], ...clone(patch) };
    this.save();
    return clone(this.s.webhooks[id]);
  }
  async deleteWebhook(id) {
    const had = Boolean(this.s.webhooks[id]);
    delete this.s.webhooks[id];
    this.save();
    return had;
  }
  async insertDelivery(d, keep = 100) {
    this.s.deliveries.unshift(clone(d));
    this.s.deliveries.length = Math.min(this.s.deliveries.length, keep);
    this.save();
  }
  async listDeliveries(limit = 30) {
    return clone(this.s.deliveries.slice(0, limit));
  }
}
