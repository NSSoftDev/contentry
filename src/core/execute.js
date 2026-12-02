/**
 * Executes a GraphQL request against a project: authentication, schema caching by
 * revision, per-request DataLoaders, lazy scheduled publishing and error formatting.
 * Shared by the Next.js route handler and the in-browser demo engine.
 */
import { graphql, GraphQLError } from 'graphql';
import DataLoader from 'dataloader';
import { buildSchema } from './schema.js';
import { ValidationError } from './fields.js';
import { CmsService } from './service.js';

export const MAX_QUERY_LENGTH = 20000;
const SCHEDULER_INTERVAL_MS = 30000;

const ERROR_CODES = {
  ValidationError: 'BAD_USER_INPUT',
  NotFoundError: 'NOT_FOUND',
  ConflictError: 'CONFLICT',
  AuthError: 'UNAUTHENTICATED',
  ForbiddenError: 'FORBIDDEN',
};

/** Per-request loaders: batch and cache lookups of entries, media and users. */
export function createLoaders(service) {
  const byIds = (fetchMany) =>
    new DataLoader(async (ids) => {
      const found = await fetchMany([...ids]);
      const map = new Map(found.map((x) => [x.id, x]));
      return ids.map((id) => map.get(id) || null);
    });
  return {
    entries: byIds((ids) => service.repo.getEntries(ids)),
    media: byIds((ids) => service.repo.getMediaMany(ids)),
    users: byIds(async (ids) => (await Promise.all(ids.map((id) => service.repo.getUser(id)))).filter(Boolean).map(CmsService.publicUser)),
  };
}

/** Maps domain errors to GraphQL errors with `extensions.code` (and field details). */
export function formatError(err) {
  const original = err.originalError;
  const code = original ? ERROR_CODES[original.name] : 'GRAPHQL_VALIDATION_FAILED';
  if (original && !code) {
    console.error('[contentry]', original);
    return { message: 'Внутренняя ошибка сервера', path: err.path, extensions: { code: 'INTERNAL_SERVER_ERROR' } };
  }
  const extensions = { code: code || 'GRAPHQL_VALIDATION_FAILED' };
  if (original instanceof ValidationError && Object.keys(original.fields || {}).length) extensions.fields = original.fields;
  return { message: err.message, ...(err.locations ? { locations: err.locations } : {}), ...(err.path ? { path: err.path } : {}), extensions };
}

/**
 * @param {CmsService} service
 * @param {{ query: string, variables?: object, operationName?: string, token?: string }} req
 */
export async function executeGraphQL(service, { query, variables, operationName, token }) {
  if (typeof query !== 'string' || !query.trim()) return { errors: [{ message: 'Пустой запрос', extensions: { code: 'BAD_REQUEST' } }] };
  if (query.length > MAX_QUERY_LENGTH) return { errors: [{ message: 'Запрос слишком длинный', extensions: { code: 'BAD_REQUEST' } }] };

  // Scheduled entries are published lazily — no separate worker process needed.
  if (!service.lastScheduler || service.now() - service.lastScheduler > SCHEDULER_INTERVAL_MS) {
    service.lastScheduler = service.now();
    await service.runScheduled();
  }

  const [settings, revision] = await Promise.all([service.settings(), service.repo.getRevision()]);
  if (!service.schemaCache || service.schemaCache.revision !== revision) {
    service.schemaCache = { revision, schema: buildSchema(await service.repo.listModels(), settings) };
  }
  const { user, delivery } = await service.authenticate(token);

  let counts = null;
  const contextValue = {
    service,
    user,
    delivery,
    settings,
    loaders: createLoaders(service),
    counts: () => (counts ||= service.repo.countByModel()),
    resolveMediaSync: (id) => service.mediaUrl(service.repo.peekMedia?.(id) || { id }),
  };

  const result = await graphql({ schema: service.schemaCache.schema, source: query, variableValues: variables || undefined, operationName: operationName || undefined, contextValue });
  if (result.errors) return { ...result, errors: result.errors.map((e) => formatError(e instanceof GraphQLError ? e : new GraphQLError(String(e)))) };
  return result;
}

/** The schema of a project as SDL (for codegen and the "Схема" panel). */
export async function currentSchema(service) {
  const [settings, revision] = await Promise.all([service.settings(), service.repo.getRevision()]);
  if (!service.schemaCache || service.schemaCache.revision !== revision) {
    service.schemaCache = { revision, schema: buildSchema(await service.repo.listModels(), settings) };
  }
  return service.schemaCache.schema;
}
