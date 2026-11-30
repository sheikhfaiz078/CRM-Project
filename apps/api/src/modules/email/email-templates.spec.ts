import { displayDay, escapeHtml, renderEmail, type EmailContent } from './email-templates';

const content = (overrides: Partial<EmailContent> = {}): EmailContent => ({
  company: {
    name: 'Demo Fitness',
    brandColor: '#1D4ED8',
    addressLines: ['Plot 12, MIDC Andheri East', 'Mumbai 400093, Maharashtra'],
    gstin: '27AABCD1234E1Z8',
    phone: '+91 22 4000 1000',
    email: 'sales@demo.test',
  },
  preheader: 'Balance due',
  title: 'Payment reminder',
  greeting: 'Dear Rohan,',
  paragraphs: ['Please pay.'],
  facts: [
    { label: 'Invoice number', value: 'INV/26-27/0001' },
    { label: 'Balance due', value: '₹1,13,285.00', strong: true },
  ],
  payment: [{ label: 'IFSC', value: 'HDFC0000123' }],
  signOff: ['Regards,', 'Demo Fitness'],
  ...overrides,
});

describe('e-mail templates', () => {
  it('escapes every value, so names and notes can never inject HTML', () => {
    const { html } = renderEmail(
      content({
        greeting: 'Dear <script>alert(1)</script>,',
        note: '<img src=x onerror=alert(1)> "quoted" & more',
        facts: [{ label: 'Name', value: '</td><td>broken' }],
      }),
    );
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&quot;quoted&quot; &amp; more');
    expect(html).toContain('&lt;/td&gt;&lt;td&gt;broken');
  });

  it('uses the brand colour with readable header text, and falls back for invalid colours', () => {
    expect(renderEmail(content()).html).toContain('background:#1D4ED8');
    const light = renderEmail(content({ company: { ...content().company, brandColor: '#FDE68A' } })).html;
    expect(light).toContain('color:#111827;">Demo Fitness');
    const invalid = renderEmail(content({ company: { ...content().company, brandColor: 'red;x:y' } })).html;
    expect(invalid).toContain('background:#1D4ED8');
    expect(invalid).not.toContain('red;x:y');
  });

  it('shows the logo from the inline attachment when there is one', () => {
    const { html } = renderEmail(content({ company: { ...content().company, logoCid: 'company-logo' } }));
    expect(html).toContain('src="cid:company-logo"');
  });

  it('has a plain-text version with the same facts and the company footer', () => {
    const { text } = renderEmail(content({ note: 'Second reminder' }));
    expect(text).toContain('Dear Rohan,\n\nSecond reminder\n\nPlease pay.');
    expect(text).toContain('Balance due: ₹1,13,285.00');
    expect(text).toContain('Payment details\nIFSC: HDFC0000123');
    expect(text).toContain('GSTIN: 27AABCD1234E1Z8');
    expect(text).not.toMatch(/<[a-z]/i);
  });

  it('formats dates and escapes helpers consistently', () => {
    expect(displayDay('2026-11-28')).toBe('28 Nov 2026');
    expect(displayDay('2027-01-05')).toBe('5 Jan 2027');
    expect(displayDay(null)).toBe('');
    expect(escapeHtml(`<a href='x'>`)).toBe('&lt;a href=&#39;x&#39;&gt;');
  });
});
