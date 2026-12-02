/**
 * GraphQL schema of a Contentry project.
 *
 * One schema serves two audiences:
 *   • Content API — generated from the content models: for a model "article"
 *     (plural "articles") you get `articles(locale, where, orderBy, first, skip)`,
 *     `article(id | slug)`, `articlesCount`, `createArticle`, `updateArticle`,
 *     `publishArticle`, plus typed objects, inputs, filters and enums.
 *   • Management API — models, entries (all locales, raw JSON), versions, media,
 *     webhooks, locales, users; used by the admin UI itself.
 *
 * The schema is rebuilt whenever models or locales change (see execute.js).
 * References and media are resolved through per-request DataLoaders, so a list of
 * 20 articles with authors costs one batched lookup instead of 20 (no N+1).
 */
import {
  GraphQLSchema,
  GraphQLObjectType,
  GraphQLInputObjectType,
  GraphQLEnumType,
  GraphQLScalarType,
  GraphQLString,
  GraphQLInt,
  GraphQLFloat,
  GraphQLBoolean,
  GraphQLID,
  GraphQLList,
  GraphQLNonNull,
  valueFromASTUntyped,
} from 'graphql';
import { typeName, modelRelations, modelJsonSchema } from './models.js';
import { readValue, entryTitle, STATUSES } from './entries.js';
import { renderMarkdown } from './markdown.js';
import { localeEnum } from './service.js';
import { AuthError } from './util.js';

const NN = (t) => new GraphQLNonNull(t);
const L = (t) => new GraphQLList(NN(t));
const pascal = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export const JSONScalar = new GraphQLScalarType({
  name: 'JSON',
  description: 'Произвольное JSON-значение',
  coerceOutputValue: (v) => v,
  coerceInputValue: (v) => v,
  coerceInputLiteral: (ast) => valueFromASTUntyped(ast),
});

export const DateTimeScalar = new GraphQLScalarType({
  name: 'DateTime',
  description: 'Дата и время в ISO 8601',
  coerceOutputValue: (v) => (v == null ? null : new Date(v).toISOString()),
  coerceInputValue: (v) => {
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) throw new TypeError(`DateTime: некорректное значение ${v}`);
    return d.toISOString();
  },
  coerceInputLiteral: (ast) => {
    const d = new Date(ast.value);
    if (Number.isNaN(d.getTime())) throw new TypeError('DateTime: некорректное значение');
    return d.toISOString();
  },
});

const StatusEnum = new GraphQLEnumType({
  name: 'Status',
  values: Object.fromEntries(STATUSES.map((s) => [s, { value: s }])),
});

const GeoType = new GraphQLObjectType({
  name: 'Geo',
  fields: { lat: { type: NN(GraphQLFloat) }, lng: { type: NN(GraphQLFloat) } },
});
const GeoInput = new GraphQLInputObjectType({
  name: 'GeoInput',
  fields: { lat: { type: NN(GraphQLFloat) }, lng: { type: NN(GraphQLFloat) } },
});

function requireContent(ctx, preview) {
  if (preview && !ctx.user) throw new AuthError('Превью черновиков доступно только с токеном пользователя');
  if (!ctx.user && !ctx.delivery) throw new AuthError('Нужен токен доступа: Authorization: Bearer <delivery token>');
}

/**
 * @param {object[]} models
 * @param {object} settings project settings (locales, defaultLocale, fallback)
 */
