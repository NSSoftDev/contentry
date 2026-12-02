import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smallProject, admin, editor } from './helpers.js';

test('create → autofilled unique slug → publish snapshot → edit marks "changed"', async () => {
  const s = await smallProject();
  const a = await s.createEntry(editor, 'post', { title: 'Привет, мир', views: 1 }, { locale: 'ru' });
  assert.equal(a.data.slug, 'privet-mir');
  assert.equal(a.status, 'DRAFT');
  const b = await s.createEntry(editor, 'post', { title: 'Привет мир' });
  assert.equal(b.data.slug, 'privet-mir-2', 'slug made unique');
  await assert.rejects(s.updateEntry(editor, b.id, { slug: 'privet-mir' }), /уже занято/);

  const p = await s.publishEntry(editor, a.id);
  assert.equal(p.status, 'PUBLISHED');
  assert.deepEqual(p.published, p.data);
  const edited = await s.updateEntry(editor, a.id, { title: 'Hello world' }, { locale: 'en' });
  assert.equal(edited.status, 'PUBLISHED');
  assert.equal(edited.changed, true);
  assert.equal(edited.published.title.en, undefined, 'published snapshot untouched until republish');
  assert.deepEqual(edited.locales, ['ru', 'en']);
});

test('required fields are enforced on publish, not on save', async () => {
  const s = await smallProject();
  const e = await s.createEntry(editor, 'post', { title: 'Only EN' }, { locale: 'en' });
  await assert.rejects(s.publishEntry(editor, e.id), /Заголовок» обязательно \(RU\)/);
});

test('optimistic locking prevents silent overwrites', async () => {
  const s = await smallProject();
  const e = await s.createEntry(editor, 'post', { title: 'A' });
  await s.updateEntry(admin, e.id, { views: 2 }, { expectedVersion: 1 });
  await assert.rejects(s.updateEntry(editor, e.id, { views: 3 }, { expectedVersion: 1 }), /уже изменили/);
});

test('versions: every save is recorded and can be restored', async () => {
  const s = await smallProject();
  const e = await s.createEntry(editor, 'post', { title: 'v1' });
  await s.updateEntry(editor, e.id, { title: 'v2' });
  await s.updateEntry(editor, e.id, { title: 'v3' });
  const versions = await s.versions(e.id);
  assert.deepEqual(versions.map((v) => v.version), [3, 2, 1]);
  const restored = await s.restoreVersion(editor, e.id, 1);
  assert.equal(restored.data.title.ru, 'v1');
  assert.equal(restored.version, 4);
  assert.match((await s.versions(e.id))[0].note, /Восстановлена v1/);
});

test('references must exist; referenced entries cannot be deleted', async () => {
  const s = await smallProject();
  const tag = await s.createEntry(editor, 'tag', { name: 'GraphQL' });
  await assert.rejects(s.createEntry(editor, 'post', { title: 'X', tags: ['missing'] }), /не найдена в модели «tag»/);
  const post = await s.createEntry(editor, 'post', { title: 'X', tags: [tag.id] });
  assert.deepEqual(post.refs, [tag.id]);
  await assert.rejects(s.deleteEntry(editor, tag.id), /используется в 1/);
  await s.deleteEntry(editor, post.id);
  assert.equal(await s.deleteEntry(editor, tag.id), true);
});

test('scheduling: future date required, due entries are published by the scheduler', async () => {
  let now = Date.parse('2026-11-01T10:00:00Z');
  const s = await smallProject({ now: () => now });
  const e = await s.createEntry(editor, 'post', { title: 'Анонс' });
  await assert.rejects(s.updateEntry(editor, e.id, {}, { status: 'SCHEDULED', scheduledAt: '2026-10-01T00:00:00Z' }), /в будущем/);
  const sch = await s.updateEntry(editor, e.id, {}, { status: 'SCHEDULED', scheduledAt: '2026-11-02T09:00:00Z' });
  assert.equal(sch.status, 'SCHEDULED');
  assert.equal((await s.runScheduled()).length, 0);
  now = Date.parse('2026-11-02T09:00:01Z');
  const done = await s.runScheduled();
  assert.equal(done.length, 1);
  assert.equal((await s.getEntry(e.id)).status, 'PUBLISHED');
});

