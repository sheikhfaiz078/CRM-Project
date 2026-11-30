'use client';

import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState, useTransition, type ReactNode } from 'react';
import { Field, FormMessage, FormSelect, SubmitButton, useActionForm } from '@/components/crm/form';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { idle, type ActionState } from '@/lib/action-state';
import type { AttributeDefinition } from '@/lib/billing';
import {
  createAttribute,
  createCategory,
  deleteAttribute,
  deleteCategory,
  updateAttribute,
  updateCategory,
} from '@/app/(dashboard)/products/actions';

type Action = (previous: ActionState, form: FormData) => Promise<ActionState>;

function FormDialog({
  title,
  description,
  trigger,
  action,
  submitLabel,
  children,
}: {
  title: string;
  description?: string;
  trigger: ReactNode;
  action: Action;
  submitLabel: string;
  children: (state: ActionState) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [state, onSubmit, pending] = useActionForm(async (previous: ActionState, form: FormData) => {
    const result = await action(previous, form);
    if (result.ok) setOpen(false);
    return result;
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          {children(state)}
          <FormMessage state={state.ok === false ? state : idle} />
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <SubmitButton pending={pending}>{submitLabel}</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ConfirmDelete({
  title,
  description,
  onConfirm,
}: {
  title: string;
  description: string;
  onConfirm: () => Promise<ActionState>;
}) {
  const [state, setState] = useState<ActionState>(idle);
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost" aria-label={title}>
          <Trash2 />
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <FormMessage state={state} />
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Keep</Button>
          </DialogClose>
          <Button
            variant="destructive"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const result = await onConfirm();
                setState(result);
                if (result.ok) setOpen(false);
              })
            }
          >
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface CategoryRow {
  id: string;
  name: string;
  path: string;
  parentId: string | null;
  depth: number;
  productCount: number;
}

function CategoryFields({
  state,
  categories,
  category,
  parentId,
}: {
  state: ActionState;
  categories: CategoryRow[];
  category?: CategoryRow;
  parentId?: string | null;
}) {
  const errors = state.fieldErrors ?? {};
  // A category cannot move under itself or one of its own subcategories.
  const blocked = new Set<string>();
  if (category) {
    blocked.add(category.id);
    for (const candidate of categories) {
      if (candidate.path.startsWith(`${category.path} / `)) blocked.add(candidate.id);
    }
  }
  return (
    <>
      <Field label="Name" htmlFor="category-name" required error={errors.name}>
        <Input id="category-name" name="name" required maxLength={120} defaultValue={category?.name} />
      </Field>
      <Field
        label="Parent category"
        htmlFor="category-parent"
        error={errors.parentId}
        hint="Leave empty for a top-level category"
      >
        <FormSelect
          id="category-parent"
          name="parentId"
          defaultValue={category?.parentId ?? parentId ?? 'none'}
          options={[
            { value: 'none', label: 'None (top level)' },
            ...categories.filter((c) => !blocked.has(c.id)).map((c) => ({ value: c.id, label: c.path })),
          ]}
        />
      </Field>
    </>
  );
}

/** Category tree with add, rename, move and delete. */
export function CategoryManager({
  categories,
  canManage,
}: {
  categories: CategoryRow[];
  canManage: boolean;
}) {
  return (
    <div className="flex flex-col gap-4">
      {canManage ? (
        <div>
          <FormDialog
            title="New category"
            trigger={
              <Button>
                <Plus data-icon="inline-start" />
                New category
              </Button>
            }
            action={createCategory}
            submitLabel="Add category"
          >
            {(state) => <CategoryFields state={state} categories={categories} />}
          </FormDialog>
        </div>
      ) : null}
      {categories.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No categories yet. Group products such as Cardio, Strength and Accessories.
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {categories.map((category) => (
            <li
              key={category.id}
              className="flex items-center gap-3 px-4 py-2.5"
              style={{ paddingLeft: `${1 + category.depth * 1.5}rem` }}
            >
              <div className="min-w-0 flex-1">
                <span className="font-medium">{category.name}</span>
                <span className="ml-2 text-sm text-muted-foreground">
                  {category.productCount} product{category.productCount === 1 ? '' : 's'}
                </span>
              </div>
              {canManage ? (
                <div className="flex gap-1">
                  <FormDialog
                    title="New subcategory"
                    description={`Inside ${category.path}`}
                    trigger={
                      <Button size="sm" variant="ghost">
                        <Plus data-icon="inline-start" />
                        Subcategory
                      </Button>
                    }
                    action={createCategory}
                    submitLabel="Add subcategory"
                  >
                    {(state) => (
                      <CategoryFields state={state} categories={categories} parentId={category.id} />
                    )}
                  </FormDialog>
                  <FormDialog
                    title="Edit category"
                    trigger={
                      <Button size="sm" variant="ghost" aria-label={`Edit ${category.name}`}>
                        <Pencil />
                      </Button>
                    }
                    action={updateCategory.bind(null, category.id)}
                    submitLabel="Save"
                  >
                    {(state) => <CategoryFields state={state} categories={categories} category={category} />}
                  </FormDialog>
                  <ConfirmDelete
                    title={`Delete ${category.name}?`}
                    description="Only empty categories can be deleted: move their products and subcategories first."
                    onConfirm={() => deleteCategory(category.id)}
                  />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const TYPE_LABELS: Record<AttributeDefinition['type'], string> = {
  text: 'Text',
  number: 'Number',
  select: 'Choice list',
  boolean: 'Yes or no',
};

function AttributeFields({ state, attribute }: { state: ActionState; attribute?: AttributeDefinition }) {
  const errors = state.fieldErrors ?? {};
  const [type, setType] = useState<string>(attribute?.type ?? 'text');
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Label" htmlFor="attr-label" required error={errors.label}>
        <Input
          id="attr-label"
          name="label"
          required
          maxLength={80}
          defaultValue={attribute?.label}
          placeholder="Warranty"
        />
      </Field>
      {attribute ? (
        <Field label="Key" htmlFor="attr-key" hint="Fixed once created">
          <Input id="attr-key" value={attribute.key} disabled readOnly />
        </Field>
      ) : (
        <Field
          label="Key"
          htmlFor="attr-key"
          required
          error={errors.key}
          hint="Lower case, e.g. warranty_months"
        >
          <Input
            id="attr-key"
            name="key"
            required
            maxLength={40}
            pattern="[a-z][a-z0-9_]*"
            placeholder="warranty_months"
          />
        </Field>
      )}
      <Field label="Type" htmlFor="attr-type" required error={errors.type}>
        {attribute ? (
          <Input id="attr-type" value={TYPE_LABELS[attribute.type]} disabled readOnly />
        ) : (
          <FormSelect
            id="attr-type"
            name="type"
            value={type}
            onValueChange={setType}
            options={Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label }))}
          />
        )}
      </Field>
      <Field label="Unit" htmlFor="attr-unit" error={errors.unit} hint="Optional, e.g. months">
        <Input id="attr-unit" name="unit" maxLength={30} defaultValue={attribute?.unit ?? ''} />
      </Field>
      {type === 'select' ? (
        <Field
          label="Choices"
          htmlFor="attr-options"
          required
          error={errors.options}
          hint="One per line"
          className="sm:col-span-2"
        >
          <Textarea id="attr-options" name="options" rows={4} defaultValue={attribute?.options.join('\n')} />
        </Field>
      ) : null}
      <Field label="Order" htmlFor="attr-order" error={errors.sortOrder}>
        <Input
          id="attr-order"
          name="sortOrder"
          type="number"
          min={0}
          max={10000}
          defaultValue={attribute?.sortOrder ?? 0}
        />
      </Field>
      <div className="flex items-center gap-3 self-end pb-2">
        <Checkbox id="attr-required" name="isRequired" defaultChecked={attribute?.isRequired ?? false} />
        <Label htmlFor="attr-required" className="font-normal">
          Required on every product
        </Label>
      </div>
    </div>
  );
}

/** Custom product attribute definitions. */
export function AttributeManager({
  attributes,
  canManage,
}: {
  attributes: AttributeDefinition[];
  canManage: boolean;
}) {
  return (
    <div className="flex flex-col gap-4">
      {canManage ? (
        <div>
          <FormDialog
            title="New attribute"
            description="Appears on every product form and as a filter (choice lists and yes or no)."
            trigger={
              <Button>
                <Plus data-icon="inline-start" />
                New attribute
              </Button>
            }
            action={createAttribute}
            submitLabel="Add attribute"
          >
            {(state) => <AttributeFields state={state} />}
          </FormDialog>
        </div>
      ) : null}
      {attributes.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No custom attributes yet. Add fields such as Warranty, Colour or Max user weight that every product
          should have.
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {attributes.map((attribute) => (
            <li key={attribute.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="font-medium">
                  {attribute.label}
                  {attribute.unit ? <span className="text-muted-foreground"> ({attribute.unit})</span> : null}
                  {attribute.isRequired ? (
                    <span className="ml-2 text-xs text-muted-foreground">Required</span>
                  ) : null}
                </div>
                <div className="text-sm text-muted-foreground">
                  {TYPE_LABELS[attribute.type]} · key {attribute.key}
                  {attribute.type === 'select' ? ` · ${attribute.options.join(', ')}` : ''}
                </div>
              </div>
              {canManage ? (
                <div className="flex gap-1">
                  <FormDialog
                    title={`Edit ${attribute.label}`}
                    trigger={
                      <Button size="sm" variant="ghost" aria-label={`Edit ${attribute.label}`}>
                        <Pencil />
                      </Button>
                    }
                    action={updateAttribute.bind(null, attribute.id)}
                    submitLabel="Save"
                  >
                    {(state) => <AttributeFields state={state} attribute={attribute} />}
                  </FormDialog>
                  <ConfirmDelete
                    title={`Delete ${attribute.label}?`}
                    description="The attribute and its value on every product are removed."
                    onConfirm={() => deleteAttribute(attribute.id)}
                  />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
