import { z } from 'zod';
import { parseCsv } from '../../common/csv';
import { GST_STATES } from '../../common/gst-reference';
import { gstin, gstinParts, pan, phoneE164 } from '../../common/india';
import { email, optionalText, stateCode, text } from '../../common/schemas';

export const IMPORT_MAX_ROWS = 2000;

export const importCustomersBody = z.object({
  csv: z.string().min(1).max(2_000_000).describe('The CSV file contents (UTF-8), header row first'),
  mode: z
    .enum(['preview', 'import'])
    .default('preview')
    .describe('preview checks every row and changes nothing; import saves the valid rows'),
});

/** Accepted column headings (case, spaces and underscores ignored) for each field. */
const COLUMNS = {
  name: ['name', 'customername', 'customer'],
  companyName: ['company', 'companyname'],
  customerType: ['type', 'customertype'],
  contactPerson: ['contactperson', 'contact', 'contactname'],
  mobile: ['mobile', 'mobilenumber', 'phone'],
  whatsapp: ['whatsapp', 'whatsappnumber'],
  email: ['email', 'emailaddress', 'e-mail'],
  gstin: ['gstin', 'gst', 'gstnumber'],
  pan: ['pan'],
  state: ['state', 'statecode'],
  addressLine1: ['address', 'addressline1', 'billingaddress'],
  addressLine2: ['addressline2'],
  city: ['city'],
  pincode: ['pincode', 'pin', 'postcode'],
  notes: ['notes', 'remarks'],
} as const;

type Column = keyof typeof COLUMNS;

const TYPES = ['b2b', 'b2c', 'dealer', 'institution', 'government'] as const;
const STATE_BY_NAME = new Map(Object.entries(GST_STATES).map(([code, name]) => [name.toLowerCase(), code]));

const rowSchema = z
  .object({
    name: text(200),
    companyName: optionalText(200),
    customerType: z
      .string()
      .trim()
      .toLowerCase()
      .transform((value) => value || 'b2b')
      .pipe(z.enum(TYPES, { message: `must be one of ${TYPES.join(', ')}` })),
    contactPerson: optionalText(120),
    mobile: phoneE164.nullish(),
    whatsapp: phoneE164.nullish(),
    email: email.nullish(),
    gstin: gstin.nullish(),
    pan: pan.nullish(),
    state: z
      .string()
      .trim()
      .transform((value) =>
        /^\d{1,2}$/.test(value) ? value.padStart(2, '0') : (STATE_BY_NAME.get(value.toLowerCase()) ?? value),
      )
      .pipe(stateCode)
      .nullish(),
    addressLine1: optionalText(200),
    addressLine2: optionalText(200),
    city: optionalText(100),
    pincode: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'must be a 6-digit PIN code')
      .nullish(),
    notes: optionalText(2000),
  })
  .superRefine((row, ctx) => {
    if (row.gstin) {
      const parts = gstinParts(row.gstin);
      if (row.state && row.state !== parts.stateCode) {
        ctx.addIssue({
          code: 'custom',
          path: ['state'],
          message: `the GSTIN belongs to state ${parts.stateCode}`,
        });
      }
      if (row.pan && row.pan !== parts.pan) {
        ctx.addIssue({ code: 'custom', path: ['pan'], message: 'does not match the GSTIN' });
      }
    }
    if (row.addressLine1 && (!row.city || !(row.state || row.gstin))) {
      ctx.addIssue({
        code: 'custom',
        path: ['addressLine1'],
        message: 'an address also needs a city and a state',
      });
    }
  });

export type ImportRow = z.infer<typeof rowSchema>;

export interface ParsedRow {
  /** Line number in the file (the header is line 1). */
  line: number;
  name: string;
  data?: ImportRow;
  errors: string[];
}

const normalise = (heading: string) => heading.toLowerCase().replace(/[\s_]/g, '');

/** Reads and validates the file; the database duplicate check happens in the service. */
export function parseCustomerCsv(csv: string): { rows: ParsedRow[]; unknownColumns: string[] } {
  let table: string[][];
  try {
    table = parseCsv(csv);
  } catch (error) {
    throw new ImportFileError((error as Error).message);
  }
  if (table.length < 2) {
    throw new ImportFileError('The file needs a header row and at least one customer');
  }
  if (table.length - 1 > IMPORT_MAX_ROWS) {
    throw new ImportFileError(`At most ${IMPORT_MAX_ROWS} customers can be imported at once`);
  }
  const header = table[0].map(normalise);
  const index = new Map<Column, number>();
  const unknownColumns: string[] = [];
  header.forEach((heading, position) => {
    const column = (Object.keys(COLUMNS) as Column[]).find((key) =>
      (COLUMNS[key] as readonly string[]).includes(heading),
    );
    if (column && !index.has(column)) index.set(column, position);
    else if (heading) unknownColumns.push(table[0][position]);
  });
  if (!index.has('name')) {
    throw new ImportFileError('The file needs a "name" column');
  }

  const seen = {
    mobile: new Map<string, number>(),
    email: new Map<string, number>(),
    gstin: new Map<string, number>(),
  };
  const rows = table.slice(1).map((cells, offset): ParsedRow => {
    const line = offset + 2;
    const raw: Record<string, string | null> = {};
    for (const [column, position] of index) {
      const value = (cells[position] ?? '').trim();
      raw[column] = value === '' ? null : value;
    }
    const name = raw.name ?? '';
    const parsed = rowSchema.safeParse({ ...raw, customerType: raw.customerType ?? '' });
    if (!parsed.success) {
      return {
        line,
        name,
        errors: parsed.error.issues.map((issue) => `${issue.path.join('.') || 'row'}: ${issue.message}`),
      };
    }
    const data = parsed.data;
    const errors: string[] = [];
    for (const key of ['mobile', 'email', 'gstin'] as const) {
      const value = data[key];
      if (!value) continue;
      const earlier = seen[key].get(value);
      if (earlier) errors.push(`${key}: same as line ${earlier} of this file`);
      else seen[key].set(value, line);
    }
    return { line, name, data: errors.length ? undefined : data, errors };
  });
  return { rows, unknownColumns };
}

export class ImportFileError extends Error {}
