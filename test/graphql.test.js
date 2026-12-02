import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { getIntrospectionQuery } from 'graphql';
import { executeGraphQL } from '../src/core/execute.js';
import { seeded } from './helpers.js';
import { DEMO_EMAIL, DEMO_PASSWORD } from '../src/core/seed.js';

let service;
let userToken;
let deliveryToken;
const gql = (query, variables, token = deliveryToken) => executeGraphQL(service, { query, variables, token });

before(async () => {
  service = await seeded();
  const res = await executeGraphQL(service, { query: 'mutation($e:String!,$p:String!){ login(email:$e,password:$p){ token user { name role } } }', variables: { e: DEMO_EMAIL, p: DEMO_PASSWORD } });
  userToken = res.data.login.token;
  deliveryToken = (await service.settings()).deliveryToken;
});

test('seed creates the demo project', async () => {
  const { data } = await gql('{ stats { entries models locales media byModel } project { name locales { code enumValue isDefault } } }', null, userToken);
  assert.equal(data.stats.models, 7);
  assert.equal(data.stats.locales, 4);
  assert.equal(data.stats.byModel.article, 12);
  assert.ok(data.stats.entries >= 50);
  assert.equal(data.project.name, 'Корпоративный сайт');
  assert.deepEqual(data.project.locales.map((l) => l.enumValue), ['RU', 'EN', 'UZ', 'DE']);
});

test('content API needs a token; drafts need a user token', async () => {
  const anon = await gql('{ articles { title } }', null, null);
  assert.equal(anon.errors[0].extensions.code, 'UNAUTHENTICATED');
  const preview = await gql('{ articles(preview: true) { title } }');
  assert.match(preview.errors[0].message, /Превью черновиков/);
  const ok = await gql('{ articles(preview: true, where: { status: DRAFT }) { title status } }', null, userToken);
  assert.ok(ok.data.articles.every((a) => a.status === 'DRAFT'));
});

test('generated query: locale, fallback, filters, ordering, nested references', async () => {
  const q = `query($locale: Locale!) {
    articles(locale: $locale, first: 3, orderBy: publishedAt_DESC) {
      title slug locale publishedAt
      author { name role }
      categories { name }
      cover { url width height }
      seo { metaTitle }
    }
    articlesCount
  }`;
  const ru = await gql(q, { locale: 'RU' });
  assert.equal(ru.errors, undefined, JSON.stringify(ru.errors));
  assert.equal(ru.data.articles.length, 3);
  assert.equal(ru.data.articles[0].locale, 'RU');
  assert.ok(ru.data.articles[0].author.name);
  assert.match(ru.data.articles[0].cover.url, /^\/media\/md_/);
  const published = ru.data.articlesCount;
  assert.ok(published >= 8 && published < 12, 'only published articles are counted');
  const dates = ru.data.articles.map((a) => a.publishedAt);
  assert.deepEqual(dates, [...dates].sort().reverse());

  const de = await gql('{ articles(locale: DE, first: 50) { title } }');
  const deNoFallback = await gql('{ articles(locale: DE, first: 50, fallback: false) { title } }');
  assert.ok(de.data.articles.every((a) => a.title), 'falls back to RU when DE is missing');
  assert.ok(deNoFallback.data.articles.some((a) => a.title === null));

  const one = await gql('{ article(slug: "api-4x-faster", preview: true) { title bodyHtml status } }', null, userToken);
  assert.equal(one.data.article.title, 'Как мы ускорили API в 4 раза');
  assert.match(one.data.article.bodyHtml, /<code>DataLoader<\/code>/);
  assert.equal(one.data.article.status, 'DRAFT');
  const hidden = await gql('{ article(slug: "api-4x-faster") { title } }');
  assert.equal(hidden.data.article, null, 'drafts are invisible to the delivery API');

  const featured = await gql('{ products(where: { featured: true }) { name price currency } }');
  assert.deepEqual(featured.data.products.map((p) => p.name), ['Тариф Business']);
  const geo = await gql('{ caseStudies(first: 1) { client industry location { lat lng } } }');
  assert.equal(typeof geo.data.caseStudies[0].location.lat, 'number');
});

