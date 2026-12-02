/**
 * GraphQL endpoint: POST /api/graphql  { query, variables, operationName }
 * Authorization: Bearer <user token | delivery token>.
 * (".server.js" route files are excluded from the static demo build — see next.config.mjs.)
 */
import { executeGraphQL } from '../../../core/execute.js';
import { getService } from '../../../server/context.js';

export const dynamic = 'force-dynamic';

// Simple per-IP limiter for login attempts (per process).
const attempts = new Map();
function loginLimited(ip, query) {
  if (!/\blogin\s*\(/.test(query)) return false;
  const now = Date.now();
  const a = (attempts.get(ip) || []).filter((t) => now - t < 60000);
  a.push(now);
  attempts.set(ip, a);
  return a.length > 10;
}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

async function handle(req, { query, variables, operationName }) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local';
  if (typeof query === 'string' && loginLimited(ip, query)) return json({ errors: [{ message: 'Слишком много попыток входа, подождите минуту', extensions: { code: 'RATE_LIMITED' } }] }, 429);
  const auth = req.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : null;
  const service = await getService();
  const started = performance.now();
  const result = await executeGraphQL(service, { query, variables, operationName, token });
  const res = json(result, result.data === undefined && result.errors ? 400 : 200);
  res.headers.set('Server-Timing', `graphql;dur=${(performance.now() - started).toFixed(1)}`);
  return res;
}

export async function POST(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return json({ errors: [{ message: 'Тело запроса должно быть JSON', extensions: { code: 'BAD_REQUEST' } }] }, 400);
  }
  return handle(req, body || {});
}

/** GET /api/graphql?query=…&variables=… — queries only (handy for CDN caching). */
export async function GET(req) {
  const url = new URL(req.url);
  const query = url.searchParams.get('query');
  if (!query) return json({ ok: true, endpoint: 'Contentry GraphQL', usage: 'POST { query, variables }' });
  if (/^\s*mutation\b/.test(query)) return json({ errors: [{ message: 'Мутации — только через POST' }] }, 405);
  let variables;
  try {
    variables = url.searchParams.get('variables') ? JSON.parse(url.searchParams.get('variables')) : undefined;
  } catch {
    return json({ errors: [{ message: 'variables: некорректный JSON' }] }, 400);
  }
  return handle(req, { query, variables, operationName: url.searchParams.get('operationName') });
}
