import { SearchX } from 'lucide-react';
import Link from 'next/link';
import { EmptyState } from '@/components/crm/page-header';
import { Button } from '@/components/ui/button';

export default function LeadNotFound() {
  return (
    <EmptyState icon={<SearchX />} title="Lead not found">
      <p>It may have been deleted, or it is assigned to someone outside your team.</p>
      <Button asChild variant="outline" className="mt-4">
        <Link href="/leads">Back to leads</Link>
      </Button>
    </EmptyState>
  );
}
