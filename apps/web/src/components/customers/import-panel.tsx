'use client';

import { CircleAlert, CircleCheck, FileUp } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState, startTransition, useActionState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { idle, type ActionState } from '@/lib/action-state';
import type { ImportResult } from '@/app/(dashboard)/customers/actions';

type ImportAction = (
  previous: ActionState,
  form: FormData,
) => Promise<ActionState & { result?: ImportResult }>;

const STATUS_TEXT: Record<ImportResult['rows'][number]['status'], string> = {
  valid: 'Ready',
  imported: 'Imported',
  duplicate: 'Duplicate',
  invalid: 'Needs fixing',
};

/** Choose a CSV file, check it (nothing saved), then import the valid rows. */
export function ImportPanel({ action }: { action: ImportAction }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [state, dispatch, pending] = useActionState<ActionState & { result?: ImportResult }, FormData>(
    action,
    idle,
  );
  const result = state.result;

  const submit = (mode: 'preview' | 'import') => {
    const file = fileRef.current?.files?.[0];
    const data = new FormData();
    if (file) data.set('file', file);
    data.set('mode', mode);
    startTransition(() => dispatch(data));
  };

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="font-bold">1. Choose the file</CardTitle>
          <CardDescription>
            CSV with a header row. Columns: Name (required), Company, Type, Contact person, Mobile, WhatsApp,
            Email, GSTIN, PAN, State, Address, Address line 2, City, PIN code, Notes. Save from Excel as CSV
            UTF-8.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex flex-1 flex-col gap-1.5">
            <Label htmlFor="file">CSV file (at most 2,000 customers, 2 MB)</Label>
            <Input
              ref={fileRef}
              id="file"
              type="file"
              accept=".csv,text/csv"
              onChange={(event) => setFileName(event.target.files?.[0]?.name ?? null)}
            />
          </div>
          <Button type="button" disabled={!fileName || pending} onClick={() => submit('preview')}>
            <FileUp data-icon="inline-start" />
            Check file
          </Button>
        </CardContent>
      </Card>

      {state.ok === false ? (
        <p
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-destructive/40 bg-card px-4 py-3 text-sm"
        >
          <CircleAlert className="size-4 shrink-0 text-destructive" aria-hidden />
          {state.message}
        </p>
      ) : null}

      {result ? (
        <Card>
          <CardHeader>
            <CardTitle className="font-bold">
              {result.mode === 'preview' ? '2. Check the result' : 'Import finished'}
            </CardTitle>
            <CardDescription>
              {result.mode === 'preview'
                ? `${result.valid} of ${result.total} rows can be imported. Duplicates and rows with errors are never imported. Nothing has been saved yet.`
                : `${result.imported} imported. ${result.duplicates} duplicates and ${result.invalid} rows with errors were left out.`}
              {result.unknownColumns.length ? ` Ignored columns: ${result.unknownColumns.join(', ')}.` : ''}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-2 text-sm">
              <Badge variant="outline">
                {result.mode === 'preview' ? `${result.valid} ready` : `${result.imported} imported`}
              </Badge>
              <Badge variant="outline">{result.duplicates} duplicates</Badge>
              <Badge variant="outline">{result.invalid} need fixing</Badge>
            </div>
            <div className="max-h-96 overflow-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Line</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Result</TableHead>
                    <TableHead>Details</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.rows.map((row) => (
                    <TableRow key={row.line}>
                      <TableCell className="tabular-nums">{row.line}</TableCell>
                      <TableCell>{row.name}</TableCell>
                      <TableCell>
                        <span className="inline-flex items-center gap-1">
                          {row.status === 'valid' || row.status === 'imported' ? (
                            <CircleCheck className="size-4 text-success" aria-hidden />
                          ) : (
                            <CircleAlert className="size-4 text-warning" aria-hidden />
                          )}
                          {STATUS_TEXT[row.status]}
                        </span>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {row.customerNumber ?? row.messages.join('; ')}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {result.mode === 'preview' ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  disabled={result.valid === 0 || pending}
                  onClick={() => submit('import')}
                >
                  Import {result.valid} {result.valid === 1 ? 'customer' : 'customers'}
                </Button>
                <Button type="button" variant="ghost" onClick={() => submit('preview')} disabled={pending}>
                  Check again
                </Button>
              </div>
            ) : (
              <Button asChild className="w-fit">
                <Link href="/customers">Go to customers</Link>
              </Button>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
