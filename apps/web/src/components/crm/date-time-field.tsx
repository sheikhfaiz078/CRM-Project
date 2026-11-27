'use client';

import { useState } from 'react';
import { Input } from '@/components/ui/input';

function toLocalInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Tomorrow at 10:00 in the browser's time zone. */
export function defaultDue(): string {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  date.setHours(10, 0, 0, 0);
  return toLocalInput(date);
}

/**
 * Date and time picker in the user's own time zone. Submits `name` as an ISO 8601 instant, which the
 * API stores in UTC and shows in the organisation's time zone.
 */
export function DateTimeField({
  id,
  name,
  initial,
  invalid,
}: {
  id: string;
  name: string;
  initial?: string;
  invalid?: boolean;
}) {
  const [local, setLocal] = useState(() => initial ?? defaultDue());
  const iso = local ? new Date(local).toISOString() : '';
  return (
    <>
      <Input
        id={id}
        type="datetime-local"
        required
        value={local}
        onChange={(event) => setLocal(event.target.value)}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? `${id}-error` : undefined}
      />
      <input type="hidden" name={name} value={iso} />
    </>
  );
}
