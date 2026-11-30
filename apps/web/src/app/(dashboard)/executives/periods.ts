/** Date-range shortcuts in the organisation time zone (financial year from April). */
export function periodPresets(timeZone: string): { label: string; from: string; to: string }[] {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());
  const [year, month] = today.split('-').map(Number) as [number, number];
  const day = (y: number, m: number, d: number) =>
    `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const previousMonth = month === 1 ? { y: year - 1, m: 12 } : { y: year, m: month - 1 };
  const quarterStart = month - ((month - 1) % 3);
  const fyStart = month >= 4 ? year : year - 1;
  return [
    { label: 'This month', from: day(year, month, 1), to: today },
    {
      label: 'Last month',
      from: day(previousMonth.y, previousMonth.m, 1),
      to: day(previousMonth.y, previousMonth.m, lastDay(previousMonth.y, previousMonth.m)),
    },
    { label: 'This quarter', from: day(year, quarterStart, 1), to: today },
    { label: 'This financial year', from: day(fyStart, 4, 1), to: today },
  ];
}
