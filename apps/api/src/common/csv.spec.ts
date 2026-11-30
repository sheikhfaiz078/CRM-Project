import { csvCell, parseCsv } from './csv';

describe('parseCsv', () => {
  it('reads quoted cells with commas, quotes and line breaks, CRLF and an Excel byte-order mark', () => {
    const text = `${String.fromCharCode(0xfeff)}name,notes\r\n"Iron Gym, Pune","Said ""call later""\nafter 5"\r\n\r\nPlain,\r\n`;
    expect(parseCsv(text)).toEqual([
      ['name', 'notes'],
      ['Iron Gym, Pune', 'Said "call later"\nafter 5'],
      ['Plain', ''],
    ]);
  });

  it('round-trips what csvCell writes', () => {
    const values = ['a,b', 'say "hi"', 'line\nbreak', '=SUM(A1)', '-42'];
    expect(parseCsv(values.map(csvCell).join(','))).toEqual([
      ['a,b', 'say "hi"', 'line\nbreak', "'=SUM(A1)", '-42'],
    ]);
  });

  it('refuses an unterminated quote', () => {
    expect(() => parseCsv('name\n"Open quote')).toThrow('never closed');
  });
});
