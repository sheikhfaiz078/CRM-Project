import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { DocumentItem, DocumentTotals, SupplyType } from '@/lib/billing';
import { formatMoney, formatQuantity, stateName } from '@/lib/format';
import { isZero } from '@/lib/money';

/** Read-only lines and totals of a quotation, proforma or tax invoice. */
export function DocumentLines({
  items,
  totals,
  supplyType,
  placeOfSupplyState,
  extraTotals,
}: {
  items: DocumentItem[];
  totals: DocumentTotals;
  supplyType: SupplyType;
  placeOfSupplyState: string;
  extraTotals?: ReactNode;
}) {
  const intra = supplyType === 'intra';
  const rows: [string, string][] = [['Subtotal', totals.subtotal]];
  if (!isZero(totals.discountTotal)) rows.push(['Discount', `-${totals.discountTotal}`]);
  if (!isZero(totals.chargesTotal)) rows.push(['Charges', totals.chargesTotal]);
  rows.push(['Taxable value', totals.taxableTotal]);
  if (intra) rows.push(['CGST', totals.cgstTotal], ['SGST', totals.sgstTotal]);
  else rows.push(['IGST', totals.igstTotal]);
  if (!isZero(totals.cessTotal)) rows.push(['Cess', totals.cessTotal]);
  if (!isZero(totals.roundOff)) rows.push(['Round off', totals.roundOff]);

  return (
    <Card className="gap-0 py-0">
      <CardHeader className="border-b py-4">
        <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base">
          Items
          <span className="text-sm font-normal text-muted-foreground">
            Place of supply {placeOfSupplyState} {stateName(placeOfSupplyState)} ·{' '}
            {intra ? 'CGST and SGST' : 'IGST'}
          </span>
        </CardTitle>
      </CardHeader>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-8">#</TableHead>
            <TableHead>Description</TableHead>
            <TableHead>HSN/SAC</TableHead>
            <TableHead className="text-right">Qty</TableHead>
            <TableHead className="text-right">Price</TableHead>
            <TableHead className="text-right">Discount</TableHead>
            <TableHead className="text-right">Taxable</TableHead>
            <TableHead className="text-right">GST</TableHead>
            <TableHead className="text-right">Amount</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => (
            <TableRow
              key={item.id}
              className={item.itemType === 'optional' ? 'text-muted-foreground' : undefined}
            >
              <TableCell className="tabular-nums">{item.lineNo}</TableCell>
              <TableCell className="max-w-72 whitespace-normal">
                <span className="font-medium">{item.description}</span>
                {item.itemType === 'charge' ? (
                  <Badge variant="outline" className="ml-2">
                    Charge
                  </Badge>
                ) : null}
                {item.itemType === 'optional' ? (
                  <Badge variant="secondary" className="ml-2">
                    Optional, not in total
                  </Badge>
                ) : null}
              </TableCell>
              <TableCell className="tabular-nums">{item.hsnCode ?? ''}</TableCell>
              <TableCell className="text-right tabular-nums">
                {formatQuantity(item.quantity)} {item.unit}
              </TableCell>
              <TableCell className="text-right tabular-nums">{formatMoney(item.unitPrice)}</TableCell>
              <TableCell className="text-right tabular-nums">
                {!isZero(item.discountAmount) ? formatMoney(item.discountAmount) : ''}
              </TableCell>
              <TableCell className="text-right tabular-nums">{formatMoney(item.taxableValue)}</TableCell>
              <TableCell className="text-right tabular-nums">
                <div className="text-xs text-muted-foreground">{formatQuantity(item.gstRate)}%</div>
                {formatMoney(intra ? addTwo(item.cgst, item.sgst) : item.igst)}
              </TableCell>
              <TableCell className="text-right font-medium tabular-nums">
                {formatMoney(item.lineTotal)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <CardContent className="flex justify-end border-t py-4">
        <dl className="grid w-full max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-sm tabular-nums">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-right">{formatMoney(value)}</dd>
            </div>
          ))}
          <dt className="border-t pt-2 text-base font-semibold">Total</dt>
          <dd className="border-t pt-2 text-right text-base font-semibold">
            {formatMoney(totals.grandTotal)}
          </dd>
          {extraTotals}
        </dl>
      </CardContent>
    </Card>
  );
}

/** "9.00" + "9.00" exactly, in paise. */
function addTwo(a: string, b: string): string {
  const paise = (value: string) => {
    const [whole, fraction = ''] = value.split('.');
    return BigInt(whole + fraction.padEnd(2, '0').slice(0, 2));
  };
  const sum = paise(a) + paise(b);
  return `${sum / 100n}.${(sum % 100n).toString().padStart(2, '0')}`;
}

/** A label and value pair in a details card. */
export function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

const TONES: Record<string, 'default' | 'secondary' | 'outline' | 'destructive'> = {
  draft: 'outline',
  sent: 'default',
  issued: 'default',
  accepted: 'default',
  converted: 'secondary',
  paid: 'secondary',
  partial: 'outline',
  unpaid: 'outline',
  revised: 'secondary',
  expired: 'secondary',
  rejected: 'destructive',
  cancelled: 'destructive',
};

export function StatusBadge({ status, label }: { status: string; label: string }) {
  return <Badge variant={TONES[status] ?? 'outline'}>{label}</Badge>;
}
