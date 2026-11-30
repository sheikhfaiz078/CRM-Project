import path from 'node:path';
import { createHash } from 'node:crypto';
import pdfmake from 'pdfmake';

/**
 * Renders quotations, proforma invoices, tax invoices and credit/debit notes as A4 PDFs.
 * Pure: takes already formatted values, so every amount printed is exactly what was calculated.
 */

export interface PrintableParty {
  heading: string;
  name: string;
  lines: string[];
  gstin?: string | null;
  state?: string | null;
  contact?: string | null;
}

export interface PrintableLine {
  lineNo: number;
  description: string;
  details: string[];
  hsn: string | null;
  quantity: string | null;
  unit: string | null;
  rate: string | null;
  discount: string | null;
  taxable: string;
  gstRate: string;
  cessRate: string;
  cgst: string;
  sgst: string;
  igst: string;
  cess: string;
  total: string;
  optional?: boolean;
  /** data: URL of a JPEG or PNG thumbnail. */
  image?: string;
}

export interface TaxSummaryRow {
  hsn: string;
  taxable: string;
  cgst: string;
  sgst: string;
  igst: string;
  cess: string;
  tax: string;
}

export interface PrintableDocument {
  title: string;
  subtitle?: string;
  copyLabel?: string;
  watermark?: string;
  brandColor: string;
  /** data: URL (PNG or JPEG). */
  logo?: string;
  seller: {
    name: string;
    tradeName?: string | null;
    lines: string[];
    gstin?: string | null;
    pan?: string | null;
    contact: string[];
  };
  meta: [string, string][];
  parties: PrintableParty[];
  supplyType: 'intra' | 'inter';
  lines: PrintableLine[];
  totals: [string, string][];
  grandTotal: [string, string];
  amountInWords?: string;
  taxSummary?: TaxSummaryRow[];
  bank?: [string, string][];
  terms?: string | null;
  notes?: string | null;
  signatory: { company: string; name?: string | null };
  footer: string;
}

const FONT_DIR = path.dirname(require.resolve('pdfmake/fonts/Roboto/Roboto-Regular.ttf'));

pdfmake.addFonts({
  Roboto: {
    normal: path.join(FONT_DIR, 'Roboto-Regular.ttf'),
    bold: path.join(FONT_DIR, 'Roboto-Medium.ttf'),
    italics: path.join(FONT_DIR, 'Roboto-Italic.ttf'),
    bolditalics: path.join(FONT_DIR, 'Roboto-MediumItalic.ttf'),
  },
});
// Documents never load anything from the network, and only the bundled fonts from disk.
pdfmake.setUrlAccessPolicy(() => false);
pdfmake.setLocalAccessPolicy((file) => path.resolve(file).startsWith(path.resolve(FONT_DIR)));

const MUTED = '#5B6472';
const BORDER = '#D6DAE0';

/** "1180000.5" → "11,80,000.50" (Indian grouping), from the decimal string, never via floating point. */
export function formatAmount(value: string): string {
  const negative = value.trim().startsWith('-');
  const [whole, fraction = ''] = value.trim().replace(/^-/, '').split('.');
  const digits = whole.replace(/^0+(?=\d)/, '');
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
  return `${negative ? '-' : ''}${grouped}.${fraction.padEnd(2, '0').slice(0, 2)}`;
}

/** "6.000" → "6", "2.500" → "2.5". */
export function formatQuantity(value: string): string {
  return value.includes('.') ? value.replace(/0+$/, '').replace(/\.$/, '') : value;
}

export function formatRate(value: string): string {
  return formatQuantity(value);
}

