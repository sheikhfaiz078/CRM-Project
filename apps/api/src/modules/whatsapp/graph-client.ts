import { Inject, Injectable } from '@nestjs/common';
import { ENV, type Env } from '../../config/env';

export class GraphApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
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

/** Minimal client for the WhatsApp Business Cloud API (Meta Graph API). */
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
    } catch {
      throw new GraphApiError(0, 'NETWORK', 'Could not reach the WhatsApp Cloud API');
    }
    const json = (await response.json().catch(() => ({}))) as { error?: { code?: number; message?: string } };
    if (!response.ok) {
      throw new GraphApiError(
        response.status,
        String(json.error?.code ?? response.status),
        json.error?.message ?? 'Request failed',
      );
    }
    return json as T;
  }
}
