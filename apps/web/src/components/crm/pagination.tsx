import { ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';

/** Previous / next links that keep the current filters. */
export function Pagination({
  basePath,
  params,
  meta,
}: {
  basePath: string;
  params: Record<string, string | undefined>;
  meta: { page: number; totalPages: number; total: number; pageSize: number };
}) {
  const href = (page: number) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value && key !== 'page') search.set(key, value);
    }
    if (page > 1) search.set('page', String(page));
    const query = search.toString();
    return query ? `${basePath}?${query}` : basePath;
  };
  const from = meta.total === 0 ? 0 : (meta.page - 1) * meta.pageSize + 1;
  const to = Math.min(meta.page * meta.pageSize, meta.total);
  return (
    <nav
      aria-label="Pagination"
      className="flex items-center justify-between gap-2 text-sm text-muted-foreground"
    >
      <span>
        Showing {from} to {to} of {meta.total}
      </span>
      <div className="flex gap-2">
        {meta.page > 1 ? (
          <Button asChild variant="outline" size="sm">
            <Link href={href(meta.page - 1)}>
              <ChevronLeft data-icon="inline-start" />
              Previous
            </Link>
          </Button>
        ) : null}
        {meta.page < meta.totalPages ? (
          <Button asChild variant="outline" size="sm">
            <Link href={href(meta.page + 1)}>
              Next
              <ChevronRight data-icon="inline-end" />
            </Link>
          </Button>
        ) : null}
      </div>
    </nav>
  );
}
