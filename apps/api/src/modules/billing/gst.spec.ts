import {
  amountInWords,
  calculateAdjustment,
  calculateGst,
  GstInputError,
  paiseToString,
  rupees,
  supplyTypeFor,
  toUnits,
  type GstLineInput,
} from './gst';

const line = (overrides: Partial<GstLineInput> = {}): GstLineInput => ({
  itemType: 'product',
  quantity: '1',
  unitPrice: '1000',
  discountType: 'percent',
  discountValue: '0',
  gstRate: '18',
  cessRate: '0',
  ...overrides,
});

const calc = (lines: GstLineInput[], options: Partial<Parameters<typeof calculateGst>[0]> = {}) =>
  calculateGst({
    lines,
    supplyType: 'intra',
    overallDiscountType: 'amount',
    overallDiscountValue: '0',
    roundOff: true,
    ...options,
  });

describe('GST engine', () => {
  describe('supply type', () => {
    it('is intra-state when supplier and place of supply match, otherwise inter-state', () => {
      expect(supplyTypeFor('27', '27')).toBe('intra');
      expect(supplyTypeFor('27', '29')).toBe('inter');
      expect(supplyTypeFor('27', '96')).toBe('inter'); // export
    });
  });

  it('splits 18% into 9% CGST + 9% SGST within a state', () => {
    const result = calc([line({ quantity: '2' })]);
    expect(result.lines[0]).toEqual({
      grossAmount: '2000.00',
      discountAmount: '0.00',
      taxableValue: '2000.00',
      cgst: '180.00',
      sgst: '180.00',
      igst: '0.00',
      cess: '0.00',
      lineTotal: '2360.00',
    });
    expect(result.totals).toMatchObject({
      taxableTotal: '2000.00',
      taxTotal: '360.00',
      grandTotal: '2360.00',
      roundOff: '0.00',
    });
  });

  it('charges 18% IGST between states', () => {
    const result = calc([line({ quantity: '2' })], { supplyType: 'inter' });
    expect(result.totals).toMatchObject({
      cgstTotal: '0.00',
      sgstTotal: '0.00',
      igstTotal: '360.00',
      grandTotal: '2360.00',
    });
  });

  it('applies percentage and amount line discounts before tax', () => {
    const result = calc([
      line({ discountValue: '10' }),
      line({ discountType: 'amount', discountValue: '250.50' }),
    ]);
    expect(result.lines.map((l) => l.taxableValue)).toEqual(['900.00', '749.50']);
    expect(result.totals).toMatchObject({
      subtotal: '2000.00',
      discountTotal: '350.50',
      taxableTotal: '1649.50',
    });
  });

  it('allocates an overall discount pro rata and gives the remainder to the last product line', () => {
    const result = calc(
      [line({ unitPrice: '100' }), line({ unitPrice: '200' }), line({ unitPrice: '0.01' })],
      {
        overallDiscountType: 'amount',
        overallDiscountValue: '100',
      },
    );
    const allocated = result.lines.map((l) => toUnits(l.discountAmount, 2));
    expect(allocated.reduce((a, b) => a + b, 0n)).toBe(10_000n);
    expect(result.totals.taxableTotal).toBe('200.01');
  });

  it('supports an overall percentage discount', () => {
    const result = calc([line({ unitPrice: '500' }), line({ unitPrice: '1500' })], {
      overallDiscountType: 'percent',
      overallDiscountValue: '5',
    });
    expect(result.totals).toMatchObject({
      discountTotal: '100.00',
      taxableTotal: '1900.00',
      taxTotal: '342.00',
    });
  });

  it('taxes charge lines at their own rate without discounts', () => {
    const result = calc([line(), line({ itemType: 'charge', unitPrice: '500', gstRate: '18' })], {
      overallDiscountType: 'percent',
      overallDiscountValue: '10',
    });
    expect(result.totals).toMatchObject({
      subtotal: '1000.00',
      discountTotal: '100.00',
      chargesTotal: '500.00',
      taxableTotal: '1400.00',
    });
    expect(() => calc([line({ itemType: 'charge', discountValue: '5' })])).toThrow(GstInputError);
  });

  it('shows optional lines but excludes them from totals', () => {
    const result = calc([line(), line({ itemType: 'optional', unitPrice: '99999' })]);
    expect(result.lines[1].lineTotal).toBe('117998.82');
    expect(result.totals.grandTotal).toBe('1180.00');
  });

  it('rounds per line half up and rounds the grand total to the rupee', () => {
    const result = calc([line({ unitPrice: '99.99' })]);
    expect(result.lines[0]).toMatchObject({ cgst: '9.00', sgst: '9.00', lineTotal: '117.99' });
    expect(result.totals).toMatchObject({ roundOff: '0.01', grandTotal: '118.00' });

    const down = calc([line({ unitPrice: '100.40', gstRate: '0' })]);
    expect(down.totals).toMatchObject({ roundOff: '-0.40', grandTotal: '100.00' });

    const exact = calc([line({ unitPrice: '99.99' })], { roundOff: false });
    expect(exact.totals).toMatchObject({ roundOff: '0.00', grandTotal: '117.99' });
  });

  it('handles fractional quantities exactly', () => {
    const result = calc([line({ quantity: '2.5', unitPrice: '33.33', gstRate: '5' })]);
    expect(result.lines[0].grossAmount).toBe('83.33'); // 83.325 rounds half up
  });

  it('adds compensation cess on the taxable value', () => {
    const result = calc([line({ unitPrice: '10000', gstRate: '28', cessRate: '12' })], {
      supplyType: 'inter',
    });
    expect(result.totals).toMatchObject({
      igstTotal: '2800.00',
      cessTotal: '1200.00',
      grandTotal: '14000.00',
    });
  });

  it('keeps zero-rated supplies at zero tax', () => {
    const result = calc([line({ gstRate: '0' })]);
    expect(result.totals).toMatchObject({ taxTotal: '0.00', grandTotal: '1000.00' });
  });

  it('never loses a paisa across many lines', () => {
    const lines = Array.from({ length: 37 }, (_, i) =>
      line({ unitPrice: `${(i * 7.31).toFixed(2)}`, quantity: '1.333' }),
    );
    const result = calc(lines, {
      overallDiscountType: 'percent',
      overallDiscountValue: '7.5',
      roundOff: false,
    });
    const sum = (key: 'taxableValue' | 'cgst') =>
      result.lines.reduce((acc, l) => acc + toUnits(l[key], 2), 0n);
    expect(paiseToString(sum('taxableValue'))).toBe(result.totals.taxableTotal);
    expect(paiseToString(sum('cgst'))).toBe(result.totals.cgstTotal);
  });

  it('rejects impossible discounts with the offending field', () => {
    expect(() => calc([line({ discountValue: '100.01' })])).toThrow(/100%/);
    expect(() => calc([line({ discountType: 'amount', discountValue: '1000.01' })])).toThrow(/exceed/);
    try {
      calc([line()], { overallDiscountValue: '5000' });
    } catch (error) {
      expect((error as GstInputError).path).toBe('overallDiscountValue');
    }
  });
});

