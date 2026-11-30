import 'server-only';
import { apiResponse, type Query } from './api';

/**
 * Streams a file from the API to the browser with the signed-in user's credentials, keeping the
 * API's content type, file name and safety headers.
 */
export async function proxyFile(path: string, query?: Query, download = false): Promise<Response> {
  const response = await apiResponse(path, { query });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { message?: string };
    return new Response(body.message ?? 'File not available', {
      status: response.status,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
  const headers = new Headers();
  for (const name of ['content-type', 'content-length', 'content-security-policy']) {
    const value = response.headers.get(name);
    if (value) headers.set(name, value);
  }
  const disposition = response.headers.get('content-disposition') ?? 'inline';
  headers.set('Content-Disposition', download ? disposition.replace(/^inline/, 'attachment') : disposition);
  headers.set('Cache-Control', 'private, max-age=300');
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(response.body, { status: 200, headers });
}
