import type { Metadata } from 'next';
import { Plus, QrCode } from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';
import { EmptyState, PageHeader } from '@/components/crm/page-header';
import { Pagination } from '@/components/crm/pagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { CAMPAIGN_CHANNEL_LABELS, formatDate } from '@/lib/format';
import { campaignState } from '@/lib/qr';
import { can, getSession } from '@/lib/session-data';
import type { Campaign, Page } from '@/lib/types';

export const metadata: Metadata = { title: 'QR campaigns' };

export default function QrCampaignsPage({ searchParams }: PageProps<'/qr-campaigns'>) {
  return (
    <div className="flex flex-col gap-6">
      <Suspense fallback={<PageHeader title="QR campaigns" />}>
        <Header />
      </Suspense>
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <CampaignTable searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Header() {
  const session = await getSession();
  return (
    <PageHeader
      title="QR campaigns"
      description="Print a QR code for each exhibition, brochure or product. Every scan opens a mobile enquiry form that creates a lead."
      actions={
        can(session, 'qr.manage') ? (
          <Button asChild>
            <Link href="/qr-campaigns/new">
              <Plus data-icon="inline-start" />
              New campaign
            </Link>
          </Button>
        ) : null
      }
    />
  );
}

async function CampaignTable({ searchParams }: { searchParams: PageProps<'/qr-campaigns'>['searchParams'] }) {
  const params = await searchParams;
  const page = typeof params.page === 'string' ? params.page : undefined;
  const campaigns = await api<Page<Campaign>>('/qr-campaigns', { query: { page, pageSize: 25 } });
  if (campaigns.data.length === 0) {
    return (
      <EmptyState icon={<QrCode />} title="No QR campaigns yet">
        Create a campaign to get a QR code you can print on standees, brochures or packaging.
      </EmptyState>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Campaign</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">QR codes</TableHead>
              <TableHead className="text-right">Scans</TableHead>
              <TableHead className="text-right">Enquiries</TableHead>
              <TableHead className="text-right">Leads won</TableHead>
              <TableHead className="text-right">Scan to enquiry</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {campaigns.data.map((campaign) => {
              const state = campaignState(campaign);
              return (
                <TableRow key={campaign.id}>
                  <TableCell>
                    <Link
                      href={`/qr-campaigns/${campaign.id}`}
                      className="font-medium text-primary hover:underline"
                    >
                      {campaign.name}
                    </Link>
                    <div className="text-sm text-muted-foreground">
                      {CAMPAIGN_CHANNEL_LABELS[campaign.channel] ?? campaign.channel}
                      {campaign.startsOn || campaign.endsOn
                        ? ` · ${formatDate(campaign.startsOn, 'UTC') || 'now'} to ${formatDate(campaign.endsOn, 'UTC') || 'open-ended'}`
                        : ''}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant={state.live ? 'secondary' : 'outline'}>{state.label}</Badge>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{campaign._count?.codes ?? 0}</TableCell>
                  <TableCell className="text-right tabular-nums">{campaign.stats.scans}</TableCell>
                  <TableCell className="text-right tabular-nums">{campaign.stats.enquiries}</TableCell>
                  <TableCell className="text-right tabular-nums">{campaign.stats.won}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {campaign.stats.conversionPercent === null
                      ? 'No scans yet'
                      : `${campaign.stats.conversionPercent}%`}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
      <Pagination basePath="/qr-campaigns" params={{ page }} meta={campaigns.meta} />
    </div>
  );
}
