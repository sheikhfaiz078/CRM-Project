import type { LeadSource, LeadStatus, Priority } from './types';

const ZONE = 'Asia/Kolkata';

export function formatDate(value: string | null | undefined, timeZone = ZONE): string {
  if (!value) return '';
  return new Intl.DateTimeFormat('en-IN', { timeZone, day: 'numeric', month: 'short', year: 'numeric' }).format(
    new Date(value),
  );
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

/** "₹1,85,000.00" in Indian digit grouping. */
export function formatMoney(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(Number(value));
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
