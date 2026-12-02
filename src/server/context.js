/**
 * Process-wide CmsService for the Next.js route handlers.
 *   MONGO_URL set   → MongoRepo (run `npm run seed` once to create the demo project)
 *   MONGO_URL unset → in-memory repository seeded on first request (local development)
 */
import { MongoClient } from 'mongodb';
import { CmsService } from '../core/service.js';
import { MemoryRepo } from '../core/repo/memory.js';
import { MongoRepo } from '../core/repo/mongo.js';
import { seedProject, DEMO_PASSWORD } from '../core/seed.js';
import { createAuth, hashPassword } from './auth.js';

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || '';

function tokenSecret() {
  const secret = process.env.TOKEN_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === 'production') throw new Error('TOKEN_SECRET is required in production');
  return 'dev-only-token-secret-change-me';
}

async function create() {
  const auth = createAuth(tokenSecret());
  const common = {
    auth,
    mediaUrl: (m) => `${BASE}/api/media/${m.id}`,
    webhooks: { allowPrivate: process.env.WEBHOOKS_ALLOW_PRIVATE === '1' },
  };
  if (process.env.MONGO_URL) {
    const client = await new MongoClient(process.env.MONGO_URL).connect();
    const repo = await new MongoRepo(client.db(process.env.MONGO_DB || 'contentry')).init();
    const service = new CmsService({ repo, ...common });
    if (!(await repo.getSettings())) {
      console.warn('[contentry] empty database — seeding the demo project');
      await seedProject(service, { passwordHash: hashPassword(DEMO_PASSWORD) });
    }
    return service;
  }
  console.warn('[contentry] MONGO_URL is not set — using an in-memory repository (data is lost on restart)');
  const service = new CmsService({ repo: new MemoryRepo(), ...common });
  await seedProject(service, { passwordHash: hashPassword(DEMO_PASSWORD) });
  return service;
}

/** One service per process (survives Next.js hot reloads in development). */
export function getService() {
  globalThis.__contentry ||= create().catch((err) => {
    globalThis.__contentry = null;
    throw err;
  });
  return globalThis.__contentry;
}
