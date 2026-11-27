/** Shapes of the CRM API responses used by the web app (see docs/platform/API.md). */

export interface Page<T> {
  data: T[];
  meta: { page: number; pageSize: number; total: number; totalPages: number };
}

export type Scope = 'own' | 'team' | 'org';

export interface Session {
  user: { id: string; name: string; email: string };
  organization: { id: string; name: string; slug: string; timezone: string };
  permissions: Record<string, Scope>;
}

export interface UserRef {
  id: string;
  name: string;
  email?: string;
}

export type LeadStatus =
  | 'new'
  | 'assigned'
  | 'contacted'
  | 'interested'
  | 'follow_up'
  | 'quotation_sent'
  | 'negotiation'
  | 'won'
  | 'lost';
export type Priority = 'low' | 'medium' | 'high' | 'urgent';
export type LeadSource = 'qr' | 'manual' | 'import' | 'website' | 'whatsapp' | 'referral' | 'other';

export interface Lead {
  id: string;
  leadNumber: string;
  status: LeadStatus;
  priority: Priority;
  source: LeadSource;
  contactName: string;
  companyName: string | null;
  mobileE164: string | null;
  whatsappE164: string | null;
  email: string | null;
  city: string | null;
  stateCode: string | null;
  country: string;
  quantity: string | null;
  estimatedValue: string | null;
  requirement: string | null;
  lostReason: string | null;
  lastContactedAt: string | null;
  nextFollowUpAt: string | null;
  wonAt: string | null;
  createdAt: string;
  updatedAt: string;
  customerId: string | null;
  assignedTo: UserRef | null;
  createdBy: UserRef | null;
  product: { id: string; name: string; sku: string } | null;
  customer: { id: string; name: string; customerNumber: string } | null;
  qrCode: { id: string; code: string; label: string; campaign: { id: string; name: string } } | null;
}

export interface LeadActivity {
  id: string;
  type: string;
  summary: string;
  data: Record<string, unknown> | null;
  createdAt: string;
  user: UserRef | null;
}

export interface LeadAssignment {
  id: string;
  method: string;
  assignedAt: string;
  unassignedAt: string | null;
  user: UserRef;
  assignedBy: UserRef | null;
}

export interface LeadTransfer {
  id: string;
  reason: string;
  createdAt: string;
  fromUser: UserRef | null;
  toUser: UserRef;
  transferredBy: UserRef;
}

export interface FollowUp {
  id: string;
  dueAt: string;
  priority: Priority;
  channel: string;
  remarks: string | null;
  status: 'pending' | 'done' | 'cancelled';
  outcome: string | null;
  rescheduleCount: number;
  completedAt: string | null;
  isOverdue?: boolean;
  assignedTo: UserRef;
  lead: { id: string; leadNumber: string; contactName: string; companyName: string | null; mobileE164: string | null; status: LeadStatus } | null;
  customer: { id: string; customerNumber: string; name: string } | null;
}

export interface Member {
  id: string;
  name: string;
  email: string;
  status: string;
  roles: { id: string; key: string; name: string }[];
}

export interface ProductOption {
  id: string;
  name: string;
  sku: string;
  unit: string;
  sellingPrice: string;
  isActive: boolean;
}

export interface Customer {
  id: string;
  customerNumber: string;
  name: string;
  companyName: string | null;
  customerType: string;
  mobileE164: string | null;
  email: string | null;
  gstin: string | null;
  stateCode: string | null;
}

export interface Quotation {
  id: string;
  quotationNumber: string;
  revision: number;
  status: string;
  quotationDate: string;
  validUntil: string;
  grandTotal: string;
  owner: UserRef | null;
}

export interface WhatsappConversation {
  id: string;
  contactWaId: string;
  contactName: string | null;
  lastInboundAt: string | null;
  serviceWindowOpen: boolean;
}

export interface WhatsappMessage {
  id: string;
  direction: 'inbound' | 'outbound';
  type: string;
  content: { text?: string; template?: { name: string }; type?: string };
  status: string;
  errorMessage: string | null;
  createdAt: string;
  sentBy: UserRef | null;
}

export interface CampaignStats {
  scans: number;
  submissions: number;
  enquiries: number;
  leads: number;
  won: number;
  conversionPercent: number | null;
}

export interface Campaign {
  id: string;
  name: string;
  description: string | null;
  channel: string;
  startsOn: string | null;
  endsOn: string | null;
  isActive: boolean;
  landingTitle: string | null;
  landingDescription: string | null;
  thankYouMessage: string | null;
  brandColor: string | null;
  askCompany: boolean;
  askEmail: boolean;
  requireEmail: boolean;
  askCity: boolean;
  askQuantity: boolean;
  createdAt: string;
  stats: CampaignStats;
  _count?: { codes: number };
}

export interface QrCode {
  id: string;
  code: string;
  label: string;
  assignmentMode: 'manual' | 'fixed' | 'round_robin';
  scanCount: number;
  isActive: boolean;
  publicUrl: string;
  product: { id: string; name: string; sku: string } | null;
  fixedAssignee: UserRef | null;
  _count: { submissions: number; leads: number };
}

export interface QrSubmission {
  id: string;
  enquiryNumber: string;
  name: string;
  mobileE164: string;
  email: string | null;
  isDuplicate: boolean;
  whatsappConsent: boolean;
  createdAt: string;
  qrCode: { id: string; code: string; label: string };
  lead: { id: string; leadNumber: string; status: LeadStatus; assignedTo: UserRef | null } | null;
}

export interface Notification {
  id: string;
  type: string;
  title: string;
  body: string | null;
  entityType: string | null;
  entityId: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface PublicForm {
  code: string;
  organizationName: string;
  campaignName: string;
  landing: {
    title: string;
    description: string | null;
    brandColor: string | null;
    fields: { company: boolean; email: boolean; emailRequired: boolean; city: boolean; quantity: boolean };
  };
  product: {
    name: string;
    description: string | null;
    unit: string;
    specifications: { attribute: string; value: string; unit: string | null }[];
  } | null;
  formToken: string;
}
