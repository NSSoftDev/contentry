/**
 * Test helpers: a CmsService over any repository with a trivial auth adapter.
 * Real password hashing lives in src/server/auth.js and has its own test.
 */
import { CmsService } from '../src/core/service.js';
import { MemoryRepo } from '../src/core/repo/memory.js';
import { seedProject, DEMO_PASSWORD } from '../src/core/seed.js';

export const testAuth = {
  verifyPassword: async (p, hash) => hash === `plain:${p}`,
  issueToken: async (id) => `tok:${id}`,
  verifyToken: async (t) => (typeof t === 'string' && t.startsWith('tok:') ? t.slice(4) : null),
};

export function makeService(repo = new MemoryRepo(), extra = {}) {
  return new CmsService({ repo, auth: testAuth, mediaUrl: (m) => `/media/${m.id}`, webhooks: { allowPrivate: true, ...extra.webhooks }, ...extra });
}

export async function seeded(extra) {
  const service = makeService(new MemoryRepo(), extra);
  await seedProject(service, { passwordHash: `plain:${DEMO_PASSWORD}`, demo: false });
  return service;
}

export const admin = { id: 'u_elena', name: 'Елена Пак', role: 'admin' };
export const editor = { id: 'u_anna', name: 'Анна Орлова', role: 'editor' };

/** Minimal project with one model, for focused service tests. */
export async function smallProject(extra) {
  const service = makeService(new MemoryRepo(), extra);
  await service.repo.saveSettings({ project: { name: 'Test' }, locales: [{ code: 'ru', name: 'Русский' }, { code: 'en', name: 'English' }], defaultLocale: 'ru', fallback: true, deliveryToken: 'ctd_test' });
  await service.repo.insertUser({ ...admin, email: 'a@test.io', passwordHash: 'plain:secret' });
  await service.repo.insertUser({ ...editor, email: 'e@test.io', passwordHash: 'plain:secret' });
  await service.saveModel(admin, {
    apiId: 'tag', pluralId: 'tags', name: 'Тег',
    fields: [{ apiId: 'name', name: 'Название', type: 'text', required: true, localized: true }],
  });
  await service.saveModel(admin, {
    apiId: 'post', pluralId: 'posts', name: 'Пост',
    fields: [
      { apiId: 'title', name: 'Заголовок', type: 'text', required: true, localized: true },
      { apiId: 'slug', name: 'Slug', type: 'uid' },
      { apiId: 'body', name: 'Текст', type: 'richText', localized: true },
      { apiId: 'views', name: 'Просмотры', type: 'number', min: 0 },
      { apiId: 'tags', name: 'Теги', type: 'reference', target: 'tag', many: true },
    ],
  });
  return service;
}