/** True when white text is readable on the colour. */
function isDark(hex: string): boolean {
  const n = Number.parseInt(hex.replace('#', ''), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.4;
}

const hasValue = (values: string[]) => values.some((value) => value !== '0.00' && value !== '0');

function partyBlock(party: PrintableParty) {
  return {
    stack: [
      { text: party.heading.toUpperCase(), style: 'label' },
      { text: party.name, bold: true, margin: [0, 2, 0, 1] },
      ...party.lines.filter(Boolean).map((line) => ({ text: line })),
      party.state ? { text: `State: ${party.state}` } : null,
      // Only the billed party carries a GSTIN line (undefined = not applicable, null = unregistered).
      party.gstin === undefined
        ? null
        : party.gstin
          ? { text: `GSTIN: ${party.gstin}`, bold: true }
          : { text: 'GSTIN: Unregistered', color: MUTED },
      party.contact ? { text: party.contact, color: MUTED } : null,
    ].filter(Boolean),
  };
}

const printableCache = new Map<string, boolean>();

/**
 * Whether the PDF engine can draw an image. Only inline PNG or JPEG data is accepted (never a URL
 * or a file path, so nothing is fetched). Some valid images cannot be drawn (for example
 * interlaced or unusual PNGs); they are left out of documents instead of breaking them.
 */
export async function isPrintableImage(dataUrl: string): Promise<boolean> {
  if (!/^data:image\/(png|jpe?g);base64,/i.test(dataUrl)) return false;
  const key = createHash('sha256').update(dataUrl).digest('hex');
  const known = printableCache.get(key);
  if (known !== undefined) return known;
  let ok: boolean;
  try {
    await pdfmake.createPdf({ content: [{ image: dataUrl, width: 8 }] }).getBuffer();
    ok = true;
  } catch {
    ok = false;
  }
  if (printableCache.size > 500) printableCache.clear();
  printableCache.set(key, ok);
  return ok;
}

async function onlyPrintable(dataUrl: string | undefined): Promise<string | undefined> {
  return dataUrl && (await isPrintableImage(dataUrl)) ? dataUrl : undefined;
}

export async function renderPdf(input: PrintableDocument): Promise<Buffer> {
  // An image the engine cannot draw is dropped, so one bad upload never blocks a quotation or invoice.
  const doc: PrintableDocument = {
    ...input,
    logo: await onlyPrintable(input.logo),
    lines: await Promise.all(
      input.lines.map(async (line) => ({ ...line, image: await onlyPrintable(line.image) })),
    ),
  };
  const brand = /^#[0-9A-Fa-f]{6}$/.test(doc.brandColor) ? doc.brandColor : '#1D4ED8';
  const headerText = isDark(brand) ? '#FFFFFF' : '#111827';
  const intra = doc.supplyType === 'intra';
  const showDiscount = doc.lines.some((line) => line.discount && line.discount !== '0.00');
  const showCess = hasValue(doc.lines.map((line) => line.cess));
  const showRate = doc.lines.some((line) => line.rate !== null);

  // Items table ------------------------------------------------------------------------------
  const header = [
    '#',
    'Description',
    'HSN/SAC',
    'Qty',
    ...(showRate ? ['Rate'] : []),
    ...(showDiscount ? ['Discount'] : []),
    'Taxable value',
    ...(intra ? ['CGST', 'SGST'] : ['IGST']),
    ...(showCess ? ['Cess'] : []),
    'Amount',
  ].map((text, index) => ({
    text,
    style: 'th',
    color: headerText,
    alignment: index <= 1 ? 'left' : 'right',
  }));
  // Fixed columns (plus 6pt padding each) must leave the description at least ~100pt of the
  // 523pt content width, or pdfmake lets the table run past the margin.
  const widths: (number | string)[] = [
    12,
    '*',
    40,
    34,
    ...(showRate ? [46] : []),
    ...(showDiscount ? [40] : []),
    52,
    ...(intra ? [40, 40] : [48]),
    ...(showCess ? [36] : []),
    52,
  ];
  const taxCell = (rate: string, amount: string) => ({
    stack: [{ text: `${formatRate(rate)}%`, fontSize: 7, color: MUTED }, { text: formatAmount(amount) }],
    alignment: 'right',
  });
  const body = doc.lines.map((line) => {
    const description = {
      columns: [
        line.image ? { image: line.image, fit: [30, 30], width: 32 } : null,
        {
          stack: [
            { text: line.description, bold: !line.optional, italics: line.optional },
            line.optional
              ? { text: 'Optional item, not included in the total', fontSize: 7, color: MUTED }
              : null,
            ...line.details.map((detail) => ({ text: detail, fontSize: 7, color: MUTED })),
          ].filter(Boolean),
        },
      ].filter(Boolean),
      columnGap: 4,
    };
    const halfRate = intra ? halve(line.gstRate) : line.gstRate;
    return [
      { text: String(line.lineNo), color: MUTED },
      description,
      { text: line.hsn ?? '', alignment: 'right' },
      {
        text: line.quantity ? `${formatQuantity(line.quantity)}${line.unit ? ` ${line.unit}` : ''}` : '',
        alignment: 'right',
      },
      ...(showRate ? [{ text: line.rate ? formatAmount(line.rate) : '', alignment: 'right' }] : []),
      ...(showDiscount
        ? [
            {
              text: line.discount && line.discount !== '0.00' ? formatAmount(line.discount) : '',
              alignment: 'right',
            },
          ]
        : []),
      { text: formatAmount(line.taxable), alignment: 'right' },
      ...(intra
        ? [taxCell(halfRate, line.cgst), taxCell(halfRate, line.sgst)]
        : [taxCell(halfRate, line.igst)]),
      ...(showCess ? [taxCell(line.cessRate, line.cess)] : []),
      { text: formatAmount(line.total), alignment: 'right', bold: true },
    ];
  });

  // Tax summary per HSN code ------------------------------------------------------------------
  const summary = doc.taxSummary?.length
    ? {
        margin: [0, 10, 0, 0],
        stack: [
          { text: 'TAX SUMMARY BY HSN/SAC', style: 'label', margin: [0, 0, 0, 3] },
          {
            table: {
              headerRows: 1,
              widths: ['*', 70, ...(intra ? [60, 60] : [70]), ...(showCess ? [50] : []), 70],
              body: [
                [
                  'HSN/SAC',
                  'Taxable value',
                  ...(intra ? ['CGST', 'SGST'] : ['IGST']),
                  ...(showCess ? ['Cess'] : []),
                  'Total tax',
                ].map((text, index) => ({
                  text,
                  style: 'thLight',
                  alignment: index === 0 ? 'left' : 'right',
                })),
                ...doc.taxSummary.map((row) => [
                  { text: row.hsn },
                  { text: formatAmount(row.taxable), alignment: 'right' },
                  ...(intra
                    ? [
                        { text: formatAmount(row.cgst), alignment: 'right' },
                        { text: formatAmount(row.sgst), alignment: 'right' },
                      ]
                    : [{ text: formatAmount(row.igst), alignment: 'right' }]),
                  ...(showCess ? [{ text: formatAmount(row.cess), alignment: 'right' }] : []),
                  { text: formatAmount(row.tax), alignment: 'right' },
                ]),
              ],
            },
            layout: thinLayout,
            fontSize: 8,
          },
        ],
      }
    : null;

  const totals = {
    table: {
      widths: ['*', 90],
      body: [
        ...doc.totals.map(([label, value]) => [
          { text: label, color: MUTED },
          { text: formatAmount(value), alignment: 'right' },
        ]),
        [
          { text: doc.grandTotal[0], bold: true, fontSize: 11, color: brand, margin: [0, 3, 0, 0] },
          {
            text: `₹ ${formatAmount(doc.grandTotal[1])}`,
            bold: true,
            fontSize: 11,
            alignment: 'right',
            color: brand,
            margin: [0, 3, 0, 0],
          },
        ],
      ],
    },
    layout: 'noBorders',
  };

  const definition = {
    pageSize: 'A4',
    pageMargins: [36, 36, 36, 48],
    info: {
      title: `${doc.title} ${doc.meta[0]?.[1] ?? ''}`.trim(),
      creator: 'CRM Platform',
      producer: 'CRM Platform',
    },
    watermark: doc.watermark
      ? { text: doc.watermark, color: '#B91C1C', opacity: 0.1, bold: true }
      : undefined,
    defaultStyle: { font: 'Roboto', fontSize: 9, lineHeight: 1.15, color: '#111827' },
    styles: {
      label: { fontSize: 7, bold: true, color: MUTED, characterSpacing: 0.5 },
      th: { bold: true, fontSize: 8 },
      thLight: { bold: true, fontSize: 8, color: MUTED },
    },
    footer: (currentPage: number, pageCount: number) => ({
      margin: [36, 16, 36, 0],
      columns: [
        { text: doc.footer, fontSize: 7, color: MUTED },
        {
          text: `Page ${currentPage} of ${pageCount}`,
          fontSize: 7,
          color: MUTED,
          alignment: 'right',
          width: 80,
        },
      ],
    }),
    content: [
      {
        columns: [
          {
            width: '*',
            stack: [
              doc.logo ? { image: doc.logo, fit: [140, 48], margin: [0, 0, 0, 6] } : null,
              { text: doc.seller.name, fontSize: 13, bold: true },
              doc.seller.tradeName && doc.seller.tradeName !== doc.seller.name
                ? { text: doc.seller.tradeName, color: MUTED }
                : null,
              ...doc.seller.lines.filter(Boolean).map((line) => ({ text: line })),
              doc.seller.gstin ? { text: `GSTIN: ${doc.seller.gstin}`, bold: true } : null,
              doc.seller.pan ? { text: `PAN: ${doc.seller.pan}` } : null,
              ...doc.seller.contact.filter(Boolean).map((line) => ({ text: line, color: MUTED })),
            ].filter(Boolean),
          },
          {
            width: 210,
            stack: [
              { text: doc.title, fontSize: 18, bold: true, color: brand, alignment: 'right' },
              doc.subtitle
                ? { text: doc.subtitle, alignment: 'right', color: MUTED, margin: [0, 1, 0, 0] }
                : null,
              doc.copyLabel
                ? { text: doc.copyLabel, alignment: 'right', fontSize: 8, bold: true, margin: [0, 2, 0, 0] }
                : null,
              {
                margin: [0, 8, 0, 0],
                table: {
                  widths: ['auto', '*'],
                  body: doc.meta.map(([label, value]) => [
                    { text: label, color: MUTED, alignment: 'right' },
                    { text: value, bold: true, alignment: 'right' },
                  ]),
                },
                layout: 'noBorders',
              },
            ].filter(Boolean),
          },
        ],
        columnGap: 16,
      },
      {
        canvas: [{ type: 'line', x1: 0, y1: 0, x2: 523, y2: 0, lineWidth: 1.5, lineColor: brand }],
        margin: [0, 10, 0, 10],
      },
      { columns: doc.parties.map(partyBlock), columnGap: 16 },
      {
        margin: [0, 12, 0, 0],
        table: { headerRows: 1, widths, body: [header, ...body], dontBreakRows: true },
        layout: {
          fillColor: (row: number) => (row === 0 ? brand : row % 2 === 0 ? '#F7F8FA' : null),
          hLineWidth: (row: number, node: { table: { body: unknown[] } }) =>
            row === 0 || row === 1 || row === node.table.body.length ? 0.6 : 0.3,
          vLineWidth: () => 0,
          hLineColor: () => BORDER,
          paddingTop: () => 4,
          paddingBottom: () => 4,
          paddingLeft: () => 3,
          paddingRight: () => 3,
        },
        fontSize: 8,
      },
      {
        margin: [0, 8, 0, 0],
        columns: [
          {
            width: '*',
            stack: [
              doc.amountInWords
                ? {
                    stack: [
                      { text: 'AMOUNT IN WORDS', style: 'label' },
                      { text: doc.amountInWords, italics: true, margin: [0, 2, 0, 0] },
                    ],
                  }
                : null,
            ].filter(Boolean),
          },
          { width: 230, ...totals },
        ],
        columnGap: 16,
      },
      summary,
      {
        margin: [0, 12, 0, 0],
        unbreakable: true,
        columns: [
          {
            width: '*',
            stack: [
              doc.bank?.length
                ? {
                    stack: [
                      { text: 'BANK DETAILS', style: 'label', margin: [0, 0, 0, 2] },
                      {
                        table: {
                          widths: [80, '*'],
                          body: doc.bank.map(([label, value]) => [
                            { text: label, color: MUTED },
                            { text: value },
                          ]),
                        },
                        layout: {
                          ...thinLayout,
                          hLineWidth: () => 0,
                          paddingTop: () => 1,
                          paddingBottom: () => 1,
                        },
                      },
                    ],
                  }
                : null,
              doc.notes
                ? {
                    margin: [0, 8, 0, 0],
                    stack: [
                      { text: 'NOTES', style: 'label' },
                      { text: doc.notes, margin: [0, 2, 0, 0] },
                    ],
                  }
                : null,
            ].filter(Boolean),
          },
          {
            width: 200,
            stack: [
              { text: `For ${doc.signatory.company}`, bold: true, alignment: 'right' },
              { text: ' ', margin: [0, 20, 0, 0] },
              { canvas: [{ type: 'line', x1: 40, y1: 0, x2: 200, y2: 0, lineWidth: 0.5, lineColor: MUTED }] },
              { text: 'Authorised signatory', alignment: 'right', color: MUTED, margin: [0, 2, 0, 0] },
              doc.signatory.name ? { text: doc.signatory.name, alignment: 'right' } : null,
            ].filter(Boolean),
          },
        ],
        columnGap: 16,
      },
      doc.terms
        ? {
            margin: [0, 10, 0, 0],
            stack: [
              { text: 'TERMS AND CONDITIONS', style: 'label' },
              { text: doc.terms, fontSize: 8, margin: [0, 2, 0, 0] },
            ],
          }
        : null,
    ].filter(Boolean),
  };

  return pdfmake.createPdf(definition).getBuffer();
}

const thinLayout = {
  hLineWidth: () => 0.3,
  vLineWidth: () => 0,
  hLineColor: () => BORDER,
  paddingTop: () => 3,
  paddingBottom: () => 3,
};

/** "18.00" → "9", "5" → "2.5": half of a GST rate for CGST/SGST, exactly. */
export function halve(rate: string): string {
  const [whole, fraction = ''] = rate.split('.');
  const hundredths = BigInt(whole + fraction.padEnd(2, '0').slice(0, 2));
  const half = hundredths * 50n; // in ten-thousandths
  const text = half.toString().padStart(5, '0');
  return formatRate(`${text.slice(0, -4)}.${text.slice(-4)}`);
}
