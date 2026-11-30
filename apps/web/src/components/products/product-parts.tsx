'use client';

import { ArrowDown, ArrowUp, FileText, LoaderCircle, Plus, Star, Trash2, Upload } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import { Field, FormMessage, SubmitButton, useActionForm } from '@/components/crm/form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { idle, type ActionState } from '@/lib/action-state';
import { formatBytes, type ProductFile, type Specification } from '@/lib/billing';
import {
  deleteProduct,
  deleteProductFile,
  saveSpecifications,
  setProductActive,
  updateProductFile,
  uploadProductFile,
} from '@/app/(dashboard)/products/actions';

/** Runs a Server Action outside a form and keeps its result for display. */
function useAction() {
  const [state, setState] = useState<ActionState>(idle);
  const [pending, startTransition] = useTransition();
  const run = (work: () => Promise<ActionState>) =>
    startTransition(async () => {
      setState(await work());
    });
  return { state, pending, run };
}

interface SpecRow {
  key: number;
  attribute: string;
  value: string;
  unit: string;
}

/** Technical specifications as an editable, ordered list. */
export function SpecificationsEditor({
  productId,
  initial,
  canManage,
}: {
  productId: string;
  initial: Specification[];
  canManage: boolean;
}) {
  const [rows, setRows] = useState<SpecRow[]>(
    initial.map((spec, index) => ({
      key: index,
      attribute: spec.attribute,
      value: spec.value,
      unit: spec.unit ?? '',
    })),
  );
  const [nextKey, setNextKey] = useState(initial.length);
  const { state, pending, run } = useAction();

  if (!canManage) {
    return initial.length === 0 ? (
      <p className="text-sm text-muted-foreground">No specifications yet.</p>
    ) : (
      <dl className="grid gap-2 sm:grid-cols-2">
        {initial.map((spec) => (
          <div key={spec.id} className="flex justify-between gap-4 rounded-md border px-3 py-2 text-sm">
            <dt className="text-muted-foreground">{spec.attribute}</dt>
            <dd className="font-medium">
              {spec.value}
              {spec.unit ? ` ${spec.unit}` : ''}
            </dd>
          </div>
        ))}
      </dl>
    );
  }

  const update = (key: number, change: Partial<SpecRow>) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...change } : row)));
  const move = (index: number, delta: number) =>
    setRows((current) => {
      const next = [...current];
      const [row] = next.splice(index, 1);
      next.splice(index + delta, 0, row);
      return next;
    });
  const filled = rows.filter((row) => row.attribute.trim() && row.value.trim());

  return (
    <div className="flex flex-col gap-3">
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">No specifications yet.</p> : null}
      {rows.map((row, index) => (
        <div key={row.key} className="grid grid-cols-[1fr_1fr_7rem_auto] items-center gap-2">
          <Input
            aria-label={`Specification ${index + 1} name`}
            placeholder="Flywheel weight"
            value={row.attribute}
            maxLength={100}
            onChange={(event) => update(row.key, { attribute: event.target.value })}
          />
          <Input
            aria-label={`Specification ${index + 1} value`}
            placeholder="22"
            value={row.value}
            maxLength={500}
            onChange={(event) => update(row.key, { value: event.target.value })}
          />
          <Input
            aria-label={`Specification ${index + 1} unit`}
            placeholder="kg"
            value={row.unit}
            maxLength={30}
            onChange={(event) => update(row.key, { unit: event.target.value })}
          />
          <div className="flex gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={index === 0}
              onClick={() => move(index, -1)}
              aria-label="Move up"
            >
              <ArrowUp />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={index === rows.length - 1}
              onClick={() => move(index, 1)}
              aria-label="Move down"
            >
              <ArrowDown />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setRows((current) => current.filter((r) => r.key !== row.key))}
              aria-label="Remove specification"
            >
              <Trash2 />
            </Button>
          </div>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setRows((current) => [...current, { key: nextKey, attribute: '', value: '', unit: '' }]);
            setNextKey(nextKey + 1);
          }}
        >
          <Plus data-icon="inline-start" />
          Add specification
        </Button>
        <Button
          type="button"
          disabled={pending}
          onClick={() => run(() => saveSpecifications(productId, filled))}
        >
          {pending ? <LoaderCircle className="animate-spin" data-icon="inline-start" /> : null}
          Save specifications
        </Button>
      </div>
      <FormMessage state={state} />
    </div>
  );
}

