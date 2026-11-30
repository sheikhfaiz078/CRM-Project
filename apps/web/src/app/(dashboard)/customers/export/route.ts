import type { NextRequest } from 'next/server';
import { apiResponse } from '@/lib/api';

/** Streams the API's customer CSV (same filters as the list) to the browser as a download. */
export async function GET(request: NextRequest) {
  const query: Record<string, string> = {};
  request.nextUrl.searchParams.forEach((value, key) => {
    if (value && value !== 'all' && key !== 'page') query[key] = value;
  });
  const response = await apiResponse('/customers/export', { query });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { message?: string };
    return new Response(body.message ?? 'Export failed', {
      status: response.status,
      headers: { 'Content-Type': 'text/plain' },
    });
  }
  return new Response(response.body, {
    status: 200,
    headers: {
      'Content-Type': response.headers.get('content-type') ?? 'text/csv; charset=utf-8',
      'Content-Disposition':
        response.headers.get('content-disposition') ?? 'attachment; filename="customers.csv"',
      'Cache-Control': 'no-store',
    },
  });
}
