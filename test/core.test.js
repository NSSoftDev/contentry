import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coerceValue, slugify, ValidationError } from '../src/core/fields.js';
import { validateModel, modelJsonSchema, modelRelations } from '../src/core/models.js';
import { applyChanges, assertPublishable, filledLocales, readValue, collectRefs, wordCount } from '../src/core/entries.js';
import { renderMarkdown, excerpt } from '../src/core/markdown.js';
import { checkWebhookUrl, deliver, signPayload } from '../src/core/webhooks.js';
import { hmacHex } from '../src/core/util.js';

test('slugify transliterates Cyrillic and Uzbek letters', () => {
  assert.equal(slugify('Как мы ускорили API в 4 раза'), 'kak-my-uskorili-api-v-4-raza');
  assert.equal(slugify('  Ўзбек тили — қисқа  '), 'ozbek-tili-qisqa');
  assert.equal(slugify('/blog/Hello World/'), 'blog/hello-world');
});

test('coerceValue validates every field type', () => {
  assert.equal(coerceValue({ type: 'text' }, '  a   b '), 'a b');
  assert.throws(() => coerceValue({ type: 'text' }, 'x'.repeat(501)), /500/);
  assert.equal(coerceValue({ type: 'number' }, '3,5'), 3.5);
  assert.throws(() => coerceValue({ type: 'number', min: 0 }, -1), /не меньше 0/);
  assert.equal(coerceValue({ type: 'boolean' }, 'false'), false);
  assert.equal(coerceValue({ type: 'date' }, '2026-11-14T10:00:00Z'), '2026-11-14T10:00:00.000Z');
  assert.throws(() => coerceValue({ type: 'enum', options: ['A'] }, 'B'), /одно из/);
  assert.deepEqual(coerceValue({ type: 'reference', many: true }, ['a', 'a', 'b']), ['a', 'b']);
  assert.throws(() => coerceValue({ type: 'reference' }, ['a', 'b']), /одну запись/);
  assert.deepEqual(coerceValue({ type: 'json' }, '{"x":[1]}'), { x: [1] });
  assert.deepEqual(coerceValue({ type: 'geo' }, { lat: '41.3', lng: 69.2 }), { lat: 41.3, lng: 69.2 });
  assert.throws(() => coerceValue({ type: 'geo' }, { lat: 91, lng: 0 }), /широта/);
  const comp = { type: 'component', fields: [{ apiId: 'metaTitle', name: 'Title', type: 'text' }, { apiId: 'n', name: 'N', type: 'number' }] };
  assert.deepEqual(coerceValue(comp, { metaTitle: ' SEO ', junk: 1 }), { metaTitle: 'SEO' });
  assert.throws(() => coerceValue(comp, { n: 'x' }), /N: должно быть числом/);
  assert.equal(coerceValue({ type: 'text' }, ''), null);
});

test('validateModel normalises and rejects bad definitions', () => {
  const m = validateModel({ apiId: 'article', name: 'Статья', fields: [{ apiId: 'title', name: 'Заголовок', type: 'text', localized: true }, { apiId: 'slug', type: 'uid', localized: true }, { apiId: 'n', type: 'number', unique: true }] });
  assert.equal(m.pluralId, 'articles');
  assert.equal(m.titleField, 'title');
  assert.equal(m.fields[1].localized, false, 'uid cannot be localized');
  assert.equal(m.fields[1].unique, true);
  assert.throws(() => validateModel({ apiId: 'Bad', name: 'x', fields: [{ apiId: 'title', type: 'text' }] }), ValidationError);
  assert.throws(() => validateModel({ apiId: 'post', name: 'x', fields: [{ apiId: 'id', type: 'text' }] }), /зарезервировано/);
  assert.throws(() => validateModel({ apiId: 'post', name: 'x', fields: [{ apiId: 'a', type: 'text' }, { apiId: 'a', type: 'text' }] }), /повторяется/);
  assert.throws(() => validateModel({ apiId: 'post', name: 'x', fields: [{ apiId: 'a', type: 'text' }, { apiId: 'r', type: 'reference', target: 'ghost' }] }), /не найдена/);
  assert.throws(() => validateModel({ apiId: 'entries', name: 'x', fields: [{ apiId: 'a', type: 'text' }] }), /зарезервировано/);
  assert.throws(() => validateModel({ apiId: 'post', name: 'x', fields: [{ apiId: 'a', type: 'text' }] }, [{ apiId: 'page', pluralId: 'posts' }]), /списка уже есть/);
  assert.throws(() => validateModel({ apiId: 'post', name: 'x', fields: [{ apiId: 'a', type: 'text' }, { apiId: 'c', type: 'component', fields: [{ apiId: 'r', type: 'reference', target: 'post' }] }] }), /нельзя использовать в компоненте/);
});

