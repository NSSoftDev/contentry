/**
 * Two builds from one code base:
 *   npm run build       → full app: admin UI + /api/graphql + /api/media (MongoDB)
 *   npm run build:demo  → static export (NEXT_PUBLIC_MODE=demo): the same admin UI with the
 *                         CMS engine running in the browser; route handlers (*.server.js)
 *                         are left out because pageExtensions does not include them.
 */
const demo = process.env.NEXT_PUBLIC_MODE === 'demo';
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';

/** @type {import('next').NextConfig} */
export default {
  reactStrictMode: true,
  poweredByHeader: false,
  trailingSlash: true,
  // API clients POST to /api/graphql without a trailing slash — no 308 redirect for them.
  skipTrailingSlashRedirect: !demo,
  ...(basePath ? { basePath } : {}),
  // standalone: a minimal server bundle for the Docker image; export: static demo files
  output: demo ? 'export' : 'standalone',
  pageExtensions: demo ? ['js', 'jsx'] : ['server.js', 'js', 'jsx'],
  images: { unoptimized: true },
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
};