describe('amount in words (Indian numbering)', () => {
  it.each([
    ['0', 'Zero Rupees Only'],
    ['118', 'One Hundred Eighteen Rupees Only'],
    ['100000', 'One Lakh Rupees Only'],
    ['2360.50', 'Two Thousand Three Hundred Sixty Rupees and Fifty Paise Only'],
    [
      '123456789.05',
      'Twelve Crore Thirty Four Lakh Fifty Six Thousand Seven Hundred Eighty Nine Rupees and Five Paise Only',
    ],
  ])('%s → %s', (amount, expected) => {
    expect(amountInWords(amount)).toBe(expected);
  });
});

describe('credit and debit note tax (calculateAdjustment)', () => {
  it('splits CGST and SGST at half the original rate for intra-state notes', () => {
    const result = calculateAdjustment(
      [{ taxableValue: '185000', gstRate: '18', cessRate: '0' }],
      'intra',
      true,
    );
    expect(result.lines[0]).toEqual({
      taxableValue: '185000.00',
      cgst: '16650.00',
      sgst: '16650.00',
      igst: '0.00',
      cess: '0.00',
      lineTotal: '218300.00',
    });
    expect(result.totals).toMatchObject({ taxTotal: '33300.00', roundOff: '0.00', grandTotal: '218300.00' });
  });

  it('charges IGST at the full rate for inter-state notes, with cess', () => {
    const result = calculateAdjustment(
      [{ taxableValue: '1000', gstRate: '28', cessRate: '12' }],
      'inter',
      false,
    );
    expect(result.lines[0]).toMatchObject({
      igst: '280.00',
      cgst: '0.00',
      cess: '120.00',
      lineTotal: '1400.00',
    });
  });

  it('rounds each tax half up to the paisa and the total to the rupee, exactly', () => {
    // 0.10 * 5% = 0.005 → 0.01 per half; floating point would give 0.0049999...
    const tiny = calculateAdjustment([{ taxableValue: '0.10', gstRate: '5', cessRate: '0' }], 'inter', false);
    expect(tiny.lines[0].igst).toBe('0.01');
    const rounded = calculateAdjustment(
      [
        { taxableValue: '333.33', gstRate: '18', cessRate: '0' },
        { taxableValue: '0.01', gstRate: '12', cessRate: '0' },
      ],
      'intra',
      true,
    );
    expect(rounded.totals).toMatchObject({
      taxableTotal: '333.34',
      cgstTotal: '30.00',
      sgstTotal: '30.00',
      roundOff: '-0.34',
      grandTotal: '393.00',
    });
  });

  it('rejects zero or negative amounts', () => {
    expect(() =>
      calculateAdjustment([{ taxableValue: '0', gstRate: '18', cessRate: '0' }], 'intra', true),
    ).toThrow(GstInputError);
  });
});

describe('rupees (exact decimal helpers)', () => {
  it('adds, subtracts and compares in paise', () => {
    expect(rupees.add('0.10', '0.20')).toBe('0.30');
    expect(rupees.add('9999999999.99', '0.01')).toBe('10000000000.00');
    expect(rupees.sub('100.00', '100.01')).toBe('-0.01');
    expect(rupees.cmp('185000.01', '185000')).toBe(1);
    expect(rupees.cmp('-1', '0')).toBe(-1);
    expect(rupees.cmp('5.5', '5.50')).toBe(0);
  });
});
