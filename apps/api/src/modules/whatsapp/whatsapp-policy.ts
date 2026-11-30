/**
 * WhatsApp Business rules that do not need the database: the 24-hour customer-service window,
 * template parameters, which Meta errors are temporary, retry timing and opt-out keywords.
 * Kept free of NestJS and Prisma so it can be unit-tested directly.
 */

export const SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Free-form messages (text, documents) are allowed only within 24 hours of the customer's last message. */
export function serviceWindowOpen(lastInboundAt: Date | null | undefined, now = Date.now()): boolean {
  return Boolean(lastInboundAt && now - lastInboundAt.getTime() < SERVICE_WINDOW_MS);
}

/** When the window closes (null when it is closed). */
export function serviceWindowEndsAt(lastInboundAt: Date | null | undefined, now = Date.now()): Date | null {
  return serviceWindowOpen(lastInboundAt, now) && lastInboundAt
    ? new Date(lastInboundAt.getTime() + SERVICE_WINDOW_MS)
    : null;
}

// ── Templates ───────────────────────────────────────────────────────────────────────────────

interface Component {
  type?: string;
  format?: string;
  text?: string;
  buttons?: { type?: string; url?: string; text?: string }[];
}

export interface TemplateShape {
  /** Placeholders of the body in the order their values must be given ("1", "2" or names). */
  bodyPlaceholders: string[];
  /** Named parameters ({{customer_name}}) instead of positional ones ({{1}}). */
  named: boolean;
  /** Header kind: NONE, TEXT, DOCUMENT, IMAGE, VIDEO, LOCATION. */
  header: string;
  /** The body text with placeholders, for previews. */
  bodyText: string;
  /** Set when the template needs values this CRM cannot supply yet. */
  unsupported: string | null;
}

const PLACEHOLDER = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;

function placeholders(text: string | undefined): string[] {
  const found: string[] = [];
  for (const match of (text ?? '').matchAll(PLACEHOLDER)) {
    if (!found.includes(match[1])) found.push(match[1]);
  }
  return found;
}

/** Reads the components Meta returns for a template. */
export function templateShape(components: unknown): TemplateShape {
  const list: Component[] = Array.isArray(components)
    ? components.filter((c): c is Component => typeof c === 'object' && c !== null)
    : [];
  const kind = (c: Component) => String(c.type ?? '').toUpperCase();
  const header = list.find((c) => kind(c) === 'HEADER');
  const body = list.find((c) => kind(c) === 'BODY');
  const buttons = list.find((c) => kind(c) === 'BUTTONS');

  let bodyPlaceholders = placeholders(body?.text);
  const named = bodyPlaceholders.some((p) => !/^\d+$/.test(p));
  if (!named) {
    bodyPlaceholders = [...bodyPlaceholders].sort((a, b) => Number(a) - Number(b));
  }
  const headerFormat = header ? String(header.format ?? 'TEXT').toUpperCase() : 'NONE';

  let unsupported: string | null = null;
  if (headerFormat === 'TEXT' && placeholders(header?.text).length > 0) {
    unsupported = 'its header has a variable';
  } else if (['IMAGE', 'VIDEO', 'LOCATION'].includes(headerFormat)) {
    unsupported = `its header is ${headerFormat.toLowerCase()}`;
  } else if (
    buttons?.buttons?.some(
      (b) =>
        (String(b.type).toUpperCase() === 'URL' && placeholders(b.url).length > 0) ||
        ['OTP', 'COPY_CODE', 'CATALOG', 'MPM', 'FLOW'].includes(String(b.type).toUpperCase()),
    )
  ) {
    unsupported = 'it has a button that needs a value';
  }
  return { bodyPlaceholders, named, header: headerFormat, bodyText: body?.text ?? '', unsupported };
}

/**
 * Checks the values for a template body. Meta rejects empty values, line breaks, tabs and more than
 * four spaces in a row (error 132018), and a wrong number of values (132000).
 */
