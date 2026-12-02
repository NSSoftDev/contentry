/**
 * Repository contract: the same behaviour is required from MemoryRepo and MongoRepo.
 * Each test file calls runRepoContract() with a factory that returns a fresh, empty repo.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

const entry = (id, over = {}) => ({
  id, model: 'post', status: 'DRAFT', version: 1, data: { title: { ru: `Пост ${id}` }, slug: id }, published: null,
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: `2026-01-0${over.day || 1}T00:00:00.000Z`, refs: [], mediaRefs: [], search: `пост ${id}`, ...over,
});

export function runRepoContract(name, makeRepo, { after } = {}) {
  test(`${name}: settings and revision`, async () => {
    const repo = await makeRepo();
    assert.equal(await repo.getSettings(), null);
    await repo.saveSettings({ project: { name: 'X' }, locales: [{ code: 'ru' }] });
    assert.equal((await repo.getSettings()).project.name, 'X');
    const r1 = await repo.getRevision();
    const r2 = await repo.bumpRevision();
    assert.equal(r2, r1 + 1);
  });

  test(`${name}: users and models`, async () => {
    const repo = await makeRepo();
    await repo.insertUser({ id: 'u1', email: 'a@b.c', name: 'A', role: 'admin' });
    assert.equal((await repo.getUserByEmail('a@b.c')).id, 'u1');
    assert.equal(await repo.getUser('nope'), null);
    await repo.insertModel({ apiId: 'post', name: 'Пост', position: 1, fields: [] });
    await repo.insertModel({ apiId: 'author', name: 'Автор', position: 0, fields: [] });
    assert.deepEqual((await repo.listModels()).map((m) => m.apiId), ['author', 'post']);
    await repo.updateModel('post', { apiId: 'post', name: 'Публикация', position: 1, fields: [] });
    assert.equal((await repo.getModel('post')).name, 'Публикация');
    assert.equal(await repo.deleteModel('author'), true);
    assert.equal(await repo.getModel('author'), null);
  });

  test(`${name}: entries — query, filters, sort, paging`, async () => {
    const repo = await makeRepo();
    await repo.insertEntry(entry('a', { day: 1, status: 'PUBLISHED', published: { slug: 'a', views: 5 }, refs: ['t1'] }));
    await repo.insertEntry(entry('b', { day: 3, published: null }));
    await repo.insertEntry(entry('c', { day: 2, status: 'PUBLISHED', published: { slug: 'c', views: 1 }, model: 'page' }));
    const all = await repo.queryEntries({});
    assert.deepEqual(all.items.map((e) => e.id), ['b', 'c', 'a']); // updatedAt desc by default
    assert.equal(all.total, 3);
    assert.deepEqual((await repo.queryEntries({ model: 'post' })).items.map((e) => e.id), ['b', 'a']);
    assert.deepEqual((await repo.queryEntries({ published: true, sort: { path: 'published.views', dir: 1 } })).items.map((e) => e.id), ['c', 'a']);
    assert.deepEqual((await repo.queryEntries({ where: [{ path: 'published.slug', op: 'eq', value: 'c' }] })).items.map((e) => e.id), ['c']);
    assert.deepEqual((await repo.queryEntries({ where: [{ path: 'id', op: 'in', value: ['a', 'b'] }], sort: { path: 'id', dir: 1 } })).items.map((e) => e.id), ['a', 'b']);
    assert.deepEqual((await repo.queryEntries({ where: [{ path: 'refs', op: 'eq', value: 't1' }] })).items.map((e) => e.id), ['a']);
    assert.deepEqual((await repo.queryEntries({ search: 'ПОСТ B' })).items.map((e) => e.id), ['b']);
    const page = await repo.queryEntries({ skip: 1, limit: 1 });
    assert.equal(page.items.length, 1);
    assert.equal(page.total, 3);
    assert.deepEqual(await repo.countByModel(), { post: 2, page: 1 });
    assert.equal((await repo.countByStatus()).PUBLISHED, 2);
    assert.equal((await repo.getEntries(['c', 'zzz', 'a'])).length, 2);
    assert.equal(await repo.countRefsTo('t1'), 1);
  });

  test(`${name}: optimistic update and duplicates`, async () => {
    const repo = await makeRepo();
    await repo.insertEntry(entry('a'));
    await repo.insertEntry(entry('b', { data: { slug: 'taken' } }));
    const ok = await repo.updateEntry('a', { status: 'REVIEW', version: 2 }, 1);
    assert.equal(ok.status, 'REVIEW');
    assert.equal(await repo.updateEntry('a', { status: 'DRAFT', version: 3 }, 1), null, 'stale version must be rejected');
    assert.equal(await repo.findDuplicate('post', 'data.slug', 'taken', 'a'), 'b');
    assert.equal(await repo.findDuplicate('post', 'data.slug', 'taken', 'b'), null);
    assert.equal(await repo.deleteEntry('a'), true);
    assert.equal(await repo.getEntry('a'), null);
  });

  test(`${name}: scheduled entries`, async () => {
    const repo = await makeRepo();
    await repo.insertEntry(entry('s1', { status: 'SCHEDULED', scheduledAt: '2026-01-01T10:00:00.000Z' }));
    await repo.insertEntry(entry('s2', { status: 'SCHEDULED', scheduledAt: '2026-06-01T10:00:00.000Z' }));
    assert.deepEqual((await repo.dueScheduled('2026-02-01T00:00:00.000Z')).map((e) => e.id), ['s1']);
  });

  test(`${name}: versions are capped per entry`, async () => {
    const repo = await makeRepo();
    for (let v = 1; v <= 7; v++) await repo.insertVersion({ entryId: 'a', version: v, data: { v }, status: 'DRAFT', at: `2026-01-01T00:00:0${v}.000Z` }, 5);
    await repo.insertVersion({ entryId: 'b', version: 1, data: {}, status: 'DRAFT', at: '2026-01-01T00:00:00.000Z' }, 5);
    const list = await repo.listVersions('a', 20);
    assert.deepEqual(list.map((v) => v.version), [7, 6, 5, 4, 3]);
    assert.equal((await repo.getVersion('a', 6)).data.v, 6);
    assert.equal(await repo.getVersion('a', 1), null);
    assert.equal((await repo.listVersions('b')).length, 1);
  });

  test(`${name}: media metadata and binary data`, async () => {
    const repo = await makeRepo();
    const data = Buffer.from('<svg/>').toString('base64');
    await repo.insertMedia({ id: 'm1', name: 'cover.svg', mime: 'image/svg+xml', size: 6, alt: 'Обложка', createdAt: '2026-01-02T00:00:00.000Z' }, data);
    await repo.insertMedia({ id: 'm2', name: 'logo.png', mime: 'image/png', size: 10, alt: '', createdAt: '2026-01-01T00:00:00.000Z' }, data);
    assert.deepEqual((await repo.listMedia({})).items.map((m) => m.id), ['m1', 'm2']);
    assert.deepEqual((await repo.listMedia({ search: 'обложка' })).items.map((m) => m.id), ['m1']);
    assert.equal((await repo.getMediaData('m1')).data, data);
    assert.equal((await repo.updateMedia('m2', { alt: 'Логотип' })).alt, 'Логотип');
    assert.equal((await repo.getMediaMany(['m2', 'x'])).length, 1);
    await repo.insertEntry(entry('e', { mediaRefs: ['m1'] }));
    assert.equal(await repo.countMediaRefs('m1'), 1);
    assert.equal(await repo.deleteMedia('m2'), true);
    assert.equal(await repo.getMediaData('m2'), null);
  });

  test(`${name}: webhooks and capped delivery log`, async () => {
    const repo = await makeRepo();
    await repo.insertWebhook({ id: 'w1', name: 'Site', url: 'https://x.io', events: ['entry.publish'], enabled: true, secret: 's', createdAt: '2026-01-01T00:00:00.000Z' });
    assert.equal((await repo.updateWebhook('w1', { enabled: false })).enabled, false);
    for (let i = 0; i < 5; i++) await repo.insertDelivery({ id: `d${i}`, webhookId: 'w1', event: 'entry.publish', status: 200, ok: true, at: `2026-01-01T00:00:0${i}.000Z` }, 3);
    assert.deepEqual((await repo.listDeliveries(10)).map((d) => d.id), ['d4', 'd3', 'd2']);
    assert.equal(await repo.deleteWebhook('w1'), true);
    assert.deepEqual(await repo.listWebhooks(), []);
  });

  if (after) test.after(after);
}
