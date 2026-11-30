import { Badge } from '@/components/ui/badge';
import type { UserDetail } from '@/lib/types';

/** Access to this organisation: invited (never signed in), active, or no access. */
export function AccessBadge({ user }: { user: Pick<UserDetail, 'status' | 'accountStatus'> }) {
  if (user.status === 'disabled') return <Badge variant="secondary">No access</Badge>;
  if (user.accountStatus === 'invited') return <Badge variant="outline">Invited</Badge>;
  return <Badge>Active</Badge>;
}
