'use client';

import { Check, Copy, Download, ExternalLink, Package, UserRound } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import type { QrCode } from '@/lib/types';

const MODE_LABELS: Record<QrCode['assignmentMode'], string> = {
  round_robin: 'Round-robin',
  fixed: 'Fixed executive',
  manual: 'Manager assigns',
};

export function QrCodeCard({
  code,
  campaignName,
  canManage,
  toggleAction,
}: {
  code: QrCode;
  campaignName: string;
  canManage: boolean;
  toggleAction: () => Promise<void>;
}) {
  const [copied, setCopied] = useState(false);
  const fileName = `${campaignName}-${code.label}`;
  const copy = async () => {
    await navigator.clipboard.writeText(code.publicUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <Card className={code.isActive ? undefined : 'opacity-70'}>
      <CardHeader>
        <CardTitle className="flex items-start justify-between gap-2 text-base">
          <span className="min-w-0 break-words">{code.label}</span>
          <Badge variant={code.isActive ? 'secondary' : 'outline'}>
            {code.isActive ? 'Active' : 'Inactive'}
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="mx-auto w-48 rounded-lg border bg-white p-2">
          {/* eslint-disable-next-line @next/next/no-img-element -- served by our own route with auth */}
          <img
            src={`/qr-codes/${code.id}/image?format=svg`}
            alt={`QR code for ${code.label}`}
            className="aspect-square w-full"
          />
        </div>
        <div className="flex items-center gap-1 rounded-md border bg-muted/40 px-2 py-1">
          <span className="min-w-0 flex-1 truncate font-mono text-xs" title={code.publicUrl}>
            {code.publicUrl}
          </span>
          <Button type="button" variant="ghost" size="icon-xs" onClick={copy} aria-label="Copy link">
            {copied ? <Check /> : <Copy />}
          </Button>
        </div>
        <dl className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-md bg-muted/50 p-2">
            <dt className="text-xs text-muted-foreground">Scans</dt>
            <dd className="text-lg font-semibold tabular-nums">{code.scanCount}</dd>
          </div>
          <div className="rounded-md bg-muted/50 p-2">
            <dt className="text-xs text-muted-foreground">Enquiries</dt>
            <dd className="text-lg font-semibold tabular-nums">{code._count.submissions}</dd>
          </div>
          <div className="rounded-md bg-muted/50 p-2">
            <dt className="text-xs text-muted-foreground">Leads</dt>
            <dd className="text-lg font-semibold tabular-nums">{code._count.leads}</dd>
          </div>
        </dl>
        <div className="flex flex-col gap-1 text-sm text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <Package className="size-4" /> {code.product ? code.product.name : 'No specific product'}
          </span>
          <span className="flex items-center gap-1.5">
            <UserRound className="size-4" /> {MODE_LABELS[code.assignmentMode]}
            {code.fixedAssignee ? `: ${code.fixedAssignee.name}` : ''}
          </span>
        </div>
      </CardContent>
      <CardFooter className="flex flex-wrap gap-2">
        <Button asChild size="sm" variant="outline">
          <a href={`/qr-codes/${code.id}/image?format=png&download=1&name=${encodeURIComponent(fileName)}`}>
            <Download data-icon="inline-start" />
            PNG
          </a>
        </Button>
        <Button asChild size="sm" variant="outline">
          <a href={`/qr-codes/${code.id}/image?format=svg&download=1&name=${encodeURIComponent(fileName)}`}>
            <Download data-icon="inline-start" />
            SVG
          </a>
        </Button>
        <Button asChild size="sm" variant="ghost">
          <a href={`/q/${code.code}?preview=1`} target="_blank" rel="noreferrer">
            <ExternalLink data-icon="inline-start" />
            Preview
          </a>
        </Button>
        {canManage ? (
          <form action={toggleAction} className="ml-auto">
            <Button type="submit" size="sm" variant="ghost">
              {code.isActive ? 'Deactivate' : 'Activate'}
            </Button>
          </form>
        ) : null}
      </CardFooter>
    </Card>
  );
}
