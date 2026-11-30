'use client';

import { Field, FormSelect } from '@/components/crm/form';
import { Input } from '@/components/ui/input';
import type { WhatsappTemplate } from '@/lib/messaging';
import type { TemplateChoice } from '@/lib/messaging-actions';

const key = (t: { name: string; language: string }) => `${t.name}|${t.language}`;

/** Fills the template's placeholders with the given values, for the preview. */
export function fillTemplate(template: WhatsappTemplate, values: string[]): string {
  return template.bodyText.replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (whole, name: string) => {
    const index = template.parameters.indexOf(name);
    return index >= 0 && values[index] ? values[index] : whole;
  });
}

/**
 * Picks an approved template and asks for exactly the values its body needs ({{1}}, {{2}} or
 * named ones), with a live preview of what the customer will read.
 */
export function TemplateFields({
  idPrefix,
  templates,
  value,
  onChange,
  suggestions = [],
  emptyHint = 'No approved templates yet. An administrator downloads them from Meta in Settings, Messaging.',
}: {
  idPrefix: string;
  templates: WhatsappTemplate[];
  value: TemplateChoice | null;
  onChange: (value: TemplateChoice | null) => void;
  suggestions?: string[];
  emptyHint?: string;
}) {
  if (templates.length === 0) {
    return <p className="text-sm text-muted-foreground">{emptyHint}</p>;
  }
  const selected = value ? templates.find((t) => key(t) === key(value)) : undefined;
  const choose = (choice: string) => {
    const template = templates.find((t) => key(t) === choice);
    onChange(
      template
        ? {
            name: template.name,
            language: template.language,
            bodyParameters: template.parameters.map((_, i) => suggestions[i] ?? ''),
          }
        : null,
    );
  };
  return (
    <div className="flex flex-col gap-3">
      <Field label="Approved template" htmlFor={`${idPrefix}-template`}>
        <FormSelect
          id={`${idPrefix}-template`}
          name="template"
          value={value ? key(value) : undefined}
          onValueChange={choose}
          placeholder="Choose a template"
          options={templates.map((t) => ({ value: key(t), label: `${t.name} (${t.language})` }))}
        />
      </Field>
      {selected && value ? (
        <>
          {selected.parameters.map((parameter, index) => (
            <Field
              key={parameter}
              label={
                /^\d+$/.test(parameter) ? `Value {{${parameter}}}` : `Value: ${parameter.replace(/_/g, ' ')}`
              }
              htmlFor={`${idPrefix}-p${index}`}
              required
            >
              <Input
                id={`${idPrefix}-p${index}`}
                maxLength={1000}
                value={value.bodyParameters[index] ?? ''}
                onChange={(e) => {
                  const next = [...value.bodyParameters];
                  next[index] = e.target.value;
                  onChange({ ...value, bodyParameters: next });
                }}
              />
            </Field>
          ))}
          <div className="rounded-md bg-muted px-3 py-2 text-sm">
            <p className="mb-1 text-xs font-medium text-muted-foreground">
              Preview{selected.header === 'DOCUMENT' ? ' (the PDF is attached as the header)' : ''}
            </p>
            <p className="whitespace-pre-line">{fillTemplate(selected, value.bodyParameters)}</p>
          </div>
        </>
      ) : null}
    </div>
  );
}

/** True when a template is chosen and every value is filled in. */
export function templateReady(value: TemplateChoice | null): value is TemplateChoice {
  return Boolean(value && value.bodyParameters.every((v) => v.trim() !== ''));
}
