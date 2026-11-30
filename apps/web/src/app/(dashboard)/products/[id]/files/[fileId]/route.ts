import type { NextRequest } from 'next/server';
import { proxyFile } from '@/lib/proxy-file';

/** A product image or document; `download=1` saves it instead of opening it. */
export async function GET(request: NextRequest, context: RouteContext<'/products/[id]/files/[fileId]'>) {
  const { id, fileId } = await context.params;
  return proxyFile(
    `/products/${id}/files/${fileId}/content`,
    undefined,
    request.nextUrl.searchParams.get('download') === '1',
  );
}
