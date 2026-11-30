import { isGstRate, stateLabel, uqcUnit } from './gst-reference';

describe('GST reference data', () => {
  it.each(['0', '0.1', '0.25', '3', '5', '5.00', '12', '18', '18.00', '28', '40'])(
    'accepts the GST rate %s',
    (rate) => {
      expect(isGstRate(rate)).toBe(true);
    },
  );

  it.each(['14', '17.5', '45', '2', '0.5', ''])('rejects %s, which is not a GST rate', (rate) => {
    expect(isGstRate(rate)).toBe(false);
  });

  it('normalises unit codes to the GST portal UQC list', () => {
    expect(uqcUnit.parse('nos')).toBe('NOS');
    expect(uqcUnit.parse(' kgs ')).toBe('KGS');
    expect(uqcUnit.safeParse('pieces').success).toBe(false);
    expect(uqcUnit.safeParse('HP').success).toBe(false);
  });

  it('prints the place of supply as code and state name', () => {
    expect(stateLabel('27')).toBe('27-Maharashtra');
    expect(stateLabel('26')).toBe('26-Dadra and Nagar Haveli and Daman and Diu');
    expect(stateLabel('99')).toBe('99');
    expect(stateLabel(null)).toBe('');
  });
});
