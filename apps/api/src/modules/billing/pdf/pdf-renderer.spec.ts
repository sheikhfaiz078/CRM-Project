import { creditNoteDeadline } from '../gst-notes';
import { taxSummary } from './document-pdf.service';
import {
  formatAmount,
  formatQuantity,
  halve,
  isPrintableImage,
  renderPdf,
  type PrintableDocument,
} from './pdf-renderer';

describe('printed amounts', () => {
  it.each([
    ['0', '0.00'],
    ['999', '999.00'],
    ['1000', '1,000.00'],
    ['185000', '1,85,000.00'],
    ['1180000.5', '11,80,000.50'],
    ['123456789.05', '12,34,56,789.05'],
    ['-13500', '-13,500.00'],
  ])('formats %s as %s (Indian grouping)', (value, expected) => {
    expect(formatAmount(value)).toBe(expected);
  });

  it('prints quantities and half rates without floating point', () => {
    expect(formatQuantity('6.000')).toBe('6');
    expect(formatQuantity('2.500')).toBe('2.5');
    expect(halve('18.00')).toBe('9');
    expect(halve('5')).toBe('2.5');
    expect(halve('0.25')).toBe('0.125');
    expect(halve('28')).toBe('14');
  });

  it('sums tax per HSN code exactly and leaves out optional lines', () => {
    const line = (hsn: string | null, taxable: string, cgst: string, optional = false) => ({
      hsn,
      taxable,
      cgst,
      sgst: cgst,
      igst: '0.00',
      cess: '0.00',
      optional,
    });
    expect(
      taxSummary([
        line('95069110', '0.10', '0.01'),
        line('95069110', '0.20', '0.02'),
        line('998729', '5000.00', '450.00'),
        line('998729', '999.00', '89.91', true),
      ]),
    ).toEqual([
      {
        hsn: '95069110',
        taxable: '0.30',
        cgst: '0.03',
        sgst: '0.03',
        igst: '0.00',
        cess: '0.00',
        tax: '0.06',
      },
      {
        hsn: '998729',
        taxable: '5000.00',
        cgst: '450.00',
        sgst: '450.00',
        igst: '0.00',
        cess: '0.00',
        tax: '900.00',
      },
    ]);
  });
});

describe('credit note time limit (section 34)', () => {
  it('is 30 November after the end of the financial year', () => {
    expect(creditNoteDeadline('2026-27', 4)).toBe('2027-11-30');
    expect(creditNoteDeadline('2025-26', 4)).toBe('2026-11-30');
    expect(creditNoteDeadline('2026', 1)).toBe('2027-11-30');
  });
});

describe('PDF rendering', () => {
  const doc = (lines: number): PrintableDocument => ({
    title: 'TAX INVOICE',
    copyLabel: 'ORIGINAL FOR RECIPIENT',
    brandColor: '#1D4ED8',
    seller: {
      name: 'Test Traders',
      lines: ['1 Test Street', 'Mumbai - 400001'],
      gstin: '27AAPFU0939F1ZV',
      contact: [],
    },
    meta: [['Invoice no.', 'INV/26-27/0001']],
    parties: [{ heading: 'Bill to', name: 'Pune Fitness', lines: [], gstin: null, state: '27-Maharashtra' }],
    supplyType: 'intra',
    lines: Array.from({ length: lines }, (_, index) => ({
      lineNo: index + 1,
      description: `Item ${index + 1}`,
      details: [],
      hsn: '95069110',
      quantity: '1.000',
      unit: 'NOS',
      rate: '100.00',
      discount: '0.00',
      taxable: '100.00',
      gstRate: '18.00',
      cessRate: '0.00',
      cgst: '9.00',
      sgst: '9.00',
      igst: '0.00',
      cess: '0.00',
      total: '118.00',
    })),
    totals: [['Taxable value', '100.00']],
    grandTotal: ['Invoice total', '118.00'],
    amountInWords: 'One Hundred Eighteen Rupees Only',
    signatory: { company: 'Test Traders' },
    footer: 'Computer-generated tax invoice.',
  });
  const pages = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;

  it('produces a one-page A4 PDF for a short invoice', async () => {
    const pdf = await renderPdf(doc(2));
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pages(pdf)).toBe(1);
  });

  it('continues long documents on more pages', async () => {
    expect(pages(await renderPdf(doc(60)))).toBeGreaterThan(1);
  });

  it('never loads remote images or files: they are left out and the document still prints', async () => {
    for (const source of ['https://example.com/logo.png', 'http://169.254.169.254/latest', '/etc/passwd']) {
      expect(await isPrintableImage(source)).toBe(false);
      const pdf = await renderPdf({ ...doc(1), logo: source });
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
      expect(pdf.toString('latin1')).not.toContain('example.com');
    }
  });
});