/** Upload form for product images or documents. */
function UploadForm({ productId, kind }: { productId: string; kind: 'image' | 'document' }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [state, onSubmit, pending] = useActionForm(async (previous: ActionState, form: FormData) => {
    const result = await uploadProductFile(productId, previous, form);
    // Clear the chosen file after a successful upload so it is not sent twice.
    if (result.ok) formRef.current?.reset();
    return result;
  });
  const errors = state.fieldErrors ?? {};
  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      className="grid gap-3 rounded-lg border border-dashed p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
    >
      <input type="hidden" name="kind" value={kind} />
      <Field
        label={kind === 'image' ? 'Image' : 'PDF document'}
        htmlFor={`${kind}-file`}
        error={errors.file}
        hint={kind === 'image' ? 'JPEG, PNG or WebP, up to 5 MB' : 'PDF, up to 15 MB'}
      >
        <Input
          id={`${kind}-file`}
          name="file"
          type="file"
          required
          accept={kind === 'image' ? 'image/jpeg,image/png,image/webp' : 'application/pdf'}
        />
      </Field>
      <Field label="Title" htmlFor={`${kind}-title`} error={errors.title} hint="Optional">
        <Input
          id={`${kind}-title`}
          name="title"
          maxLength={200}
          placeholder={kind === 'image' ? 'Front view' : 'Brochure 2026'}
        />
      </Field>
      <SubmitButton pending={pending}>
        <Upload data-icon="inline-start" />
        Upload
      </SubmitButton>
      <div className="sm:col-span-3">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

/** Product images (first one is the main image) or PDF documents. */
export function ProductFilesPanel({
  productId,
  kind,
  files,
  canManage,
}: {
  productId: string;
  kind: 'image' | 'document';
  files: ProductFile[];
  canManage: boolean;
}) {
  const { state, pending, run } = useAction();
  const url = (file: ProductFile) => `/products/${productId}/files/${file.id}`;

  return (
    <div className="flex flex-col gap-4">
      {canManage ? <UploadForm productId={productId} kind={kind} /> : null}
      {files.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {kind === 'image'
            ? 'No images yet. The first image is used in lists and on quotations.'
            : 'No documents yet.'}
        </p>
      ) : kind === 'image' ? (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {files.map((file, index) => (
            <li key={file.id} className="flex flex-col gap-2 rounded-lg border p-2">
              <a
                href={url(file)}
                target="_blank"
                rel="noreferrer"
                className="block overflow-hidden rounded-md bg-muted"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- authenticated image proxy */}
                <img
                  src={url(file)}
                  alt={file.title ?? file.file.fileName}
                  className="aspect-square w-full object-cover"
                />
              </a>
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="truncate" title={file.title ?? file.file.fileName}>
                  {file.title ?? file.file.fileName}
                </span>
                {index === 0 ? <Badge>Main</Badge> : null}
              </div>
              {canManage ? (
                <div className="flex gap-1">
                  {index > 0 ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={pending}
                      onClick={() => run(() => updateProductFile(productId, file.id, { sortOrder: 0 }))}
                    >
                      <Star data-icon="inline-start" />
                      Make main
                    </Button>
                  ) : null}
                  <DeleteFileButton
                    name={file.title ?? file.file.fileName}
                    onConfirm={() => run(() => deleteProductFile(productId, file.id))}
                  />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <ul className="divide-y rounded-lg border">
          {files.map((file) => (
            <li key={file.id} className="flex items-center gap-3 px-4 py-3">
              <FileText className="size-5 shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0 flex-1">
                <a
                  href={url(file)}
                  target="_blank"
                  rel="noreferrer"
                  className="block truncate font-medium text-primary hover:underline"
                >
                  {file.title ?? file.file.fileName}
                </a>
                <div className="text-xs text-muted-foreground">
                  {file.file.fileName} · {formatBytes(file.file.byteSize)}
                </div>
              </div>
              <Button asChild size="sm" variant="outline">
                <a href={`${url(file)}?download=1`}>Download</a>
              </Button>
              {canManage ? (
                <DeleteFileButton
                  name={file.title ?? file.file.fileName}
                  onConfirm={() => run(() => deleteProductFile(productId, file.id))}
                />
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <FormMessage state={state} />
    </div>
  );
}

function DeleteFileButton({ name, onConfirm }: { name: string; onConfirm: () => void }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost" aria-label={`Delete ${name}`}>
          <Trash2 />
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete this file?</DialogTitle>
          <DialogDescription>
            {name} will be removed from the product. This cannot be undone.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Keep</Button>
          </DialogClose>
          <DialogClose asChild>
            <Button variant="destructive" onClick={onConfirm}>
              Delete
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Activate, deactivate or delete a product. */
export function ProductStatusActions({ productId, isActive }: { productId: string; isActive: boolean }) {
  const { state, pending, run } = useAction();
  const router = useRouter();
  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex gap-2">
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => run(() => setProductActive(productId, !isActive))}
        >
          {pending ? <LoaderCircle className="animate-spin" data-icon="inline-start" /> : null}
          {isActive ? 'Deactivate' : 'Activate'}
        </Button>
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="ghost">
              <Trash2 data-icon="inline-start" />
              Delete
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Delete this product?</DialogTitle>
              <DialogDescription>
                It disappears from the catalogue. Quotations and invoices that already list it keep their own
                copy. Deactivate it instead if you may sell it again.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="outline">Keep product</Button>
              </DialogClose>
              <Button
                variant="destructive"
                disabled={pending}
                onClick={() =>
                  run(async () => {
                    const result = await deleteProduct(productId);
                    router.refresh();
                    return result;
                  })
                }
              >
                Delete product
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
      {state.ok === false ? <FormMessage state={state} /> : null}
    </div>
  );
}