export function templateParameterProblem(shape: TemplateShape, values: string[]): string | null {
  if (values.length !== shape.bodyPlaceholders.length) {
    const wanted = shape.bodyPlaceholders.map((p) => `{{${p}}}`).join(', ');
    return shape.bodyPlaceholders.length === 0
      ? `this template takes no values, but ${values.length} were given`
      : `this template needs ${shape.bodyPlaceholders.length} value${shape.bodyPlaceholders.length === 1 ? '' : 's'} (${wanted}), but ${values.length} ${values.length === 1 ? 'was' : 'were'} given`;
  }
  const index = values.findIndex((v) => v.trim() === '' || /[\n\t]| {5,}/.test(v));
  if (index >= 0) {
    return `value ${index + 1} must not be empty or contain line breaks, tabs or more than four spaces in a row`;
  }
  return null;
}

/** The body as the customer sees it, for the conversation history. */
export function renderTemplateBody(shape: TemplateShape, values: string[]): string {
  return shape.bodyText.replace(PLACEHOLDER, (whole, name: string) => {
    const index = shape.bodyPlaceholders.indexOf(name);
    return index >= 0 && values[index] !== undefined ? values[index] : whole;
  });
}

/** The `template` object of a Cloud API message. */
export function templateMessage(
  shape: TemplateShape,
  template: { name: string; language: string; bodyParameters: string[] },
  document?: { id: string; filename: string },
) {
  const components: Record<string, unknown>[] = [];
  if (document) {
    components.push({ type: 'header', parameters: [{ type: 'document', document }] });
  }
  if (template.bodyParameters.length > 0) {
    components.push({
      type: 'body',
      parameters: template.bodyParameters.map((text, i) =>
        shape.named
          ? { type: 'text', parameter_name: shape.bodyPlaceholders[i], text }
          : { type: 'text', text },
      ),
    });
  }
  return {
    name: template.name,
    language: { code: template.language },
    ...(components.length ? { components } : {}),
  };
}

// ── Failures and retries ────────────────────────────────────────────────────────────────────

/**
 * Meta error codes that mean "not processed, try again later": temporary unavailability and rate
 * limits. Anything else (invalid number, closed window, template problems) is permanent.
 * https://developers.facebook.com/docs/whatsapp/cloud-api/support/error-codes
 */
const TEMPORARY_CODES = new Set([
  '1', // API unknown
  '2', // API service temporarily unavailable
  '4', // API too many calls
  '80007', // rate limit hit
  '130429', // Cloud API throughput reached
  '131000', // something went wrong
  '131016', // service unavailable
  '131056', // too many messages to this number in a short time
  '133004', // server temporarily unavailable
]);

/** Our own codes for failures before Meta answered. */
export const NETWORK_NOT_SENT = 'NETWORK';
export const NETWORK_UNCERTAIN = 'NETWORK_UNCERTAIN';

/**
 * Whether resending is safe and useful. A request that reached Meta but got no answer
 * (NETWORK_UNCERTAIN, e.g. a timeout) may have been delivered, so it is never retried
 * automatically: a person checks and resends.
 */
export function isTemporaryFailure(status: number, code: string): boolean {
  if (code === NETWORK_UNCERTAIN) return false;
  if (code === NETWORK_NOT_SENT) return true;
  return TEMPORARY_CODES.has(code) || status === 429 || status >= 500;
}

/** Waits before automatic attempt 2, 3, 4 and 5. After the fifth attempt the message is failed. */
export const RETRY_DELAYS_MS = [30_000, 2 * 60_000, 10 * 60_000, 30 * 60_000];
export const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1;

/** When to try again after `attempts` attempts, or null to give up. */
export function nextRetryAt(attempts: number, now = new Date()): Date | null {
  const delay = RETRY_DELAYS_MS[attempts - 1];
  return delay === undefined ? null : new Date(now.getTime() + delay);
}

// ── Opt-in and opt-out keywords ─────────────────────────────────────────────────────────────

const OPT_OUT = new Set(['STOP', 'STOP ALL', 'STOP PROMOTIONS', 'UNSUBSCRIBE', 'OPT OUT', 'OPTOUT']);
const OPT_IN = new Set(['START', 'SUBSCRIBE', 'UNSTOP', 'OPT IN', 'OPTIN', 'RESUME PROMOTIONS']);