test('references are batched with DataLoader (no N+1)', async () => {
  const original = service.repo.getEntries.bind(service.repo);
  let calls = 0;
  service.repo.getEntries = async (ids) => {
    calls++;
    return original(ids);
  };
  try {
    const res = await gql('{ articles(first: 20) { title author { name } categories { name } } }');
    assert.equal(res.errors, undefined);
    assert.ok(res.data.articles.length >= 8);
    assert.ok(calls <= 2, `expected batched lookups, got ${calls} calls`);
  } finally {
    service.repo.getEntries = original;
  }
});

test('typed mutations create, update and publish entries', async () => {
  const created = await gql(
    'mutation($d: ArticleInput!) { createArticle(data: $d) { id title slug status author { name } } }',
    { d: { title: 'Новая статья из API', body: '## Привет', author: (await service.repo.queryEntries({ model: 'author', limit: 1 })).items[0].id } },
    userToken,
  );
  assert.equal(created.errors, undefined, JSON.stringify(created.errors));
  const a = created.data.createArticle;
  assert.equal(a.slug, 'novaya-statya-iz-api');
  assert.equal(a.status, 'DRAFT');
  const en = await gql('mutation($id: ID!) { updateArticle(id: $id, locale: EN, data: { title: "New article" }) { title locale } }', { id: a.id }, userToken);
  assert.deepEqual({ ...en.data.updateArticle }, { title: 'New article', locale: 'EN' });
  const pub = await gql('mutation($id: ID!) { publishArticle(id: $id) { status } }', { id: a.id }, userToken);
  assert.equal(pub.data.publishArticle.status, 'PUBLISHED');
  const viaDelivery = await gql('query($s: String!) { article(slug: $s, locale: EN) { title } }', { s: 'novaya-statya-iz-api' });
  assert.equal(viaDelivery.data.article.title, 'New article');
  const denied = await gql('mutation { createArticle(data: { title: "x" }) { id } }');
  assert.equal(denied.errors[0].extensions.code, 'UNAUTHENTICATED');
});

test('validation errors carry field details', async () => {
  const res = await gql('mutation { createEntry(model: "product", data: { name: "X", price: -5 }) { id } }', null, userToken);
  assert.equal(res.errors[0].extensions.code, 'BAD_USER_INPUT');
  assert.ok(res.errors[0].extensions.fields.price);
});

test('saving a model regenerates the schema', async () => {
  const before = await gql('{ events { title } }', null, userToken);
  assert.match(before.errors[0].message, /Cannot query field "events"/);
  const saved = await gql(
    'mutation($i: JSON!) { saveModel(input: $i) { apiId graphqlType } }',
    { i: { apiId: 'event', pluralId: 'events', name: 'Событие', fields: [{ apiId: 'title', name: 'Название', type: 'text', required: true }, { apiId: 'startsAt', name: 'Начало', type: 'date' }] } },
    userToken,
  );
  assert.deepEqual({ ...saved.data.saveModel }, { apiId: 'event', graphqlType: 'Event' });
  const after = await gql('{ events { title startsAt } eventsCount }', null, userToken);
  assert.equal(after.errors, undefined);
  assert.equal(after.data.eventsCount, 0);
});

test('introspection exposes generated and management types', async () => {
  const { data } = await gql(getIntrospectionQuery(), null, userToken);
  const names = data.__schema.types.map((t) => t.name);
  for (const n of ['Article', 'ArticleWhere', 'ArticleOrderBy', 'ArticleInput', 'ArticleSeo', 'Author', 'Media', 'Locale', 'Status', 'Entry', 'Model', 'ProductCurrency', 'Geo']) {
    assert.ok(names.includes(n), `missing type ${n}`);
  }
});

test('management API: entries listing, versions, conflict detection', async () => {
  const list = await gql('{ entries(model: "article", first: 5) { total items { id title locales status version updatedBy { name } } } }', null, userToken);
  assert.equal(list.data.entries.items.length, 5);
  const e = list.data.entries.items[0];
  const v = await gql('query($id: ID!) { versions(entryId: $id) { version note by { name } } }', { id: e.id }, userToken);
  assert.ok(v.data.versions.length >= 1);
  const stale = await gql('mutation($id: ID!, $v: Int!) { updateEntry(id: $id, data: {}, expectedVersion: $v) { version } }', { id: e.id, v: e.version - 1 }, userToken);
  assert.equal(stale.errors[0].extensions.code, 'CONFLICT');
});
