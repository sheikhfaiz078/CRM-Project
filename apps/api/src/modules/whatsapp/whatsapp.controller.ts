import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  type RawBodyRequest,
} from '@nestjs/common';
import { ApiExcludeEndpoint, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { WhatsappMessage } from '@crm/db';
import type { Request, Response } from 'express';
import { z } from 'zod';
import type { AuthContext } from '../../common/request-context';
import { idParam } from '../../common/schemas';
import { Ctx, Public, RequirePermission } from '../access/access.decorators';
import { sendFile } from '../files/files';
import { WhatsappWebhookService } from './whatsapp-webhook.service';
import {
  accountBody,
  conversationsQuery,
  messageLogQuery,
  replyBody,
  sendBody,
  sendDocumentBody,
  updateConversationBody,
  WhatsappService,
} from './whatsapp.service';

type IdParam = z.infer<typeof idParam>;

/** 202 Accepted when Meta was temporarily unavailable and the message waits for an automatic retry. */
function accepted(res: Response, message: WhatsappMessage) {
  if (message.status === 'queued') {
    res.status(202);
  }
  return message;
}

const SEND_RULES =
  'Opted-out contacts are refused (422 CONTACT_OPTED_OUT). Free-form text needs an open 24-hour window ' +
  '(422 OUTSIDE_SERVICE_WINDOW); otherwise use an approved template, which outside the window also needs a ' +
  'recorded opt-in (422 OPT_IN_REQUIRED). Permanent Meta errors return 502 and are recorded as failed; ' +
  'temporary ones (rate limits, outages) return 202 with status "queued" and are retried automatically.';

@ApiTags('WhatsApp')
@Controller('whatsapp')
export class WhatsappController {
  constructor(private readonly whatsapp: WhatsappService) {}

  @Get('account')
  @RequirePermission('whatsapp.read')
  @ApiOperation({ summary: 'Connected WhatsApp Business account (never includes tokens or secrets)' })
  account(@Ctx() ctx: AuthContext) {
    return this.whatsapp.getAccount(ctx);
  }

  @Put('account')
  @RequirePermission('whatsapp.configure')
  @ApiOperation({ summary: 'Connect or replace the WhatsApp Business account; secrets are stored encrypted' })
  save(@Ctx() ctx: AuthContext, @Body({ schema: accountBody }) body: z.infer<typeof accountBody>) {
    return this.whatsapp.saveAccount(ctx, body);
  }

  @Post('account/verify')
  @RequirePermission('whatsapp.configure')
  @HttpCode(200)
  @ApiOperation({ summary: "Check the connection with Meta and record Meta's reported status" })
  verify(@Ctx() ctx: AuthContext) {
    return this.whatsapp.verifyAccount(ctx);
  }

  @Delete('account')
  @RequirePermission('whatsapp.configure')
  @HttpCode(204)
  @ApiOperation({ summary: 'Disconnect the WhatsApp account (conversations are deleted with it)' })
  async remove(@Ctx() ctx: AuthContext): Promise<void> {
    await this.whatsapp.removeAccount(ctx);
  }

  @Get('templates')
  @RequirePermission('whatsapp.read')
  @ApiOperation({
    summary: 'Message templates, their Meta approval status and the values they need',
    description:
      '"parameters" lists the body placeholders in order; "sendable" is false for templates the CRM cannot fill.',
  })
  templates(@Ctx() ctx: AuthContext) {
    return this.whatsapp.listTemplates(ctx);
  }

  @Post('templates/sync')
  @RequirePermission('whatsapp.configure')
  @HttpCode(200)
  @ApiOperation({ summary: 'Download templates and approval status from Meta' })
  sync(@Ctx() ctx: AuthContext) {
    return this.whatsapp.syncTemplates(ctx);
  }

  @Get('inbox-summary')
  @RequirePermission('whatsapp.read')
  @ApiOperation({ summary: 'Unread, assigned-to-me, unassigned and queued counts for the inbox' })
  summary(@Ctx() ctx: AuthContext) {
    return this.whatsapp.inboxSummary(ctx);
  }

  @Get('conversations')
  @RequirePermission('whatsapp.read')
  @ApiOperation({
    summary: 'Inbox: conversations with their last message and 24-hour window state',
    description:
      'Scope own: conversations assigned to you or about your leads; team: also your team and unassigned ones.',
  })
  conversations(
    @Ctx() ctx: AuthContext,
    @Query({ schema: conversationsQuery }) query: z.infer<typeof conversationsQuery>,
  ) {
    return this.whatsapp.listConversations(ctx, query);
  }

  @Get('conversations/:id')
  @RequirePermission('whatsapp.read')
  @ApiOperation({ summary: 'One conversation with its consent state and what the caller may do' })
  conversation(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.whatsapp.conversation(ctx, params.id);
  }

  @Patch('conversations/:id')
  @RequirePermission('whatsapp.assign')
  @ApiOperation({ summary: 'Assign a conversation or link it to a lead or customer' })
  updateConversation(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: updateConversationBody }) body: z.infer<typeof updateConversationBody>,
  ) {
    return this.whatsapp.updateConversation(ctx, params.id, body);
  }

  @Post('conversations/:id/read')
  @RequirePermission('whatsapp.read')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mark a conversation as read in the inbox' })
  read(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.whatsapp.markRead(ctx, params.id);
  }

  @Get('conversations/:id/messages')
  @RequirePermission('whatsapp.read')
  @ApiOperation({ summary: 'The latest 300 messages of a conversation with delivery status' })
  messages(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.whatsapp.messages(ctx, params.id);
  }

  @Post('conversations/:id/messages')
  @RequirePermission('whatsapp.send')
  @ApiOperation({
    summary: 'Reply in a conversation (text inside the 24-hour window, otherwise a template)',
    description: SEND_RULES,
  })
  reply(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: replyBody }) body: z.infer<typeof replyBody>,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.whatsapp.reply(ctx, params.id, body).then((message) => accepted(res, message));
  }

  @Get('messages')
  @RequirePermission('whatsapp.read')
  @ApiOperation({ summary: 'Message log: every message in scope with status, attempts and errors' })
  log(@Ctx() ctx: AuthContext, @Query({ schema: messageLogQuery }) query: z.infer<typeof messageLogQuery>) {
    return this.whatsapp.messageLog(ctx, query);
  }

  @Post('messages')
  @RequirePermission('whatsapp.send')
  @ApiOperation({ summary: 'Send a WhatsApp message to a lead, customer or number', description: SEND_RULES })
  send(
    @Ctx() ctx: AuthContext,
    @Body({ schema: sendBody }) body: z.infer<typeof sendBody>,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.whatsapp.send(ctx, body).then((message) => accepted(res, message));
  }

  @Post('messages/:id/retry')
  @RequirePermission('whatsapp.send')
  @HttpCode(200)
  @ApiOperation({ summary: 'Send a failed message again (rules are checked again)' })
  retry(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.whatsapp.retry(ctx, params.id).then((message) => accepted(res, message));
  }

  @Get('messages/:id/media')
  @RequirePermission('whatsapp.read')
  @ApiOperation({ summary: 'Download a photo, document or voice note the customer sent' })
  async media(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Res() res: Response,
  ): Promise<void> {
    const file = await this.whatsapp.media(ctx, params.id);
    sendFile(res, file, file.contentType.startsWith('image/') ? 'inline' : 'attachment');
  }

  @Post('documents')
  @RequirePermission('whatsapp.send')
  @ApiOperation({
    summary: 'Send a quotation, proforma, tax invoice or credit/debit note PDF on WhatsApp',
    description:
      'Goes to the customer of the document unless "phone" is given. Inside the 24-hour window it is sent as a ' +
      'document; outside it, give an approved template with a DOCUMENT header. Sending a draft quotation marks it sent. ' +
      SEND_RULES,
  })
  sendDocument(
    @Ctx() ctx: AuthContext,
    @Body({ schema: sendDocumentBody }) body: z.infer<typeof sendDocumentBody>,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.whatsapp.sendDocument(ctx, body).then((message) => accepted(res, message));
  }
}