test('JSON Schema export and relations', () => {
  const m = validateModel({ apiId: 'post', name: 'Пост', fields: [{ apiId: 'title', name: 'T', type: 'text', required: true, localized: true }, { apiId: 'author', type: 'reference', target: 'post' }, { apiId: 'cover', type: 'media' }] });
  const s = modelJsonSchema(m, [{ code: 'ru' }, { code: 'en' }]);
  assert.deepEqual(Object.keys(s.properties.title.properties), ['ru', 'en']);
  assert.deepEqual(s.required, ['title']);
  assert.deepEqual(modelRelations(m).map((r) => r.kind), ['reference', 'media']);
});

test('applyChanges writes localized values per locale; required checks on publish', () => {
  const m = validateModel({ apiId: 'post', name: 'Пост', fields: [{ apiId: 'title', name: 'Заголовок', type: 'text', required: true, localized: true }, { apiId: 'views', type: 'number' }, { apiId: 'tags', type: 'reference', target: 'post', many: true }] });
  let d = applyChanges(m, {}, { title: 'Привет', views: 3 }, 'ru');
  d = applyChanges(m, d, { title: 'Hello' }, 'en');
  assert.deepEqual(d, { title: { ru: 'Привет', en: 'Hello' }, views: 3 });
  d = applyChanges(m, d, { title: '' }, 'en');
  assert.deepEqual(d.title, { ru: 'Привет' });
  assert.throws(() => applyChanges(m, d, { nope: 1 }, 'ru'), /нет такого поля/);
  assert.throws(() => applyChanges(m, d, { views: 'abc' }, 'ru'), ValidationError);
  assert.throws(() => assertPublishable(m, { title: { en: 'Only EN' } }, 'ru'), /обязательно \(RU\)/);
  assert.deepEqual(filledLocales(m, { title: { ru: 'a', de: 'b' } }, ['ru', 'en', 'de']), ['ru', 'de']);
  assert.equal(readValue(m.fields[0], { title: { ru: 'Привет' } }, 'en', 'ru'), 'Привет');
  assert.equal(readValue(m.fields[0], { title: { ru: 'Привет' } }, 'en', null), null);
  assert.deepEqual(collectRefs(m, { tags: ['a', 'b'] }).entries, ['a', 'b']);
  assert.equal(wordCount('## Заголовок\n\nДва слова'), 3);
});

test('markdown renderer escapes HTML and blocks dangerous links', () => {
  const html = renderMarkdown('# Hi <b>\n\nText **bold** *it* __u__ `x<y`\n\n> quote\n\n- a\n- b\n\n1. one\n\n[ok](https://x.io) [bad](javascript:alert(1)) ![i](media:md_1)\n\n```js\nif (a < b) {}\n```');
  assert.match(html, /<h1>Hi &lt;b&gt;<\/h1>/);
  assert.match(html, /<strong>bold<\/strong> <em>it<\/em> <u>u<\/u> <code>x&lt;y<\/code>/);
  assert.match(html, /<blockquote>quote<\/blockquote>/);
  assert.match(html, /<ul><li>a<\/li><li>b<\/li><\/ul>/);
  assert.match(html, /<ol><li>one<\/li><\/ol>/);
  assert.match(html, /<a href="https:\/\/x.io" target="_blank" rel="noopener noreferrer">ok<\/a> bad/);
  assert.doesNotMatch(html, /javascript:/);
  assert.match(html, /<pre><code class="language-js">if \(a &lt; b\) \{\}<\/code><\/pre>/);
  const withMedia = renderMarkdown('![c](media:md_1)', { resolveMedia: (id) => `/media/${id}` });
  assert.match(withMedia, /<img src="\/media\/md_1" alt="c"/);
  assert.equal(excerpt('## Title\n\nSome **text** here', 12), 'Title Some…');
});

test('webhooks: URL guard and HMAC signature the receiver can verify', async () => {
  assert.equal(checkWebhookUrl('https://hooks.example.com/x'), null);
  assert.match(checkWebhookUrl('http://example.com'), /https/);
  assert.match(checkWebhookUrl('https://127.0.0.1/x'), /Внутренние/);
  assert.match(checkWebhookUrl('https://192.168.1.5/x'), /Внутренние/);
  assert.equal(checkWebhookUrl('http://localhost:3000/hook', { allowPrivate: true }), null);

  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, init });
    return { status: 204, ok: true };
  };
  const d = await deliver({ id: 'w1', name: 'Site', url: 'https://x.io/h', secret: 'whsec_test' }, 'entry.publish', { entry: { id: 'e1', title: 'T' } }, { fetch: fakeFetch });
  assert.equal(d.ok, true);
  assert.equal(d.status, 204);
  const { init } = calls[0];
  assert.equal(init.headers['X-Contentry-Event'], 'entry.publish');
  assert.equal(init.headers['X-Contentry-Signature'], `sha256=${await hmacHex('whsec_test', init.body)}`);
  assert.equal(init.headers['X-Contentry-Signature'], await signPayload('whsec_test', init.body));

  const failing = await deliver({ id: 'w1', name: 'S', url: 'https://x.io', secret: 's' }, 'entry.publish', {}, { fetch: async () => { throw new Error('ECONNREFUSED'); } });
  assert.equal(failing.ok, false);
  assert.equal(failing.status, 0);
  assert.match(failing.error, /ECONNREFUSED/);
});
