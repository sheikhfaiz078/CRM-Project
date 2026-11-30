import type { Metadata } from 'next';
import { Inbox, Pause, Play } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { LeadStatusBadge } from '@/components/crm/badges';
import { EmptyState, PageHeader } from '@/components/crm/page-header';
import { AddQrCodeDialog } from '@/components/qr/add-code-dialog';
import { CampaignForm } from '@/components/qr/campaign-form';
import { QrCodeCard } from '@/components/qr/qr-code-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, ApiError } from '@/lib/api';
import { CAMPAIGN_CHANNEL_LABELS, formatDate, formatDateTime, formatPhone } from '@/lib/format';
import { campaignState } from '@/lib/qr';
import { can, getSession } from '@/lib/session-data';
import type { Campaign, Page, QrCode, QrSubmission } from '@/lib/types';
import { addQrCode, setCampaignActive, setQrCodeActive, updateCampaign } from '../actions';
import { loadQrOptions } from '../options';

export const metadata: Metadata = { title: 'QR campaign' };

export default function CampaignPage({ params }: PageProps<'/qr-campaigns/[id]'>) {
  return (
    <Suspense fallback={<Skeleton className="h-[40rem] w-full" />}>
      <CampaignDetail params={params} />
    </Suspense>
  );
}

async function CampaignDetail({ params }: { params: PageProps<'/qr-campaigns/[id]'>['params'] }) {
  const { id } = await params;
  const session = await getSession();
  let campaign: Campaign;
  try {
    campaign = await api<Campaign>(`/qr-campaigns/${id}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  const canManage = can(session, 'qr.manage');
  const [codes, submissions, options] = await Promise.all([
    api<QrCode[]>(`/qr-campaigns/${id}/codes`),
    api<Page<QrSubmission>>('/qr-submissions', { query: { campaignId: id, pageSize: 20 } }),
    canManage ? loadQrOptions() : Promise.resolve({ executives: [], products: [] }),
  ]);
  const tz = session.organization.timezone;
  const state = campaignState(campaign);
  const stats = [
    { label: 'Scans', value: campaign.stats.scans, hint: 'Landing page visits' },
    {
      label: 'Enquiries',
      value: campaign.stats.enquiries,
      hint: `${campaign.stats.submissions} form submissions in total`,
    },
    { label: 'Leads', value: campaign.stats.leads, hint: 'Created from this campaign' },
    { label: 'Won', value: campaign.stats.won, hint: 'Leads closed as won' },
    {
      label: 'Scan to enquiry',
      value: campaign.stats.conversionPercent === null ? 'None' : `${campaign.stats.conversionPercent}%`,
      hint: 'Enquiries per scan',
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: '/qr-campaigns', label: 'QR campaigns' }}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {campaign.name}
            <Badge variant={state.live ? 'secondary' : 'outline'}>{state.label}</Badge>
          </span>
        }
        description={
          <span>
            {CAMPAIGN_CHANNEL_LABELS[campaign.channel] ?? campaign.channel}
            {campaign.startsOn || campaign.endsOn
              ? ` · ${formatDate(campaign.startsOn, 'UTC') || 'now'} to ${formatDate(campaign.endsOn, 'UTC') || 'open-ended'}`
              : ''}
          </span>
        }
        actions={
          canManage ? (
            <>
              <form action={setCampaignActive.bind(null, campaign.id, !campaign.isActive)}>
                <Button type="submit" variant="outline">
                  {campaign.isActive ? <Pause data-icon="inline-start" /> : <Play data-icon="inline-start" />}
                  {campaign.isActive ? 'Pause campaign' : 'Resume campaign'}
                </Button>
              </form>
              <AddQrCodeDialog
                action={addQrCode.bind(null, campaign.id)}
                executives={options.executives}
                products={options.products}
              />
            </>
          ) : null
        }
      />

      <dl className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        {stats.map((stat) => (
          <Card key={stat.label} className="gap-1 py-4">
            <CardContent>
              <dt className="text-sm text-muted-foreground">{stat.label}</dt>
              <dd className="text-2xl font-semibold tabular-nums">{stat.value}</dd>
              <p className="text-xs text-muted-foreground">{stat.hint}</p>
            </CardContent>
          </Card>
        ))}
      </dl>

      <section className="flex flex-col gap-3" aria-labelledby="codes-heading">
        <h2 id="codes-heading" className="text-lg font-semibold">
          QR codes
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {codes.map((code) => (
            <QrCodeCard
              key={code.id}
              code={code}
              campaignName={campaign.name}
              canManage={canManage}
              toggleAction={setQrCodeActive.bind(null, code.id, !code.isActive)}
            />
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="enquiries-heading">
        <h2 id="enquiries-heading" className="text-lg font-semibold">
          Recent enquiries
        </h2>
        {submissions.data.length === 0 ? (
          <EmptyState icon={<Inbox />} title="No enquiries yet">
            Enquiries appear here as soon as someone submits the form after scanning.
          </EmptyState>
        ) : (
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Enquiry</TableHead>
                  <TableHead>Visitor</TableHead>
                  <TableHead>QR code</TableHead>
                  <TableHead>Lead</TableHead>
                  <TableHead>Assigned to</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {submissions.data.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell>
                      <div className="font-medium">{s.enquiryNumber}</div>
                      <div className="text-xs text-muted-foreground">{formatDateTime(s.createdAt, tz)}</div>
                    </TableCell>
                    <TableCell>
                      <div>{s.name}</div>
                      <div className="text-sm text-muted-foreground">{formatPhone(s.mobileE164)}</div>
                      {s.isDuplicate ? <Badge variant="outline">Repeat enquiry</Badge> : null}
                    </TableCell>
                    <TableCell className="text-sm">{s.qrCode.label}</TableCell>
                    <TableCell>
                      {s.lead ? (
                        <div className="flex flex-col items-start gap-1">
                          <Link href={`/leads/${s.lead.id}`} className="text-primary hover:underline">
                            {s.lead.leadNumber}
                          </Link>
                          <LeadStatusBadge status={s.lead.status} />
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-sm">{s.lead?.assignedTo?.name ?? 'Unassigned'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}
      </section>

      {canManage ? (
        <section className="flex flex-col gap-3" aria-labelledby="settings-heading">
          <div>
            <h2 id="settings-heading" className="text-lg font-semibold">
              Campaign and landing page
            </h2>
            <p className="text-sm text-muted-foreground">
              Changes apply to every QR code of this campaign immediately.
            </p>
          </div>
          <CampaignForm
            action={updateCampaign.bind(null, campaign.id)}
            campaign={campaign}
            executives={options.executives}
            products={options.products}
          />
        </section>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Landing page</CardTitle>
            <CardDescription>{campaign.landingTitle ?? campaign.name}</CardDescription>
          </CardHeader>
          {campaign.landingDescription ? (
            <CardContent className="text-sm">{campaign.landingDescription}</CardContent>
          ) : null}
        </Card>
      )}
    </div>
  );
}
