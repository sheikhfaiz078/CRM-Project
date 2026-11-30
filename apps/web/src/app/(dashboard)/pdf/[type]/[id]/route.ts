import type { NextRequest } from 'next/server';
import { proxyFile } from '@/lib/proxy-file';

const SOURCES: Record<string, string> = {
  quotation: '/quotations',
  proforma: '/proforma-invoices',
  invoice: '/tax-invoices',
  'credit-note': '/credit-notes',
  'debit-note': '/debit-notes',
};

/** Document PDFs: /pdf/invoice/{id}?copy=duplicate&download=1 */
export async function GET(request: NextRequest, context: RouteContext<'/pdf/[type]/[id]'>) {
  const { type, id } = await context.params;
  const source = SOURCES[type];
  if (!source || !/^[0-9a-f-]{36}$/i.test(id)) {
    return new Response('Not found', { status: 404 });
  }
  const params = request.nextUrl.searchParams;
  const copy = params.get('copy');
  return proxyFile(
    `${source}/${id}/pdf`,
    type === 'invoice' && copy ? { copy } : undefined,
    params.get('download') === '1',
  );
}