const accountParam = z.object({ accountId: z.uuid() });
const verifyQuery = z.object({
  'hub.mode': z.string().optional(),
  'hub.verify_token': z.string().optional(),
  'hub.challenge': z.string().max(200).optional(),
});

/** Called by Meta. Authenticated by the verify token (GET) and the X-Hub-Signature-256 HMAC (POST). */
@ApiTags('Webhooks')
@SkipThrottle()
@Controller('webhooks/whatsapp')
export class WhatsappWebhookController {
  constructor(private readonly webhooks: WhatsappWebhookService) {}

  @Get(':accountId')
  @Public()
  @ApiOperation({ summary: 'Meta webhook verification handshake' })
  async verify(
    @Param({ schema: accountParam }) params: z.infer<typeof accountParam>,
    @Query({ schema: verifyQuery }) query: z.infer<typeof verifyQuery>,
    @Res() res: Response,
  ): Promise<void> {
    const challenge = await this.webhooks.verify(
      params.accountId,
      query['hub.mode'],
      query['hub.verify_token'],
      query['hub.challenge'],
    );
    res.status(200).type('text/plain').send(challenge);
  }

  @Post(':accountId')
  @Public()
  @HttpCode(200)
  @ApiExcludeEndpoint()
  receive(
    @Param({ schema: accountParam }) params: z.infer<typeof accountParam>,
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-hub-signature-256') signature: string | undefined,
  ) {
    return this.webhooks.receive(params.accountId, req.rawBody, signature);
  }
}
