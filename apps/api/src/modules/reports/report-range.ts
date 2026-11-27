import { z } from 'zod';
import { addDays, localDate, startOfLocalDay } from '../../common/dates';
import { badRequest } from '../../common/errors';
import { isoDate } from '../../common/schemas';

export const rangeQuery = {
  from: isoDate.optional().describe('Start date (inclusive); defaults to the first day of this month'),
  to: isoDate.optional().describe('End date (inclusive); defaults to today'),
};

export interface Range {
  from: string;
  to: string;
  /** Instants for timestamp columns, in the organisation time zone. */
  start: Date;
  end: Date;
}

/** Resolves a from/to date range in the organisation time zone (max 3 years). */
export function resolveRange(query: { from?: string; to?: string }, timezone: string): Range {
  const today = localDate(new Date(), timezone);
  const from = query.from ?? `${today.slice(0, 8)}01`;
  const to = query.to ?? today;
  if (from > to) {
    throw badRequest('VALIDATION_FAILED', 'The request is not valid', [
      { path: 'from', message: 'must be on or before "to"' },
    ]);
  }
  if (addDays(from, 366 * 3) < to) {
    throw badRequest('VALIDATION_FAILED', 'The request is not valid', [
      { path: 'to', message: 'the range cannot exceed 3 years' },
    ]);
  }
  return { from, to, start: startOfLocalDay(from, timezone), end: startOfLocalDay(addDays(to, 1), timezone) };
}

export const rangeSchema = z.object(rangeQuery);
