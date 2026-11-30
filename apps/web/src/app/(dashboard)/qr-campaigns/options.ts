import 'server-only';
import { api } from '@/lib/api';
import { can, getSession } from '@/lib/session-data';
import type { Member, Page, ProductOption } from '@/lib/types';

/** Executives who can receive leads and active products, for QR code assignment rules. */
export async function loadQrOptions() {
  const session = await getSession();
  const [executives, products] = await Promise.all([
    can(session, 'user.read')
      ? api<Page<Member>>('/users', {
          query: { permission: 'lead.receive', status: 'active', pageSize: 100 },
        })
      : null,
    can(session, 'product.read')
      ? api<Page<ProductOption>>('/products', { query: { pageSize: 100, isActive: 'true' } })
      : null,
  ]);
  return {
    executives: (executives?.data ?? []).map((m) => ({ value: m.id, label: m.name })),
    products: (products?.data ?? []).map((p) => ({ value: p.id, label: `${p.name} (${p.sku})` })),
  };
}
