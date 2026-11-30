/**
 * Ranked horizontal bars for one series (no legend needed: the card title names it). Every
 * value is written next to its label, so there is nothing to hover for.
 */
export function BarList({
  rows,
  emptyMessage,
}: {
  rows: { label: string; value: number }[];
  emptyMessage: string;
}) {
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  const max = Math.max(0, ...rows.map((row) => row.value));
  if (total === 0) {
    return <p className="py-6 text-center text-sm text-muted-foreground">{emptyMessage}</p>;
  }
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((row) => (
        <li key={row.label} className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate">{row.label}</span>
            <span className="shrink-0 tabular-nums">
              <span className="font-medium">{row.value.toLocaleString('en-IN')}</span>
              <span className="ml-1.5 text-xs text-muted-foreground">
                {Math.round((row.value / total) * 100)}%
              </span>
            </span>
          </div>
          <div aria-hidden className="h-2 w-full rounded-full bg-muted">
            <div
              className="h-full rounded-r-[--spacing(1)] rounded-l-full bg-chart-1"
              style={{ width: `${(row.value / max) * 100}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
