'use client';

import { Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export interface PickOption {
  value: string;
  label: string;
  hint?: string;
}

/**
 * Pick one record by searching for it (products, customers). The chosen id is submitted in a
 * hidden input named `name`; `search` must be a stable function (a Server Action or module-level).
 */
export function SearchPick({
  id,
  name,
  search,
  initial,
  placeholder,
  emptyText = 'Nothing found.',
  invalid,
  onChange,
}: {
  id: string;
  name: string;
  search: (q: string) => Promise<PickOption[]>;
  initial?: PickOption | null;
  placeholder?: string;
  emptyText?: string;
  invalid?: boolean;
  onChange?: (option: PickOption | null) => void;
}) {
  const [selected, setSelected] = useState<PickOption | null>(initial ?? null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  // Results and the query they answer; searching while they do not match the current query.
  const [found, setFound] = useState<{ query: string | null; results: PickOption[] }>({
    query: null,
    results: [],
  });

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const results = await search(query);
        if (!cancelled) setFound({ query, results });
      } catch {
        if (!cancelled) setFound({ query, results: [] });
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query, search]);

  const choose = (option: PickOption | null) => {
    setSelected(option);
    onChange?.(option);
    setOpen(option === null);
    setQuery('');
  };
  const loading = open && found.query !== query;

  return (
    <div className="flex flex-col gap-2">
      <input type="hidden" name={name} value={selected?.value ?? ''} />
      {selected ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2">
          <div className="min-w-0">
            <div className="truncate text-sm font-medium">{selected.label}</div>
            {selected.hint ? (
              <div className="truncate text-xs text-muted-foreground">{selected.hint}</div>
            ) : null}
          </div>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={`Change ${selected.label}`}
            onClick={() => choose(null)}
          >
            <X />
          </Button>
        </div>
      ) : (
        <>
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              id={id}
              className="pl-8"
              role="combobox"
              aria-expanded={open}
              aria-controls={`${id}-results`}
              aria-autocomplete="list"
              aria-invalid={invalid}
              autoComplete="off"
              value={query}
              placeholder={placeholder}
              onFocus={() => setOpen(true)}
              onChange={(event) => {
                setQuery(event.target.value);
                setOpen(true);
              }}
            />
          </div>
          {open ? (
            <ul
              id={`${id}-results`}
              role="listbox"
              aria-label="Search results"
              className="max-h-56 divide-y overflow-y-auto rounded-lg border"
            >
              {found.results.length === 0 ? (
                <li className="px-3 py-2 text-sm text-muted-foreground">
                  {loading ? 'Searching...' : emptyText}
                </li>
              ) : (
                found.results.map((option) => (
                  <li key={option.value} role="option" aria-selected={false}>
                    <button
                      type="button"
                      className="flex w-full flex-col px-3 py-2 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                      onClick={() => choose(option)}
                    >
                      <span className="text-sm font-medium">{option.label}</span>
                      {option.hint ? (
                        <span className="text-xs text-muted-foreground">{option.hint}</span>
                      ) : null}
                    </button>
                  </li>
                ))
              )}
            </ul>
          ) : null}
        </>
      )}
    </div>
  );
}
