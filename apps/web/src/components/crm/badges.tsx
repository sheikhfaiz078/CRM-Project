import { Badge } from '@/components/ui/badge';
import { PRIORITY_LABELS, SOURCE_LABELS, STATUS_LABELS } from '@/lib/format';
import type { LeadSource, LeadStatus, Priority } from '@/lib/types';
import { cn } from '@/lib/utils';

const STATUS_STYLES: Record<LeadStatus, string> = {
  new: 'bg-primary/10 text-primary',
  assigned: 'bg-primary/10 text-primary',
  contacted: 'bg-secondary text-secondary-foreground',
  interested: 'bg-secondary text-secondary-foreground',
  follow_up: 'bg-warning/15 text-foreground',
  quotation_sent: 'bg-warning/15 text-foreground',
  negotiation: 'bg-warning/15 text-foreground',
  won: 'bg-success/15 text-success',
  lost: 'bg-destructive/10 text-destructive',
};

export function LeadStatusBadge({ status }: { status: LeadStatus }) {
  return <Badge className={cn('border-transparent', STATUS_STYLES[status])}>{STATUS_LABELS[status]}</Badge>;
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        priority === 'urgent' && 'border-destructive/40 text-destructive',
        priority === 'high' && 'border-warning',
      )}
    >
      {PRIORITY_LABELS[priority]}
    </Badge>
  );
}

export function SourceBadge({ source, campaign }: { source: LeadSource; campaign?: string | null }) {
  return (
    <span className="flex flex-col gap-0.5">
      <span className="text-sm">{SOURCE_LABELS[source]}</span>
      {campaign ? <span className="text-xs text-muted-foreground">{campaign}</span> : null}
    </span>
  );
}
