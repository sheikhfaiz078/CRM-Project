import { proxyFile } from '@/lib/proxy-file';

/** A photo, document or voice note a customer sent; fetched from Meta by the API (the token stays there). */
export async function GET(_request: Request, context: RouteContext<'/whatsapp/media/[id]'>) {
  const { id } = await context.params;
  return proxyFile(`/whatsapp/messages/${id}/media`);
}
