import { setTimeout as sleep } from 'node:timers/promises';
import { Inject, Injectable } from '@nestjs/common';
import { ENV, type Env } from '../../config/env';
import { isTemporaryFailure, NETWORK_NOT_SENT, NETWORK_UNCERTAIN } from './whatsapp-policy';

export class GraphApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }

  /** Meta did not process the request and asked us (or would want us) to try again later. */
  get temporary(): boolean {
    return isTemporaryFailure(this.status, this.code);
  }
}

export interface GraphTemplate {
  id: string;
  name: string;
  language: string;
  status: string;
  category: string;
  components: unknown[];
}

/** Errors from fetch() that happen before the request reaches Meta, so nothing was sent. */
const NOT_SENT_CAUSES = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
]);

function networkError(error: unknown): GraphApiError {
  const cause = (error as { cause?: { code?: string } })?.cause?.code;
  if (cause && NOT_SENT_CAUSES.has(cause)) {
    return new GraphApiError(0, NETWORK_NOT_SENT, 'Could not reach the WhatsApp Cloud API');
  }
  const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
  return new GraphApiError(
    0,
    NETWORK_UNCERTAIN,
    timedOut
      ? 'The WhatsApp Cloud API did not answer in time; the message may or may not have been sent'
      : 'The connection to the WhatsApp Cloud API broke; the message may or may not have been sent',
  );
}

const MAX_MEDIA_BYTES = 25 * 1024 * 1024;

/** Minimal client for the WhatsApp Business Cloud API (Meta Graph API). Tokens are passed per call. */
@Injectable()
export class WhatsappGraphClient {
  constructor(@Inject(ENV) private readonly env: Env) {}

  getPhoneNumber(phoneNumberId: string, token: string) {
    return this.request<{
      id: string;
      display_phone_number?: string;
      verified_name?: string;
      code_verification_status?: string;
      quality_rating?: string;
    }>(
      'GET',
      `${phoneNumberId}?fields=display_phone_number,verified_name,code_verification_status,quality_rating`,
      token,
    );
  }

  async listTemplates(wabaId: string, token: string): Promise<GraphTemplate[]> {
    const templates: GraphTemplate[] = [];
    let path: string | undefined =
      `${wabaId}/message_templates?fields=id,name,language,status,category,components&limit=100`;
    for (let page = 0; path && page < 20; page++) {
      const response: { data: GraphTemplate[]; paging?: { next?: string } } = await this.request(
        'GET',
        path,
        token,
      );
      templates.push(...response.data);
      path = response.paging?.next
        ? response.paging.next.replace(/^https?:\/\/[^/]+\/v[\d.]+\//, '')
        : undefined;
    }
    return templates;
  }

  sendMessage(phoneNumberId: string, token: string, payload: Record<string, unknown>) {
    return this.request<{ messages?: { id: string }[] }>('POST', `${phoneNumberId}/messages`, token, {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      ...payload,
    });
  }

  /**
   * Uploads a file to Meta's media store; the returned id is used in a document message. Uploading
   * twice only stores the file twice, so temporary failures are retried here (up to 3 attempts).
   */
  async uploadMedia(
    phoneNumberId: string,
    token: string,
    file: { fileName: string; contentType: string; content: Buffer },
  ): Promise<{ id: string }> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.uploadOnce(phoneNumberId, token, file);
      } catch (error) {
        const retry = error instanceof GraphApiError && (error.temporary || error.code === NETWORK_UNCERTAIN);
        if (!retry || attempt >= 3) throw error;
        await sleep(attempt * 500);
      }
    }
  }

  /** Where to download an inbound media file (the URL is valid for a few minutes). */
  getMedia(mediaId: string, token: string) {
    return this.request<{ url: string; mime_type?: string; file_size?: number }>('GET', mediaId, token);
  }

  /** Downloads inbound media. The URL must come from getMedia (Meta's CDN needs the same token). */
  async downloadMedia(url: string, token: string): Promise<{ content: Buffer; contentType: string }> {
    const target = new URL(url);
    const graphHost = new URL(this.env.WHATSAPP_GRAPH_BASE_URL).host;
    const metaHost = /(^|\.)(fbsbx\.com|facebook\.com|whatsapp\.net)$/.test(target.hostname);
    if (!(target.host === graphHost || (target.protocol === 'https:' && metaHost))) {
      throw new GraphApiError(0, 'MEDIA_URL_REJECTED', 'Meta returned an unexpected media address');
    }
    let response: Response;
    try {
      response = await fetch(target, {
        headers: { Authorization: `Bearer ${token}` },
        redirect: 'error',
        signal: AbortSignal.timeout(30_000),
      });
    } catch (error) {
      throw networkError(error);
    }
    const length = Number(response.headers.get('content-length') ?? 0);
    if (!response.ok || length > MAX_MEDIA_BYTES) {
      throw new GraphApiError(
        response.status,
        String(response.status),
        length > MAX_MEDIA_BYTES ? 'The file is larger than 25 MB' : 'Downloading the file failed',
      );
    }
    const content = Buffer.from(await response.arrayBuffer());
    if (content.length > MAX_MEDIA_BYTES) {
      throw new GraphApiError(413, '413', 'The file is larger than 25 MB');
    }
    return { content, contentType: response.headers.get('content-type') ?? 'application/octet-stream' };
  }

  private async uploadOnce(
    phoneNumberId: string,
    token: string,
    file: { fileName: string; contentType: string; content: Buffer },
  ): Promise<{ id: string }> {
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('type', file.contentType);
    form.append('file', new Blob([new Uint8Array(file.content)], { type: file.contentType }), file.fileName);
    let response: Response;
    try {
      response = await fetch(
        `${this.env.WHATSAPP_GRAPH_BASE_URL}/${this.env.WHATSAPP_GRAPH_VERSION}/${phoneNumberId}/media`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: form,
          signal: AbortSignal.timeout(30_000),
        },
      );
    } catch (error) {
      throw networkError(error);
    }
    const json = (await response.json().catch(() => ({}))) as {
      id?: string;
      error?: { code?: number; message?: string };
    };
    if (!response.ok || !json.id) {
      throw new GraphApiError(
        response.status,
        String(json.error?.code ?? response.status),
        json.error?.message ?? 'Media upload failed',
      );
    }
    return { id: json.id };
  }

  private async request<T>(method: 'GET' | 'POST', path: string, token: string, body?: unknown): Promise<T> {
    let response: Response;
    try {
      response = await fetch(
        `${this.env.WHATSAPP_GRAPH_BASE_URL}/${this.env.WHATSAPP_GRAPH_VERSION}/${path}`,
        {
          method,
          headers: {
            Authorization: `Bearer ${token}`,
            ...(body ? { 'Content-Type': 'application/json' } : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(15_000),
        },
      );
    } catch (error) {
      throw networkError(error);
    }
    const json = (await response.json().catch(() => ({}))) as {
      error?: { code?: number; message?: string; error_data?: { details?: string } };
    };
    if (!response.ok) {
      const details = json.error?.error_data?.details;
      throw new GraphApiError(
        response.status,
        String(json.error?.code ?? response.status),
        [json.error?.message ?? 'Request failed', details].filter(Boolean).join(': '),
      );
    }
    return json as T;
  }
}
