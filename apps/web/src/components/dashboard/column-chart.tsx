'use client';

import { cn } from 'cn';
import { useState } from 'react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatCompactMoney, niceTicks } from '@/lib/chart-scale';

/** Series colours in fixed order (never cycled): the first series is always chart-1. */
const SERIES_COLOURS = ['bg-chart-1', 'bg-chart-2'] as const;

export interface ChartSeries {
  label: string;
  /** Total over all columns, already formatted (shown in the legend). */
  total: string;
}

export interface ChartColumn {
  shortLabel: string;
  label: string;
  /** One value per series, in series order; `display` is the exact formatted value. */
  values: { value: number; display: string }[];
}

/**
 * Grouped column chart (one or two series) with a legend, a hover and keyboard tooltip and a
 * table view. Bars are at most 24px wide with rounded tops; values come from the API, and the
 * tooltip and table show them exactly (the axis is rounded).
 */
export function ColumnChart({
  series,
  columns,
  unit,
  label,
  emptyMessage,
}: {
  series: ChartSeries[];
  columns: ChartColumn[];
  unit: 'money' | 'count';
  label: string;
  emptyMessage: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const shown = series.slice(0, SERIES_COLOURS.length);
  const max = Math.max(0, ...columns.flatMap((column) => column.values.map((entry) => entry.value)));

  if (max === 0) {
    return (
      <div className="flex h-56 items-center justify-center rounded-lg border border-dashed px-6 text-center text-sm text-muted-foreground">
        {emptyMessage}
      </div>
    );
  }

  const ticks = niceTicks(max, unit === 'count');
  const top = ticks.at(-1) ?? max;
  const tickLabel = (value: number) =>
    unit === 'money' ? formatCompactMoney(value) : value.toLocaleString('en-IN');
  const count = columns.length;

  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm" aria-label="Legend">
        {shown.map((entry, index) => (
          <li key={entry.label} className="flex items-center gap-2">
            <span aria-hidden className={cn('size-2.5 shrink-0 rounded-xs', SERIES_COLOURS[index])} />
            <span className="text-muted-foreground">{entry.label}</span>
            <span className="font-medium tabular-nums">{entry.total}</span>
          </li>
        ))}
      </ul>

      <div className="grid grid-cols-[auto_1fr] gap-x-2">
        {/* y axis */}
        <div aria-hidden className="relative h-48 w-11 text-right text-xs text-muted-foreground sm:h-56">
          {ticks.map((tick) => (
            <span
              key={tick}
              className="absolute right-0 translate-y-1/2 tabular-nums"
              style={{ bottom: `${(tick / top) * 100}%` }}
            >
              {tickLabel(tick)}
            </span>
          ))}
        </div>

        {/* plot */}
        <div
          role="group"
          aria-label={label}
          className="relative h-48 sm:h-56"
          onMouseLeave={() => setActive(null)}
        >
          {ticks.map((tick) => (
            <div
              key={tick}
              aria-hidden
              className={cn('absolute inset-x-0 border-t', tick === 0 ? 'border-border' : 'border-border/50')}
              style={{ bottom: `${(tick / top) * 100}%` }}
            />
          ))}
          <div className="absolute inset-0 flex">
            {columns.map((column, index) => (
              <div
                key={column.label}
                tabIndex={0}
                role="img"
                aria-label={`${column.label}: ${shown
                  .map((entry, seriesIndex) => `${entry.label} ${column.values[seriesIndex]?.display}`)
                  .join(', ')}`}
                onMouseEnter={() => setActive(index)}
                onFocus={() => setActive(index)}
                onBlur={() => setActive(null)}
                onClick={() => setActive(index)}
                className={cn(
                  'flex h-full min-w-0 flex-1 items-end justify-center gap-0.5 rounded-t-md px-1 outline-none sm:px-2',
                  'focus-visible:ring-2 focus-visible:ring-ring/50',
                  active === index && 'bg-muted/60',
                )}
              >
                {shown.map((entry, seriesIndex) => {
                  const value = column.values[seriesIndex]?.value ?? 0;
                  return (
                    <div
                      key={entry.label}
                      aria-hidden
                      className={cn('w-full max-w-6 rounded-t-[--spacing(1)]', SERIES_COLOURS[seriesIndex])}
                      style={{
                        height: value > 0 ? `max(calc(var(--spacing) / 2), ${(value / top) * 100}%)` : 0,
                      }}
                    />
                  );
                })}
              </div>
            ))}
          </div>

          {active !== null && columns[active] ? (
            <div
              aria-hidden
              className="pointer-events-none absolute bottom-full z-10 mb-2 w-max max-w-56 rounded-lg border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md"
              style={
                active < count / 2
                  ? { left: `${(active / count) * 100}%` }
                  : { right: `${((count - active - 1) / count) * 100}%` }
              }
            >
              <p className="mb-1 font-medium">{columns[active].label}</p>
              {shown.map((entry, seriesIndex) => (
                <p key={entry.label} className="flex items-center gap-2">
                  <span
                    aria-hidden
                    className={cn('size-2 shrink-0 rounded-xs', SERIES_COLOURS[seriesIndex])}
                  />
                  <span className="text-muted-foreground">{entry.label}</span>
                  <span className="ml-auto pl-3 font-medium tabular-nums">
                    {columns[active].values[seriesIndex]?.display}
                  </span>
                </p>
              ))}
            </div>
          ) : null}
        </div>

        {/* x axis */}
        <div aria-hidden />
        <div aria-hidden className="mt-1.5 flex text-xs text-muted-foreground">
          {columns.map((column) => (
            <span key={column.label} className="min-w-0 flex-1 truncate text-center">
              {column.shortLabel}
            </span>
          ))}
        </div>
      </div>

      <details className="group text-sm">
        <summary className="w-fit cursor-pointer text-muted-foreground hover:text-foreground">
          Show as table
        </summary>
        <Table className="mt-2">
          <TableHeader>
            <TableRow>
              <TableHead>Month</TableHead>
              {shown.map((entry) => (
                <TableHead key={entry.label} className="text-right">
                  {entry.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {columns.map((column) => (
              <TableRow key={column.label}>
                <TableCell>{column.label}</TableCell>
                {shown.map((entry, seriesIndex) => (
                  <TableCell key={entry.label} className="text-right tabular-nums">
                    {column.values[seriesIndex]?.display}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </details>
    </div>
  );
}
