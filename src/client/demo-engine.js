'use client';
/**
 * In-browser backend for the static demo: CmsService + MemoryRepo persisted to
 * localStorage, executing the very same GraphQL schema the server uses.
 * Webhook deliveries are simulated (no network) and media is kept as data: URLs.
 */
import { CmsService } from '../core/service.js';
import { MemoryRepo } from '../core/repo/memory.js';
import { executeGraphQL } from '../core/execute.js';
import { seedProject, DEMO_PASSWORD } from '../core/seed.js';

const STORAGE_KEY = 'contentry-demo-v1';
const auth = {
  verifyPassword: async (password, hash) => hash === `demo:${password}`,
  issueToken: async (userId) => `demo.${userId}`,
  verifyToken: async (token) => (typeof token === 'string' && token.startsWith('demo.') ? token.slice(5) : null),
};

let enginePromise = null;
let saveTimer = null;

function persist(state) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.warn('[contentry demo] не удалось сохранить данные в localStorage', err);
    }
  }, 250);
}

async function boot() {
  let state = null;
  try {
    state = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null');
  } catch {
    state = null;
  }
  const repo = new MemoryRepo({ state: state || undefined, persist });
  const service = new CmsService({ repo, auth, mediaUrl: (m) => m.url || '', webhooks: { simulate: true }, inlineMedia: true });
  if (!state) {
    await seedProject(service, { passwordHash: `demo:${DEMO_PASSWORD}`, demo: true });
    persist(repo.snapshot());
  }
  return service;
}

export function getEngine() {
  enginePromise ||= boot();
  return enginePromise;
}

/** Executes a GraphQL request with a small artificial latency, like a real network. */
export async function executeInBrowser({ query, variables, token }) {
  const service = await getEngine();
  const [result] = await Promise.all([executeGraphQL(service, { query, variables, token }), new Promise((r) => setTimeout(r, 25 + Math.random() * 45))]);
  return JSON.parse(JSON.stringify(result));
}

/** Drops all demo data; the next request seeds a fresh project. */
export function resetDemo() {
  window.localStorage.removeItem(STORAGE_KEY);
  enginePromise = null;
}
