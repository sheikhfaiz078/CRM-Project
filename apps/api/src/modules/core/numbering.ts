import { Injectable } from '@nestjs/common';
import type { DocumentSeries } from '@crm/db';
import type { Tx } from '../../prisma/tenant-db.service';

/**
 * Financial year label for a date. India (start month 4): 2026-11-27 → "2026-27",
 * 2027-02-01 → "2026-27". Calendar-year organisations (start month 1) get "2026".
 */
export function financialYear(day: string, fyStartMonth = 4): string {
  const [year, month] = day.split('-').map(Number);
  if (fyStartMonth === 1) {
    return String(year);
  }
  const startYear = month >= fyStartMonth ? year : year - 1;
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
}

/** "2026-27" → "26-27" (keeps GST invoice numbers within 16 characters). */
export function shortFinancialYear(fy: string): string {
  return fy.length === 7 ? `${fy.slice(2, 4)}-${fy.slice(5)}` : fy.slice(2);
}

/** FY series: "INV/26-27/0001". Continuous series: "LD-000001". */
export function formatDocumentNumber(prefix: string, period: string, value: number): string {
  if (period === 'all') {
    return `${prefix}-${String(value).padStart(6, '0')}`;
  }
  return `${prefix}/${shortFinancialYear(period)}/${String(value).padStart(4, '0')}`;
}

/**
 * Gapless document counters. The upsert takes a row lock on the counter that is held until the
 * surrounding transaction commits, so concurrent issues are serialised and a rolled-back issue
 * gives its number back. Uniqueness is additionally enforced by unique indexes on every document.
 */
@Injectable()
export class NumberingService {
  async next(tx: Tx, organizationId: string, series: DocumentSeries, period: string): Promise<number> {
    const rows = await tx.$queryRaw<{ value: number }[]>`
      INSERT INTO number_sequences (id, organization_id, series, period, next_value, updated_at)
      VALUES (gen_random_uuid(), ${organizationId}::uuid, ${series}::"DocumentSeries", ${period}, 2, now())
      ON CONFLICT (organization_id, series, period)
      DO UPDATE SET next_value = number_sequences.next_value + 1, updated_at = now()
      RETURNING next_value - 1 AS value`;
    return Number(rows[0].value);
  }
}