/** A message that is only an opt-out or opt-in keyword ("Stop", "STOP!", "Opt out"). */
export function consentKeyword(text: string | undefined): 'opted_out' | 'opted_in' | null {
  const word = (text ?? '')
    .toUpperCase()
    .replace(/[^A-Z ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (OPT_OUT.has(word)) return 'opted_out';
  if (OPT_IN.has(word)) return 'opted_in';
  return null;
}

// ── Inbound messages ────────────────────────────────────────────────────────────────────────

export interface InboundMessage {
  id: string;
  from: string;
  timestamp: string;
  type: string;
  context?: { id?: string };
  text?: { body?: string };
  image?: InboundMedia;
  video?: InboundMedia;
  audio?: InboundMedia;
  sticker?: InboundMedia;
  document?: InboundMedia & { filename?: string };
  location?: { latitude?: number; longitude?: number; name?: string; address?: string };
  contacts?: { name?: { formatted_name?: string }; phones?: { phone?: string }[] }[];
  button?: { text?: string; payload?: string };
  interactive?: {
    type?: string;
    button_reply?: { id?: string; title?: string };
    list_reply?: { id?: string; title?: string; description?: string };
  };
  reaction?: { message_id?: string; emoji?: string };
}

interface InboundMedia {
  id?: string;
  mime_type?: string;
  sha256?: string;
  caption?: string;
}

const MEDIA_TYPES = ['image', 'video', 'audio', 'sticker', 'document'] as const;
type StoredType =
  | 'text'
  | 'image'
  | 'video'
  | 'audio'
  | 'sticker'
  | 'document'
  | 'location'
  | 'contacts'
  | 'interactive'
  | 'reaction'
  | 'other';

/** Turns a webhook message into what is stored: the type, the content and a one-line preview. */
export function parseInbound(message: InboundMessage): {
  type: StoredType;
  content: Record<string, unknown>;
  text: string;
} {
  const replyTo = message.context?.id ? { replyTo: message.context.id } : {};
  if (message.type === 'text') {
    const text = message.text?.body ?? '';
    return { type: 'text', content: { text, ...replyTo }, text };
  }
  const mediaType = MEDIA_TYPES.find((t) => t === message.type);
  if (mediaType) {
    const media = message[mediaType] ?? {};
    const caption = media.caption ?? '';
    const fileName = mediaType === 'document' ? (message.document?.filename ?? null) : null;
    return {
      type: mediaType,
      content: {
        media: { id: media.id ?? null, mimeType: media.mime_type ?? null, fileName },
        ...(caption ? { text: caption } : {}),
        ...replyTo,
      },
      text: caption || fileName || `(${mediaType})`,
    };
  }
  if (message.type === 'location') {
    const l = message.location ?? {};
    return {
      type: 'location',
      content: { location: l, ...replyTo },
      text: [l.name, l.address].filter(Boolean).join(', ') || '(location)',
    };
  }
  if (message.type === 'contacts') {
    const names = (message.contacts ?? []).map((c) => c.name?.formatted_name).filter(Boolean);
    return {
      type: 'contacts',
      content: { contacts: message.contacts ?? [], ...replyTo },
      text: names.length ? `Contact: ${names.join(', ')}` : '(contact card)',
    };
  }
  if (message.type === 'button') {
    const text = message.button?.text ?? '';
    return {
      type: 'interactive',
      content: { text, payload: message.button?.payload ?? null, ...replyTo },
      text,
    };
  }
  if (message.type === 'interactive') {
    const reply = message.interactive?.button_reply ?? message.interactive?.list_reply;
    const text = reply?.title ?? '';
    return { type: 'interactive', content: { text, replyId: reply?.id ?? null, ...replyTo }, text };
  }
  if (message.type === 'reaction') {
    return {
      type: 'reaction',
      content: { emoji: message.reaction?.emoji ?? '', reactedTo: message.reaction?.message_id ?? null },
      text: 'Reacted to a message',
    };
  }
  return { type: 'other', content: { type: message.type, ...replyTo }, text: `(${message.type})` };
}
