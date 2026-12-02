'use client';
/**
 * Client access to the Contentry GraphQL API.
 *   default mode → POST {basePath}/api/graphql
 *   demo mode    → the same CMS engine executed in the browser (demo-engine.js)
 */
export const IS_DEMO = process.env.NEXT_PUBLIC_MODE === 'demo';
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || '';
const TOKEN_KEY = 'contentry-token';

export class GqlError extends Error {
  constructor(errors) {
    super(errors?.[0]?.message || 'Ошибка запроса');
    this.errors = errors || [];
    this.code = errors?.[0]?.extensions?.code;
    this.fields = errors?.[0]?.extensions?.fields || {};
  }
}

export const getToken = () => (typeof window === 'undefined' ? null : window.localStorage.getItem(TOKEN_KEY));
export const setToken = (t) => (t ? window.localStorage.setItem(TOKEN_KEY, t) : window.localStorage.removeItem(TOKEN_KEY));

export function endpointUrl() {
  if (IS_DEMO) return 'браузер · демо-движок';
  return typeof window === 'undefined' ? '/api/graphql' : `${window.location.origin}${BASE_PATH}/api/graphql`;
}

/**
 * Raw request (used by the playground): returns { status, body, ms, bytes }.
 * @param {{ query: string, variables?: object, headers?: Record<string,string> }} req
 */
export async function rawRequest({ query, variables, headers = {} }) {
  const started = performance.now();
  if (IS_DEMO) {
    const { executeInBrowser } = await import('./demo-engine.js');
    const auth = headers.Authorization || headers.authorization || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : null;
    const body = await executeInBrowser({ query, variables, token });
    const text = JSON.stringify(body);
    return { status: body.data === undefined && body.errors ? 400 : 200, body, ms: performance.now() - started, bytes: new Blob([text]).size };
  }
  const res = await fetch(`${BASE_PATH}/api/graphql`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ query, variables }),
  });
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = { errors: [{ message: text.slice(0, 200) || `HTTP ${res.status}` }] };
  }
  return { status: res.status, body, ms: performance.now() - started, bytes: new Blob([text]).size };
}

/** Admin request with the signed-in user's token; throws GqlError on errors. */
export async function gql(query, variables) {
  const token = getToken();
  const { body } = await rawRequest({ query, variables, headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (body.errors?.length) {
    const err = new GqlError(body.errors);
    if (err.code === 'UNAUTHENTICATED' && typeof window !== 'undefined' && !/login/.test(query)) {
      setToken(null);
      window.dispatchEvent(new Event('contentry:logout'));
    }
    throw err;
  }
  return body.data;
}