export function buildSchema(models, settings) {
  const byId = new Map(models.map((m) => [m.apiId, m]));

  const LocaleEnum = new GraphQLEnumType({
    name: 'Locale',
    description: 'Локали проекта',
    values: Object.fromEntries(settings.locales.map((l) => [localeEnum(l.code), { value: l.code, description: l.name }])),
  });

  const MediaType = new GraphQLObjectType({
    name: 'Media',
    fields: {
      id: { type: NN(GraphQLID) },
      name: { type: NN(GraphQLString) },
      url: { type: NN(GraphQLString), resolve: (m, _a, ctx) => ctx.service.mediaUrl(m) },
      mime: { type: NN(GraphQLString) },
      size: { type: NN(GraphQLInt) },
      width: { type: GraphQLInt },
      height: { type: GraphQLInt },
      alt: { type: GraphQLString },
      createdAt: { type: DateTimeScalar },
    },
  });

  // ── Generated content types ──────────────────────────────────────────────
  const objectTypes = new Map();
  const enumCache = new Map();

  const enumFor = (name, options) => {
    if (!enumCache.has(name)) enumCache.set(name, new GraphQLEnumType({ name, values: Object.fromEntries(options.map((o) => [o, { value: o }])) }));
    return enumCache.get(name);
  };

  /** Wrapper passed between resolvers: the entry plus the requested locale and mode. */
  const wrap = (e, w) => ({ e, loc: w.loc, fb: w.fb, preview: w.preview });
  const src = (w) => (w.preview ? w.e.data : w.e.published) || {};

  function scalarResolve(field) {
    return (w) => readValue(field, src(w), w.loc, w.fb);
  }

  function componentType(model, field) {
    const name = `${typeName(model.apiId)}${pascal(field.apiId)}`;
    const fields = {};
    for (const sub of field.fields || []) {
      const get = (obj) => obj?.[sub.apiId] ?? null;
      switch (sub.type) {
        case 'number':
          fields[sub.apiId] = { type: GraphQLFloat, resolve: get };
          break;
        case 'boolean':
          fields[sub.apiId] = { type: GraphQLBoolean, resolve: get };
          break;
        case 'date':
          fields[sub.apiId] = { type: DateTimeScalar, resolve: get };
          break;
        case 'enum':
          fields[sub.apiId] = { type: enumFor(`${name}${pascal(sub.apiId)}`, sub.options), resolve: get };
          break;
        case 'media':
          fields[sub.apiId] = { type: MediaType, resolve: (obj, _a, ctx) => (obj?.[sub.apiId] ? ctx.loaders.media.load(obj[sub.apiId]) : null) };
          break;
        case 'richText':
          fields[sub.apiId] = { type: GraphQLString, resolve: get };
          fields[`${sub.apiId}Html`] = { type: GraphQLString, resolve: (obj, _a, ctx) => (obj?.[sub.apiId] ? renderMarkdown(obj[sub.apiId], { resolveMedia: ctx.resolveMediaSync }) : null) };
          break;
        default:
          fields[sub.apiId] = { type: GraphQLString, resolve: get };
      }
    }
    return new GraphQLObjectType({ name, fields });
  }

  function contentFields(model) {
    const T = typeName(model.apiId);
    const out = {
      id: { type: NN(GraphQLID), resolve: (w) => w.e.id },
      locale: { type: NN(LocaleEnum), resolve: (w) => w.loc },
      status: { type: NN(StatusEnum), resolve: (w) => (w.preview ? w.e.status : 'PUBLISHED') },
      publishedAt: { type: DateTimeScalar, resolve: (w) => w.e.publishedAt },
      updatedAt: { type: NN(DateTimeScalar), resolve: (w) => w.e.updatedAt },
      createdAt: { type: NN(DateTimeScalar), resolve: (w) => w.e.createdAt },
    };
    for (const f of model.fields) {
      const resolve = scalarResolve(f);
      const description = f.description || f.name;
      switch (f.type) {
        case 'text':
        case 'uid':
          out[f.apiId] = { type: GraphQLString, description, resolve };
          break;
        case 'richText':
          out[f.apiId] = { type: GraphQLString, description: `${description} (Markdown)`, resolve };
          if (!model.fields.some((x) => x.apiId === `${f.apiId}Html`)) {
            out[`${f.apiId}Html`] = {
              type: GraphQLString,
              description: `${description} (HTML)`,
              resolve: (w, _a, ctx) => {
                const md = resolve(w);
                return md ? renderMarkdown(md, { resolveMedia: ctx.resolveMediaSync }) : null;
              },
            };
          }
          break;
        case 'number':
          out[f.apiId] = { type: GraphQLFloat, description, resolve };
          break;
        case 'boolean':
          out[f.apiId] = { type: GraphQLBoolean, description, resolve };
          break;
        case 'date':
          out[f.apiId] = { type: DateTimeScalar, description, resolve };
          break;
        case 'enum':
          out[f.apiId] = { type: enumFor(`${T}${pascal(f.apiId)}`, f.options), description, resolve };
          break;
        case 'json':
          out[f.apiId] = { type: JSONScalar, description, resolve };
          break;
        case 'geo':
          out[f.apiId] = { type: GeoType, description, resolve };
          break;
        case 'media':
          out[f.apiId] = {
            type: MediaType,
            description,
            resolve: (w, _a, ctx) => {
              const id = resolve(w);
              return id ? ctx.loaders.media.load(id) : null;
            },
          };
          break;
        case 'component': {
          const ct = componentType(model, f);
          out[f.apiId] = { type: ct, description, resolve };
          break;
        }
        case 'reference': {
          const target = byId.get(f.target);
          if (!target) break;
          const filterVisible = (e, w) => e && e.model === target.apiId && (w.preview || e.published);
          if (f.many) {
            out[f.apiId] = {
              type: NN(new GraphQLList(NN(objectTypes.get(target.apiId)))),
              description,
              resolve: async (w, _a, ctx) => {
                const ids = resolve(w) || [];
                const found = await ctx.loaders.entries.loadMany(ids);
                return found.filter((e) => !(e instanceof Error) && filterVisible(e, w)).map((e) => wrap(e, w));
              },
            };
          } else {
            out[f.apiId] = {
              type: objectTypes.get(target.apiId),
              description,
              resolve: async (w, _a, ctx) => {
                const id = resolve(w);
                if (!id) return null;
                const e = await ctx.loaders.entries.load(id);
                return filterVisible(e, w) ? wrap(e, w) : null;
              },
            };
          }
          break;
        }
        default:
          break;
      }
    }
    return out;
  }

  for (const m of models) {
    objectTypes.set(m.apiId, new GraphQLObjectType({ name: typeName(m.apiId), description: m.description || m.name, fields: () => contentFields(m) }));
  }

  // Inputs, filters and ordering per model
  function inputType(model) {
    const T = typeName(model.apiId);
    const fields = {};
    for (const f of model.fields) {
      let t;
      switch (f.type) {
        case 'number':
          t = GraphQLFloat;
          break;
        case 'boolean':
          t = GraphQLBoolean;
          break;
        case 'date':
          t = DateTimeScalar;
          break;
        case 'enum':
          t = enumFor(`${T}${pascal(f.apiId)}`, f.options);
          break;
        case 'media':
          t = GraphQLID;
          break;
        case 'reference':
          t = f.many ? new GraphQLList(NN(GraphQLID)) : GraphQLID;
          break;
        case 'json':
        case 'component':
          t = JSONScalar;
          break;
        case 'geo':
          t = GeoInput;
          break;
        default:
          t = GraphQLString;
      }
      fields[f.apiId] = { type: t, description: f.name };
    }
    return new GraphQLInputObjectType({ name: `${T}Input`, fields });
  }

  function whereType(model) {
    const T = typeName(model.apiId);
    const fields = {
      id_in: { type: new GraphQLList(NN(GraphQLID)) },
      search: { type: GraphQLString, description: 'Подстрока в текстовых полях (все локали)' },
      status: { type: StatusEnum, description: 'Только вместе с preview: true' },
    };
    for (const f of model.fields) {
      if (f.type === 'uid' || (f.type === 'text' && f.unique)) fields[f.apiId] = { type: GraphQLString };
      else if (f.type === 'enum') fields[f.apiId] = { type: enumFor(`${T}${pascal(f.apiId)}`, f.options) };
      else if (f.type === 'boolean') fields[f.apiId] = { type: GraphQLBoolean };
      else if (f.type === 'number') fields[f.apiId] = { type: GraphQLFloat };
      else if (f.type === 'reference') fields[f.apiId] = { type: GraphQLID, description: `Записи, ссылающиеся на ${f.target} с этим id` };
    }
    return new GraphQLInputObjectType({ name: `${T}Where`, fields });
  }

  function orderType(model) {
    const keys = ['publishedAt', 'updatedAt', 'createdAt', ...model.fields.filter((f) => ['text', 'uid', 'number', 'date'].includes(f.type)).map((f) => f.apiId)];
    const values = {};
    for (const k of keys) {
      values[`${k}_ASC`] = { value: `${k}_ASC` };
      values[`${k}_DESC`] = { value: `${k}_DESC` };
    }
    return new GraphQLEnumType({ name: `${typeName(model.apiId)}OrderBy`, values });
  }

  const query = {};
  const mutation = {};

  for (const m of models) {
    const T = objectTypes.get(m.apiId);
    const Where = whereType(m);
    const Order = orderType(m);
    const Input = inputType(m);
    const uidFields = m.fields.filter((f) => f.type === 'uid' || (f.type === 'text' && f.unique && !f.localized));
    const common = {
      locale: { type: LocaleEnum, description: `По умолчанию ${localeEnum(settings.defaultLocale)}` },
      fallback: { type: GraphQLBoolean, description: 'Подставлять значение основной локали, если перевода нет' },
      preview: { type: GraphQLBoolean, defaultValue: false, description: 'Читать черновики (нужен токен пользователя)' },
    };
    const ctxOf = (a) => ({
      loc: a.locale || settings.defaultLocale,
      fb: (a.fallback ?? settings.fallback) ? settings.defaultLocale : null,
      preview: Boolean(a.preview),
    });

    query[m.pluralId] = {
      type: NN(L(T)),
      description: `Список: ${m.name}`,
      args: { ...common, where: { type: Where }, orderBy: { type: Order }, first: { type: GraphQLInt, defaultValue: 20 }, skip: { type: GraphQLInt, defaultValue: 0 } },
      resolve: async (_r, a, ctx) => {
        requireContent(ctx, a.preview);
        const w = ctxOf(a);
        const { items } = await ctx.service.queryContent(m, { locale: w.loc, where: a.where, orderBy: a.orderBy, preview: w.preview, first: a.first, skip: a.skip });
        items.forEach((e) => ctx.loaders.entries.prime(e.id, e));
        return items.map((e) => wrap(e, w));
      },
    };
    query[`${m.pluralId}Count`] = {
      type: NN(GraphQLInt),
      description: `Количество: ${m.name}`,
      args: { where: { type: Where }, preview: common.preview, locale: common.locale },
      resolve: async (_r, a, ctx) => {
        requireContent(ctx, a.preview);
        const { total } = await ctx.service.queryContent(m, { locale: a.locale || settings.defaultLocale, where: a.where, preview: a.preview, first: 0 });
        return total;
      },
    };
    query[m.apiId] = {
      type: T,
      description: `Одна запись: ${m.name} (по id или уникальному полю)`,
      args: { ...common, id: { type: GraphQLID }, ...Object.fromEntries(uidFields.map((f) => [f.apiId, { type: GraphQLString }])) },
      resolve: async (_r, a, ctx) => {
        requireContent(ctx, a.preview);
        const w = ctxOf(a);
        const where = {};
        if (a.id) where.id_in = [a.id];
        for (const f of uidFields) if (a[f.apiId]) where[f.apiId] = a[f.apiId];
        if (!Object.keys(where).length) return null;
        const { items } = await ctx.service.queryContent(m, { locale: w.loc, where, preview: w.preview, first: 1 });
        return items[0] ? wrap(items[0], w) : null;
      },
    };

    const T_ = typeName(m.apiId);
    const asPreview = (e, locale) => wrap(e, { loc: locale || settings.defaultLocale, fb: settings.defaultLocale, preview: true });
    mutation[`create${T_}`] = {
      type: NN(T),
      args: { data: { type: NN(Input) }, locale: { type: LocaleEnum }, publish: { type: GraphQLBoolean, defaultValue: false } },
      resolve: async (_r, a, ctx) => asPreview(await ctx.service.createEntry(ctx.user, m.apiId, a.data, { locale: a.locale, status: a.publish ? 'PUBLISHED' : 'DRAFT' }), a.locale),
    };
    mutation[`update${T_}`] = {
      type: NN(T),
      args: { id: { type: NN(GraphQLID) }, data: { type: NN(Input) }, locale: { type: LocaleEnum } },
      resolve: async (_r, a, ctx) => {
        const e = await ctx.service.getEntry(a.id);
        if (e.model !== m.apiId) throw new AuthError(`Запись ${a.id} не относится к модели ${m.apiId}`);
        return asPreview(await ctx.service.updateEntry(ctx.user, a.id, a.data, { locale: a.locale }), a.locale);
      },
    };
    mutation[`publish${T_}`] = {
      type: NN(T),
      args: { id: { type: NN(GraphQLID) } },
      resolve: async (_r, a, ctx) => asPreview(await ctx.service.publishEntry(ctx.user, a.id)),
    };
  }

  // ── Management API ─────────────────────────────────────────────────────
  const UserType = new GraphQLObjectType({
    name: 'User',
    fields: { id: { type: NN(GraphQLID) }, name: { type: NN(GraphQLString) }, email: { type: NN(GraphQLString) }, role: { type: NN(GraphQLString) }, color: { type: GraphQLString } },
  });
  const userField = (key) => ({ type: UserType, resolve: (e, _a, ctx) => (e[key] ? ctx.loaders.users.load(e[key]) : null) });

  const LocaleInfo = new GraphQLObjectType({
    name: 'LocaleInfo',
    fields: { code: { type: NN(GraphQLString) }, name: { type: NN(GraphQLString) }, enumValue: { type: NN(GraphQLString), resolve: (l) => localeEnum(l.code) }, isDefault: { type: NN(GraphQLBoolean), resolve: (l, _a, ctx) => l.code === ctx.settings.defaultLocale } },
  });

  const ProjectType = new GraphQLObjectType({
    name: 'Project',
    fields: {
      name: { type: NN(GraphQLString), resolve: (s) => s.project.name },
      locales: { type: NN(L(LocaleInfo)) },
      defaultLocale: { type: NN(GraphQLString) },
      fallback: { type: NN(GraphQLBoolean) },
      deliveryToken: { type: GraphQLString, resolve: (s, _a, ctx) => (ctx.user ? s.deliveryToken : null) },
    },
  });

  const ModelType = new GraphQLObjectType({
    name: 'Model',
    fields: {
      apiId: { type: NN(GraphQLString) },
      pluralId: { type: NN(GraphQLString) },
      name: { type: NN(GraphQLString) },
      description: { type: GraphQLString },
      color: { type: GraphQLString },
      titleField: { type: GraphQLString },
      position: { type: GraphQLInt },
      fields: { type: NN(JSONScalar) },
      graphqlType: { type: NN(GraphQLString), resolve: (m) => typeName(m.apiId) },
      entryCount: { type: NN(GraphQLInt), resolve: async (m, _a, ctx) => (await ctx.counts())[m.apiId] || 0 },
      relations: { type: NN(JSONScalar), resolve: (m) => modelRelations(m) },
      jsonSchema: { type: NN(JSONScalar), resolve: (m, _a, ctx) => modelJsonSchema(m, ctx.settings.locales) },
      createdAt: { type: DateTimeScalar },
      updatedAt: { type: DateTimeScalar },
    },
  });

  const EntryType = new GraphQLObjectType({
    name: 'Entry',
    description: 'Запись в «сыром» виде: все локали, рабочая копия и опубликованный снимок',
    fields: () => ({
      id: { type: NN(GraphQLID) },
      model: { type: NN(GraphQLString) },
      modelName: { type: GraphQLString, resolve: (e) => byId.get(e.model)?.name || e.model },
      color: { type: GraphQLString, resolve: (e) => byId.get(e.model)?.color || null },
      title: {
        type: NN(GraphQLString),
        args: { locale: { type: GraphQLString } },
        resolve: (e, a, ctx) => {
          const m = byId.get(e.model);
          return m ? entryTitle(m, e.data, a.locale || ctx.settings.defaultLocale, ctx.settings.defaultLocale) : e.id;
        },
      },
      status: { type: NN(StatusEnum) },
      changed: { type: NN(GraphQLBoolean), resolve: (e) => Boolean(e.changed) },
      locales: { type: NN(L(GraphQLString)), resolve: (e) => e.locales || [] },
      data: { type: NN(JSONScalar) },
      published: { type: JSONScalar },
      publishedAt: { type: DateTimeScalar },
      firstPublishedAt: { type: DateTimeScalar },
      scheduledAt: { type: DateTimeScalar },
      createdAt: { type: NN(DateTimeScalar) },
      updatedAt: { type: NN(DateTimeScalar) },
      createdBy: userField('createdBy'),
      updatedBy: userField('updatedBy'),
      version: { type: NN(GraphQLInt) },
      usedIn: { type: NN(GraphQLInt), resolve: (e, _a, ctx) => ctx.service.repo.countRefsTo(e.id) },
      cover: {
        type: MediaType,
        description: 'Первое медиа-поле записи (для превью в списках)',
        resolve: (e, _a, ctx) => {
          const m = byId.get(e.model);
          const f = m?.fields.find((x) => x.type === 'media');
          if (!f) return null;
          const v = f.localized ? e.data?.[f.apiId]?.[ctx.settings.defaultLocale] || Object.values(e.data?.[f.apiId] || {})[0] : e.data?.[f.apiId];
          return v ? ctx.loaders.media.load(v) : null;
        },
      },
    }),
  });

  const EntryPage = new GraphQLObjectType({ name: 'EntryPage', fields: { items: { type: NN(L(EntryType)) }, total: { type: NN(GraphQLInt) } } });
  const MediaPage = new GraphQLObjectType({ name: 'MediaPage', fields: { items: { type: NN(L(MediaType)) }, total: { type: NN(GraphQLInt) } } });

  const VersionType = new GraphQLObjectType({
    name: 'Version',
    fields: { version: { type: NN(GraphQLInt) }, status: { type: NN(StatusEnum) }, at: { type: NN(DateTimeScalar) }, note: { type: GraphQLString }, by: userField('by'), data: { type: NN(JSONScalar) } },
  });

  const DeliveryType = new GraphQLObjectType({
    name: 'WebhookDelivery',
    fields: {
      id: { type: NN(GraphQLID) },
      webhookId: { type: NN(GraphQLID) },
      webhookName: { type: GraphQLString },
      url: { type: GraphQLString },
      event: { type: NN(GraphQLString) },
      entryTitle: { type: GraphQLString },
      status: { type: NN(GraphQLInt) },
      ok: { type: NN(GraphQLBoolean) },
      durationMs: { type: GraphQLInt },
      at: { type: NN(DateTimeScalar) },
      error: { type: GraphQLString },
      signature: { type: GraphQLString },
      simulated: { type: GraphQLBoolean },
    },
  });

  const WebhookType = new GraphQLObjectType({
    name: 'Webhook',
    fields: {
      id: { type: NN(GraphQLID) },
      name: { type: NN(GraphQLString) },
      url: { type: NN(GraphQLString) },
      events: { type: NN(L(GraphQLString)) },
      models: { type: NN(L(GraphQLString)), resolve: (w) => w.models || [] },
      enabled: { type: NN(GraphQLBoolean) },
      secret: { type: GraphQLString, description: 'Секрет для проверки подписи (виден администраторам)' },
      createdAt: { type: DateTimeScalar },
    },
  });

  const StatsType = new GraphQLObjectType({
    name: 'Stats',
    fields: { entries: { type: NN(GraphQLInt) }, models: { type: NN(GraphQLInt) }, locales: { type: NN(GraphQLInt) }, media: { type: NN(GraphQLInt) }, byModel: { type: NN(JSONScalar) }, byStatus: { type: NN(JSONScalar) } },
  });

  const AuthPayload = new GraphQLObjectType({ name: 'AuthPayload', fields: { token: { type: NN(GraphQLString) }, user: { type: NN(UserType) } } });

  const needUser = (ctx) => {
    if (!ctx.user) throw new AuthError();
    return ctx.user;
  };

  Object.assign(query, {
    me: { type: UserType, resolve: (_r, _a, ctx) => ctx.user },
    project: { type: NN(ProjectType), resolve: (_r, _a, ctx) => ctx.settings },
    stats: { type: NN(StatsType), resolve: (_r, _a, ctx) => ctx.service.stats(ctx.user) },
    models: { type: NN(L(ModelType)), resolve: (_r, _a, ctx) => (needUser(ctx), models) },
    model: { type: ModelType, args: { apiId: { type: NN(GraphQLString) } }, resolve: (_r, a, ctx) => (needUser(ctx), byId.get(a.apiId) || null) },
    entries: {
      type: NN(EntryPage),
      args: { model: { type: GraphQLString }, search: { type: GraphQLString }, status: { type: StatusEnum }, ids: { type: new GraphQLList(NN(GraphQLID)) }, first: { type: GraphQLInt, defaultValue: 30 }, skip: { type: GraphQLInt, defaultValue: 0 } },
      resolve: (_r, a, ctx) => ctx.service.listEntries(ctx.user, a),
    },
    entry: { type: EntryType, args: { id: { type: NN(GraphQLID) } }, resolve: async (_r, a, ctx) => (needUser(ctx), ctx.service.repo.getEntry(a.id)) },
    versions: { type: NN(L(VersionType)), args: { entryId: { type: NN(GraphQLID) }, first: { type: GraphQLInt, defaultValue: 20 } }, resolve: (_r, a, ctx) => (needUser(ctx), ctx.service.versions(a.entryId, a.first)) },
    media: {
      type: NN(MediaPage),
      args: { search: { type: GraphQLString }, first: { type: GraphQLInt, defaultValue: 60 }, skip: { type: GraphQLInt, defaultValue: 0 } },
      resolve: (_r, a, ctx) => (needUser(ctx), ctx.service.repo.listMedia({ search: a.search, limit: Math.min(a.first, 200), skip: a.skip })),
    },
    mediaUsage: { type: NN(GraphQLInt), args: { id: { type: NN(GraphQLID) } }, resolve: (_r, a, ctx) => (needUser(ctx), ctx.service.repo.countMediaRefs(a.id)) },
    users: { type: NN(L(UserType)), resolve: (_r, _a, ctx) => ctx.service.listUsers(ctx.user) },
    webhooks: { type: NN(L(WebhookType)), resolve: (_r, _a, ctx) => ctx.service.listWebhooks(ctx.user) },
    webhookDeliveries: { type: NN(L(DeliveryType)), args: { first: { type: GraphQLInt, defaultValue: 30 } }, resolve: (_r, a, ctx) => ctx.service.deliveries(ctx.user, a.first) },
  });

  Object.assign(mutation, {
    login: { type: NN(AuthPayload), args: { email: { type: NN(GraphQLString) }, password: { type: NN(GraphQLString) } }, resolve: (_r, a, ctx) => ctx.service.login(a.email, a.password) },
    saveModel: { type: NN(ModelType), args: { input: { type: NN(JSONScalar) } }, resolve: (_r, a, ctx) => ctx.service.saveModel(ctx.user, a.input) },
    deleteModel: { type: NN(GraphQLBoolean), args: { apiId: { type: NN(GraphQLString) } }, resolve: (_r, a, ctx) => ctx.service.deleteModel(ctx.user, a.apiId) },
    createEntry: {
      type: NN(EntryType),
      args: { model: { type: NN(GraphQLString) }, data: { type: NN(JSONScalar) }, locale: { type: GraphQLString }, status: { type: StatusEnum } },
      resolve: (_r, a, ctx) => ctx.service.createEntry(ctx.user, a.model, a.data, { locale: a.locale, status: a.status || 'DRAFT' }),
    },
    updateEntry: {
      type: NN(EntryType),
      args: { id: { type: NN(GraphQLID) }, data: { type: JSONScalar }, locale: { type: GraphQLString }, status: { type: StatusEnum }, scheduledAt: { type: DateTimeScalar }, expectedVersion: { type: GraphQLInt } },
      resolve: (_r, a, ctx) => ctx.service.updateEntry(ctx.user, a.id, a.data || {}, { locale: a.locale, status: a.status, scheduledAt: a.scheduledAt, expectedVersion: a.expectedVersion }),
    },
    publishEntry: { type: NN(EntryType), args: { id: { type: NN(GraphQLID) } }, resolve: (_r, a, ctx) => ctx.service.publishEntry(ctx.user, a.id) },
    unpublishEntry: { type: NN(EntryType), args: { id: { type: NN(GraphQLID) } }, resolve: (_r, a, ctx) => ctx.service.unpublishEntry(ctx.user, a.id) },
    deleteEntry: { type: NN(GraphQLBoolean), args: { id: { type: NN(GraphQLID) } }, resolve: (_r, a, ctx) => ctx.service.deleteEntry(ctx.user, a.id) },
    restoreVersion: { type: NN(EntryType), args: { id: { type: NN(GraphQLID) }, version: { type: NN(GraphQLInt) } }, resolve: (_r, a, ctx) => ctx.service.restoreVersion(ctx.user, a.id, a.version) },
    uploadMedia: {
      type: NN(MediaType),
      args: { name: { type: NN(GraphQLString) }, mime: { type: NN(GraphQLString) }, data: { type: NN(GraphQLString) }, width: { type: GraphQLInt }, height: { type: GraphQLInt }, alt: { type: GraphQLString } },
      resolve: (_r, a, ctx) => ctx.service.uploadMedia(ctx.user, a),
    },
    updateMedia: { type: NN(MediaType), args: { id: { type: NN(GraphQLID) }, alt: { type: GraphQLString } }, resolve: (_r, a, ctx) => ctx.service.updateMedia(ctx.user, a.id, a) },
    deleteMedia: { type: NN(GraphQLBoolean), args: { id: { type: NN(GraphQLID) } }, resolve: (_r, a, ctx) => ctx.service.deleteMedia(ctx.user, a.id) },
    saveWebhook: { type: NN(WebhookType), args: { input: { type: NN(JSONScalar) } }, resolve: (_r, a, ctx) => ctx.service.saveWebhook(ctx.user, a.input) },
    deleteWebhook: { type: NN(GraphQLBoolean), args: { id: { type: NN(GraphQLID) } }, resolve: (_r, a, ctx) => ctx.service.deleteWebhook(ctx.user, a.id) },
    testWebhook: { type: NN(DeliveryType), args: { id: { type: NN(GraphQLID) } }, resolve: (_r, a, ctx) => ctx.service.testWebhook(ctx.user, a.id) },
    saveProject: { type: NN(ProjectType), args: { input: { type: NN(JSONScalar) } }, resolve: (_r, a, ctx) => ctx.service.saveProject(ctx.user, a.input) },
    regenerateDeliveryToken: { type: NN(ProjectType), resolve: (_r, _a, ctx) => ctx.service.regenerateDeliveryToken(ctx.user) },
  });

  return new GraphQLSchema({
    query: new GraphQLObjectType({ name: 'Query', fields: query }),
    mutation: new GraphQLObjectType({ name: 'Mutation', fields: mutation }),
  });
}
