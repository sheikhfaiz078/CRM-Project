import type { NextRequest } from 'next/server';
import { apiResponse } from '@/lib/api';

/** Serves a QR code image (SVG or PNG) for previews and downloads; `download=1` saves it as a file. */
export async function GET(request: NextRequest, context: RouteContext<'/qr-codes/[id]/image'>) {
  const { id } = await context.params;
  const params = request.nextUrl.searchParams;
  const format = params.get('format') === 'png' ? 'png' : 'svg';
  const size = params.get('size') ?? (format === 'png' ? '1024' : '512');
  const response = await apiResponse(`/qr-codes/${id}/image`, { query: { format, size } });
  if (!response.ok) {
    return new Response('QR code not found', {
      status: response.status,
      headers: { 'Content-Type': 'text/plain' },
    });
  }
  const label = (params.get('name') ?? 'qr-code').replace(/[^\w-]+/g, '-').slice(0, 60);
  return new Response(response.body, {
    headers: {
      'Content-Type':
        response.headers.get('content-type') ?? (format === 'png' ? 'image/png' : 'image/svg+xml'),
      'Content-Disposition': `${params.get('download') === '1' ? 'attachment' : 'inline'}; filename="${label}.${format}"`,
      'Cache-Control': 'private, max-age=300',
    },
  });
}