test('models: admin only, renaming/type changes blocked while entries exist', async () => {
  const s = await smallProject();
  await assert.rejects(s.saveModel(editor, { apiId: 'x', name: 'X', fields: [{ apiId: 'a', type: 'text' }] }), /только администратору/);
  await s.createEntry(editor, 'post', { title: 'A' });
  const post = await s.getModel('post');
  await assert.rejects(
    s.saveModel(admin, { ...post, originalApiId: 'post', fields: post.fields.map((f) => (f.apiId === 'views' ? { ...f, type: 'text' } : f)) }),
    /нельзя менять тип/,
  );
  await assert.rejects(s.saveModel(admin, { ...post, originalApiId: 'post', apiId: 'article', pluralId: 'articles' }), /Нельзя сменить API ID/);
  const added = await s.saveModel(admin, { ...post, originalApiId: 'post', fields: [...post.fields, { apiId: 'featured', name: 'Хит', type: 'boolean' }] });
  assert.equal(added.fields.length, post.fields.length + 1);
  await assert.rejects(s.deleteModel(admin, 'tag'), /ссылается/);
  const rev = await s.repo.getRevision();
  await s.saveModel(admin, { apiId: 'note', name: 'Заметка', fields: [{ apiId: 'text', type: 'text' }] });
  assert.equal(await s.repo.getRevision(), rev + 1, 'schema revision bumped');
});

test('webhooks fire in the background with the event payload', async () => {
  const calls = [];
  const s = await smallProject({ webhooks: { allowPrivate: true, fetch: async (url, init) => (calls.push(JSON.parse(init.body)), { status: 200, ok: true }) } });
  await s.saveWebhook(admin, { name: 'Site', url: 'https://hooks.test/site', events: ['entry.publish'], models: ['post'] });
  await assert.rejects(s.saveWebhook(admin, { name: 'Bad', url: 'ftp://x', events: ['entry.publish'] }), /http/);
  const e = await s.createEntry(editor, 'post', { title: 'Новость' });
  await s.publishEntry(editor, e.id);
  await s.createEntry(editor, 'tag', { name: 'не для этого вебхука' });
  await s.idle();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].event, 'entry.publish');
  assert.equal(calls[0].entry.title, 'Новость');
  const log = await s.deliveries(admin);
  assert.equal(log[0].ok, true);
});

test('media: type and size checks; used files cannot be deleted', async () => {
  const s = await smallProject();
  await assert.rejects(s.uploadMedia(editor, { name: 'x.exe', mime: 'application/x-msdownload', data: 'AAAA' }), /Поддерживаются/);
  const m = await s.uploadMedia(editor, { name: 'C:\\tmp\\pic.png', mime: 'image/png', data: Buffer.from('png-bytes').toString('base64'), width: 10, height: 5 });
  assert.equal(m.name, 'pic.png');
  assert.equal(m.size, 9);
  await s.saveModel(admin, { apiId: 'gallery', name: 'Галерея', fields: [{ apiId: 'title', type: 'text' }, { apiId: 'pic', type: 'media' }] });
  await s.createEntry(editor, 'gallery', { title: 'G', pic: m.id });
  await assert.rejects(s.deleteMedia(editor, m.id), /используется в 1/);
});

test('login and token access levels', async () => {
  const s = await smallProject();
  await assert.rejects(s.login('a@test.io', 'wrong'), /Неверный email или пароль/);
  const { token, user } = await s.login('A@test.io ', 'secret');
  assert.equal(user.id, 'u_elena');
  assert.deepEqual(await s.authenticate(token), { user: { ...user }, delivery: false });
  assert.deepEqual(await s.authenticate('ctd_test'), { user: null, delivery: true });
  assert.deepEqual(await s.authenticate('garbage'), { user: null, delivery: false });
});
