import { z } from 'zod';

export const pagination = {
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
};

export interface SortField {
  field: string;
  direction: 'asc' | 'desc';
}

/**
 * `?sort=-createdAt,name` → [{ createdAt: 'desc' }, { name: 'asc' }].
 * Only the listed fields are accepted, so clients cannot sort on arbitrary or hidden columns.
 */
export function sortParam(allowed: readonly string[], defaultSort: string) {
  return z
    .string()
    .default(defaultSort)
    .transform((value, ctx) => {
      const fields: SortField[] = [];
      for (const raw of value
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean)) {
        const direction = raw.startsWith('-') ? 'desc' : 'asc';
        const field = raw.replace(/^[-+]/, '');
        if (!allowed.includes(field)) {
          ctx.addIssue({
            code: 'custom',
            message: `cannot sort by "${field}"; allowed: ${allowed.join(', ')}`,
          });
          return z.NEVER;
        }
        fields.push({ field, direction });
      }
      return fields;
    });
}

/** Prisma orderBy with `id` as a stable tie-breaker. */
export function toOrderBy(sort: SortField[]): Record<string, 'asc' | 'desc'>[] {
  return [...sort.map((item) => ({ [item.field]: item.direction })), { id: 'desc' as const }];
}

export interface Page<T> {
  data: T[];
  meta: { page: number; pageSize: number; total: number; totalPages: number };
}

export function pageArgs(query: { page: number; pageSize: number }) {
  return { skip: (query.page - 1) * query.pageSize, take: query.pageSize };
}

export function toPage<T>(data: T[], total: number, query: { page: number; pageSize: number }): Page<T> {
  return {
    data,
    meta: {
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    },
  };
}
