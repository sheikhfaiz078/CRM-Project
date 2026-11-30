import type { LeadSource, LeadStatus, Priority } from './types';

const ZONE = 'Asia/Kolkata';

export function formatDate(value: string | null | undefined, timeZone = ZONE): string {
  if (!value) return '';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value));
}

export function formatDateTime(value: string | null | undefined, timeZone = ZONE): string {
  if (!value) return '';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value));
}

/**
 * "₹1,85,000.00" in Indian digit grouping, built from the decimal string the API sends (never
 * through floating point, so every paisa shown is the stored amount).
 */
export function formatMoney(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  const amount = formatAmount(String(value));
  return amount.startsWith('-') ? `-₹${amount.slice(1)}` : `₹${amount}`;
}

/** "1180000.5" → "11,80,000.50". */
export function formatAmount(value: string): string {
  const trimmed = value.trim();
  const negative = trimmed.startsWith('-');
  const [whole = '0', fraction = ''] = trimmed.replace(/^-/, '').split('.');
  const digits = whole.replace(/^0+(?=\d)/, '') || '0';
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
  return `${negative ? '-' : ''}${grouped}.${fraction.padEnd(2, '0').slice(0, 2)}`;
}

/** Today's date (YYYY-MM-DD) in the organisation's time zone. */
export function todayIn(timeZone = ZONE): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/** "6.000" → "6", "2.500" → "2.5". */
export function formatQuantity(value: string | null | undefined): string {
  if (!value) return '';
  return value.includes('.') ? value.replace(/0+$/, '').replace(/\.$/, '') : value;
}

/** +919876543210 → +91 98765 43210 */
export function formatPhone(value: string | null | undefined): string {
  if (!value) return '';
  const match = /^\+91(\d{5})(\d{5})$/.exec(value);
  return match ? `+91 ${match[1]} ${match[2]}` : value;
}

export const STATUS_LABELS: Record<LeadStatus, string> = {
  new: 'New',
  assigned: 'Assigned',
  contacted: 'Contacted',
  interested: 'Interested',
  follow_up: 'Follow-up',
  quotation_sent: 'Quotation sent',
  negotiation: 'Negotiation',
  won: 'Won',
  lost: 'Lost',
};

export const PRIORITY_LABELS: Record<Priority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
};

export const SOURCE_LABELS: Record<LeadSource, string> = {
  qr: 'QR enquiry',
  manual: 'Manual',
  import: 'Import',
  website: 'Website',
  whatsapp: 'WhatsApp',
  referral: 'Referral',
  other: 'Other',
};

export const CUSTOMER_TYPE_LABELS: Record<string, string> = {
  b2b: 'Business (B2B)',
  b2c: 'Individual (B2C)',
  dealer: 'Dealer',
  institution: 'Institution',
  government: 'Government',
};

export const CHANNEL_LABELS: Record<string, string> = {
  call: 'Call',
  whatsapp: 'WhatsApp',
  email: 'E-mail',
  visit: 'Visit',
  meeting: 'Meeting',
  other: 'Other',
};

export const CAMPAIGN_CHANNEL_LABELS: Record<string, string> = {
  exhibition: 'Exhibition',
  website: 'Website',
  brochure: 'Brochure',
  advertisement: 'Advertisement',
  packaging: 'Packaging',
  store: 'Store',
  other: 'Other',
};

export const ASSIGNMENT_LABELS: Record<string, string> = {
  manual: 'Assigned',
  round_robin: 'Round-robin',
  fixed: 'QR code owner',
  transfer: 'Transfer',
  import: 'Import',
};

/** GST state codes (used for addresses and place of supply). */
export const INDIAN_STATES: { code: string; name: string }[] = [
  { code: '01', name: 'Jammu and Kashmir' },
  { code: '02', name: 'Himachal Pradesh' },
  { code: '03', name: 'Punjab' },
  { code: '04', name: 'Chandigarh' },
  { code: '05', name: 'Uttarakhand' },
  { code: '06', name: 'Haryana' },
  { code: '07', name: 'Delhi' },
  { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '10', name: 'Bihar' },
  { code: '11', name: 'Sikkim' },
  { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' },
  { code: '14', name: 'Manipur' },
  { code: '15', name: 'Mizoram' },
  { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' },
  { code: '18', name: 'Assam' },
  { code: '19', name: 'West Bengal' },
  { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' },
  { code: '22', name: 'Chhattisgarh' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '24', name: 'Gujarat' },
  { code: '26', name: 'Dadra and Nagar Haveli and Daman and Diu' },
  { code: '27', name: 'Maharashtra' },
  { code: '29', name: 'Karnataka' },
  { code: '30', name: 'Goa' },
  { code: '31', name: 'Lakshadweep' },
  { code: '32', name: 'Kerala' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '34', name: 'Puducherry' },
  { code: '35', name: 'Andaman and Nicobar Islands' },
  { code: '36', name: 'Telangana' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '38', name: 'Ladakh' },
];

export function stateName(code: string | null | undefined): string {
  if (!code) return '';
  return INDIAN_STATES.find((state) => state.code === code)?.name ?? code;
}
