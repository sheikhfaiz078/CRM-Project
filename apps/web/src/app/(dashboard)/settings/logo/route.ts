import { proxyFile } from '@/lib/proxy-file';

/** The company logo shown in settings and printed on documents. */
export async function GET() {
  return proxyFile('/settings/company/logo');
}
