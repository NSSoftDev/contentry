/**
 * Serves media files: GET /api/media/:id
 * SVGs are sent with a sandboxing CSP so that a malicious upload can never run scripts.
 */
import { getService } from '../../../../server/context.js';

export const dynamic = 'force-dynamic';

export async function GET(_req, { params }) {
  const { id } = await params;
  if (!/^[\w-]{1,64}$/.test(id)) return new Response('Not found', { status: 404 });
  const service = await getService();
  const file = await service.repo.getMediaData(id);
  if (!file) return new Response('Not found', { status: 404 });
  const body = Buffer.from(file.data, 'base64');
  const headers = {
    'Content-Type': file.mime,
    'Content-Length': String(body.length),
    'Cache-Control': 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
  };
  if (file.mime === 'image/svg+xml') headers['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
  return new Response(body, { headers });
}
