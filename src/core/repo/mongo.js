/**
 * MongoDB repository (official `mongodb` driver). Same contract as MemoryRepo.
 *
 * Collections:
 *   settings      one document { _id: 'settings', … } + { _id: 'revision', value }
 *   users         { _id = id, … }
 *   models        { _id = apiId, … }
 *   entries       { _id = id, model, data, published, status, refs, mediaRefs, search, … }
 *   versions      { entryId, version, … }            unique (entryId, version)
 *   media         asset metadata
 *   media_files   { _id = media id, data: Binary }    kept apart so listings stay light
 *   webhooks      { _id = id, … }
 *   deliveries    newest first, trimmed to `keep`
 */

const strip = (doc) => {
  if (!doc) return null;
  const { _id, ...rest } = doc;
  return rest;
};

/** Translates the shared query descriptor (see memory.js) into a Mongo filter. */
export function toFilter(q) {
  const f = {};
  if (q.model) f.model = q.model;
  if (q.status) f.status = q.status;
  if (q.published) f.published = { $ne: null };
  if (q.ids) f.id = { $in: q.ids };
  if (q.search) f.search = { $regex: q.search.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') };
  for (const w of q.where || []) {
    if (w.op === 'in') f[w.path] = { $in: w.value };
    else f[w.path] = w.value;
  }
  return f;
}

export class MongoRepo {
  /** @param {import('mongodb').Db} db */
  constructor(db) {
    this.db = db;
    this.c = {
      settings: db.collection('settings'),
      users: db.collection('users'),
      models: db.collection('models'),
      entries: db.collection('entries'),
      versions: db.collection('versions'),
      media: db.collection('media'),
      files: db.collection('media_files'),
      webhooks: db.collection('webhooks'),
      deliveries: db.collection('deliveries'),
    };
  }

  /** Creates indexes; safe to call on every start. */
  async init() {
    await Promise.all([
      this.c.users.createIndex({ email: 1 }, { unique: true }),
      this.c.entries.createIndex({ id: 1 }, { unique: true }),
      this.c.entries.createIndex({ model: 1, updatedAt: -1 }),
      this.c.entries.createIndex({ status: 1, scheduledAt: 1 }),
      this.c.entries.createIndex({ refs: 1 }),
      this.c.entries.createIndex({ mediaRefs: 1 }),
      this.c.versions.createIndex({ entryId: 1, version: -1 }, { unique: true }),
      this.c.media.createIndex({ createdAt: -1 }),
      this.c.deliveries.createIndex({ at: -1 }),
    ]);
    return this;
  }

  /** Drops all data (tests and `npm run seed`). */
  async reset() {
    await Promise.all(Object.values(this.c).map((col) => col.deleteMany({})));
  }

  // ── Settings & schema revision ──────────────────────────────────────────
  async getSettings() {
    return strip(await this.c.settings.findOne({ _id: 'settings' }));
  }
  async saveSettings(settings) {
    await this.c.settings.replaceOne({ _id: 'settings' }, { ...settings }, { upsert: true });
  }
  async getRevision() {
    const doc = await this.c.settings.findOne({ _id: 'revision' });
    return doc?.value ?? 1;
  }
  async bumpRevision() {
    // Pipeline update: a missing document counts as revision 1 (same as getRevision),
    // so the first bump yields 2 — a plain $inc upsert would start from 0 and return 1.
    const doc = await this.c.settings.findOneAndUpdate(
      { _id: 'revision' },
      [{ $set: { value: { $add: [{ $ifNull: ['$value', 1] }, 1] } } }],
      { upsert: true, returnDocument: 'after' },
    );
    return doc?.value ?? 1;
  }

  // ── Users ───────────────────────────────────────────────────────────────
  async insertUser(u) {
    await this.c.users.insertOne({ _id: u.id, ...u });
  }
  async getUser(id) {
    return strip(await this.c.users.findOne({ _id: id }));
  }
  async getUserByEmail(email) {
    return strip(await this.c.users.findOne({ email }));
  }
  async listUsers() {
    return (await this.c.users.find().toArray()).map(strip);
  }

  // ── Models ──────────────────────────────────────────────────────────────
  async listModels() {
    const list = (await this.c.models.find().toArray()).map(strip);
    return list.sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || a.name.localeCompare(b.name, 'ru'));
  }
  async getModel(apiId) {
    return strip(await this.c.models.findOne({ _id: apiId }));
  }
  async insertModel(m) {
    await this.c.models.insertOne({ _id: m.apiId, ...m });
  }
  async updateModel(apiId, m) {
    const res = await this.c.models.replaceOne({ _id: apiId }, { ...m });
    return res.matchedCount ? m : null;
  }
  async deleteModel(apiId) {
    return (await this.c.models.deleteOne({ _id: apiId })).deletedCount === 1;
  }

  // ── Entries ─────────────────────────────────────────────────────────────
  async insertEntry(e) {
    await this.c.entries.insertOne({ _id: e.id, ...e });
    return e;
  }
  async getEntry(id) {
    return strip(await this.c.entries.findOne({ _id: id }));
  }
  async getEntries(ids) {
    if (!ids.length) return [];
    return (await this.c.entries.find({ _id: { $in: ids } }).toArray()).map(strip);
  }
  async updateEntry(id, patch, expectedVersion) {
    const filter = expectedVersion != null ? { _id: id, version: expectedVersion } : { _id: id };
    const doc = await this.c.entries.findOneAndUpdate(filter, { $set: patch }, { returnDocument: 'after' });
    return strip(doc);
  }
  async deleteEntry(id) {
    const res = await this.c.entries.deleteOne({ _id: id });
    await this.c.versions.deleteMany({ entryId: id });
    return res.deletedCount === 1;
  }
  async queryEntries(q) {
    const filter = toFilter(q);
    const sort = q.sort || { path: 'updatedAt', dir: -1 };
    const [items, total] = await Promise.all([
      this.c.entries
        .find(filter)
        .sort({ [sort.path]: sort.dir || 1, id: 1 })
        .skip(q.skip || 0)
        .limit(q.limit ?? 50)
        .toArray(),
      this.c.entries.countDocuments(filter),
    ]);
    return { items: items.map(strip), total };
  }
  async countByModel() {
    const rows = await this.c.entries.aggregate([{ $group: { _id: '$model', n: { $sum: 1 } } }]).toArray();
    return Object.fromEntries(rows.map((r) => [r._id, r.n]));
  }
  async countByStatus() {
    const rows = await this.c.entries.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]).toArray();
    return Object.fromEntries(rows.map((r) => [r._id, r.n]));
  }
  async findDuplicate(model, path, value, excludeId) {
    const doc = await this.c.entries.findOne({ model, [path]: value, _id: { $ne: excludeId ?? null } }, { projection: { _id: 1 } });
    return doc ? doc._id : null;
  }
  async countRefsTo(entryId) {
    return this.c.entries.countDocuments({ refs: entryId });
  }
  async countMediaRefs(mediaId) {
    return this.c.entries.countDocuments({ mediaRefs: mediaId });
  }
  async dueScheduled(nowIso) {
    return (await this.c.entries.find({ status: 'SCHEDULED', scheduledAt: { $lte: nowIso } }).toArray()).map(strip);
  }

  // ── Versions ────────────────────────────────────────────────────────────
  async insertVersion(v, keep = 50) {
    await this.c.versions.insertOne({ ...v });
    const old = await this.c.versions.find({ entryId: v.entryId }).sort({ version: -1 }).skip(keep).project({ _id: 1 }).toArray();
    if (old.length) await this.c.versions.deleteMany({ _id: { $in: old.map((o) => o._id) } });
  }
  async listVersions(entryId, limit = 20) {
    return (await this.c.versions.find({ entryId }).sort({ version: -1 }).limit(limit).toArray()).map(strip);
  }
  async getVersion(entryId, version) {
    return strip(await this.c.versions.findOne({ entryId, version }));
  }

  // ── Media ───────────────────────────────────────────────────────────────
  async insertMedia(m, data) {
    await this.c.media.insertOne({ _id: m.id, ...m });
    if (data != null) await this.c.files.insertOne({ _id: m.id, data: Buffer.from(data, 'base64') });
    return m;
  }
  async getMedia(id) {
    return strip(await this.c.media.findOne({ _id: id }));
  }
  async getMediaMany(ids) {
    if (!ids.length) return [];
    return (await this.c.media.find({ _id: { $in: ids } }).toArray()).map(strip);
  }
  async listMedia({ search, skip = 0, limit = 60 } = {}) {
    const filter = search ? { $or: [{ name: { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } }, { alt: { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } }] } : {};
    const [items, total] = await Promise.all([
      this.c.media.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
      this.c.media.countDocuments(filter),
    ]);
    return { items: items.map(strip), total };
  }
  async updateMedia(id, patch) {
    return strip(await this.c.media.findOneAndUpdate({ _id: id }, { $set: patch }, { returnDocument: 'after' }));
  }
  async deleteMedia(id) {
    const res = await this.c.media.deleteOne({ _id: id });
    await this.c.files.deleteOne({ _id: id });
    return res.deletedCount === 1;
  }
  async getMediaData(id) {
    const [m, f] = await Promise.all([this.c.media.findOne({ _id: id }), this.c.files.findOne({ _id: id })]);
    if (!m || !f) return null;
    const buf = f.data.buffer ? Buffer.from(f.data.buffer) : Buffer.from(f.data);
    return { mime: m.mime, data: buf.toString('base64') };
  }

  // ── Webhooks ────────────────────────────────────────────────────────────
  async listWebhooks() {
    return (await this.c.webhooks.find().sort({ createdAt: 1 }).toArray()).map(strip);
  }
  async getWebhook(id) {
    return strip(await this.c.webhooks.findOne({ _id: id }));
  }
  async insertWebhook(w) {
    await this.c.webhooks.insertOne({ _id: w.id, ...w });
    return w;
  }
  async updateWebhook(id, patch) {
    return strip(await this.c.webhooks.findOneAndUpdate({ _id: id }, { $set: patch }, { returnDocument: 'after' }));
  }
  async deleteWebhook(id) {
    return (await this.c.webhooks.deleteOne({ _id: id })).deletedCount === 1;
  }
  async insertDelivery(d, keep = 100) {
    await this.c.deliveries.insertOne({ ...d });
    const old = await this.c.deliveries.find().sort({ at: -1 }).skip(keep).project({ _id: 1 }).toArray();
    if (old.length) await this.c.deliveries.deleteMany({ _id: { $in: old.map((o) => o._id) } });
  }
  async listDeliveries(limit = 30) {
    return (await this.c.deliveries.find().sort({ at: -1 }).limit(limit).toArray()).map(strip);
  }
}
