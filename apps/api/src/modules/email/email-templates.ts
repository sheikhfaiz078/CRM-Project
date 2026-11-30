/**
 * Branded HTML e-mails (with a plain-text alternative) for quotations, invoices, notes, payment
 * reminders and free-form messages. Table layout with inline styles, 600 px wide, so it renders the
 * same in Gmail, Outlook and phone mail apps. Every value is escaped; nothing from users or
 * customers is inserted as HTML.
 */

export interface EmailCompany {
  name: string;
  /** Content-ID of the inline logo attachment, when there is a logo. */
  logoCid?: string;
  brandColor: string;
  addressLines: string[];
  gstin?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
}

export interface EmailFact {
  label: string;
  value: string;
  strong?: boolean;
}

export interface EmailContent {
  company: EmailCompany;
  /** Shown by mail apps next to the subject. */
  preheader: string;
  title: string;
  greeting: string;
  /** The sender's personal note, shown first and set apart. */
  note?: string;
  paragraphs: string[];
  facts?: EmailFact[];
  /** A highlighted line under the facts (e.g. "This is not a tax invoice"). */
  notice?: string;
  /** Payment details block (bank transfer, UPI). */
  payment?: EmailFact[];
  attachmentNote?: string;
  signOff: string[];
}

const DEFAULT_BRAND = '#1D4ED8';

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const html = (value: string) => escapeHtml(value).replace(/\r?\n/g, '<br>');

function brand(value: string): string {
  return /^#[0-9a-f]{6}$/i.test(value) ? value.toUpperCase() : DEFAULT_BRAND;
}

/** Dark or light text, whichever reads better on the brand colour (WCAG relative luminance). */
function textOn(hex: string): string {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  return luminance > 0.4 ? '#111827' : '#FFFFFF';
}

function factRows(facts: EmailFact[]): string {
  return facts
    .map(
      (f) =>
        `<tr><td style="padding:6px 0;color:#4B5563;font-size:14px;">${html(f.label)}</td>` +
        `<td align="right" style="padding:6px 0;font-size:14px;color:#111827;${f.strong ? 'font-weight:700;' : ''}">${html(f.value)}</td></tr>`,
    )
    .join('');
}

export function renderEmail(content: EmailContent): { html: string; text: string } {
  const accent = brand(content.company.brandColor);
  const onAccent = textOn(accent);
  const company = content.company;
  const header = company.logoCid
    ? `<img src="cid:${escapeHtml(company.logoCid)}" alt="${escapeHtml(company.name)}" height="40" style="display:block;height:40px;max-width:200px;border:0;">`
    : `<span style="font-size:18px;font-weight:700;color:${onAccent};">${html(company.name)}</span>`;
  const contactLine = [company.phone, company.email, company.website].filter(Boolean).join('  |  ');
  const body = [
    content.greeting
      ? `<p style="margin:0 0 16px;font-size:15px;color:#111827;">${html(content.greeting)}</p>`
      : '',
    content.note
      ? `<p style="margin:0 0 16px;padding:12px 14px;background:#F3F4F6;border-left:3px solid ${accent};font-size:15px;color:#111827;">${html(content.note)}</p>`
      : '',
    ...content.paragraphs.map(
      (p) => `<p style="margin:0 0 16px;font-size:15px;line-height:22px;color:#111827;">${html(p)}</p>`,
    ),
    content.facts?.length
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 16px;border-top:1px solid #E5E7EB;border-bottom:1px solid #E5E7EB;">${factRows(content.facts)}</table>`
      : '',
    content.notice
      ? `<p style="margin:0 0 16px;font-size:13px;font-weight:600;color:#92400E;">${html(content.notice)}</p>`
      : '',
    content.payment?.length
      ? `<p style="margin:16px 0 4px;font-size:13px;font-weight:700;color:#111827;text-transform:uppercase;letter-spacing:0.5px;">Payment details</p>` +
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;">${factRows(content.payment)}</table>`
      : '',
    content.attachmentNote
      ? `<p style="margin:0 0 16px;font-size:14px;color:#4B5563;">${html(content.attachmentNote)}</p>`
      : '',
    `<p style="margin:24px 0 0;font-size:15px;color:#111827;">${content.signOff.map(html).join('<br>')}</p>`,
  ].join('');

  const document = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${html(content.title)}</title>
</head>
<body style="margin:0;padding:0;background:#F3F4F6;font-family:Arial,Helvetica,sans-serif;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${html(content.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F3F4F6;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#FFFFFF;border-radius:8px;overflow:hidden;">
<tr><td style="background:${accent};padding:20px 28px;">${header}</td></tr>
<tr><td style="padding:28px 28px 8px;">
<h1 style="margin:0 0 20px;font-size:20px;line-height:28px;color:#111827;">${html(content.title)}</h1>
${body}
</td></tr>
<tr><td style="padding:20px 28px 28px;border-top:1px solid #E5E7EB;font-size:12px;line-height:18px;color:#6B7280;">
<strong style="color:#374151;">${html(company.name)}</strong><br>
${company.addressLines.map(html).join('<br>')}${company.gstin ? `<br>GSTIN: ${html(company.gstin)}` : ''}${contactLine ? `<br>${html(contactLine)}` : ''}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  const text = [
    ...(content.greeting ? [content.greeting, ''] : []),
    ...(content.note ? [content.note, ''] : []),
    ...content.paragraphs.flatMap((p) => [p, '']),
    ...(content.facts?.length ? [...content.facts.map((f) => `${f.label}: ${f.value}`), ''] : []),
    ...(content.notice ? [content.notice, ''] : []),
    ...(content.payment?.length
      ? ['Payment details', ...content.payment.map((f) => `${f.label}: ${f.value}`), '']
      : []),
    ...(content.attachmentNote ? [content.attachmentNote, ''] : []),
    ...content.signOff,
    '',
    '--',
    company.name,
    ...company.addressLines,
    ...(company.gstin ? [`GSTIN: ${company.gstin}`] : []),
    ...(contactLine ? [contactLine] : []),
  ].join('\n');

  return { html: document, text };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-11-28" → "28 Nov 2026". */
export function displayDay(day: string | null | undefined): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day ?? '');
  return match ? `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}` : '';
}
