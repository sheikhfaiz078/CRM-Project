import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  type RawBodyRequest,
} from '@nestjs/common';
import { ApiExcludeEndpoint, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { z } from 'zod';
import type { AuthContext } from '../../common/request-context';
import { idParam } from '../../common/schemas';
import { Ctx, Public, RequirePermission } from '../access/access.decorators';
import { accountBody, conversationsQuery, sendBody, WhatsappService } from './whatsapp.service';

type IdParam = z.infer<typeof idParam>;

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
  @ApiOperation({ summary: 'Message templates and their Meta approval status' })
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

  @Get('conversations')
  @RequirePermission('whatsapp.read')
  @ApiOperation({ summary: 'Inbox: conversations with their last message and 24-hour window state' })
  conversations(
    @Ctx() ctx: AuthContext,
    @Query({ schema: conversationsQuery }) query: z.infer<typeof conversationsQuery>,
  ) {
    return this.whatsapp.listConversations(ctx, query);
  }

  @Get('conversations/:id/messages')
  @RequirePermission('whatsapp.read')
  @ApiOperation({ summary: 'Messages of a conversation with delivery status' })
  messages(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.whatsapp.messages(ctx, params.id);
  }

  @Post('messages')
  @RequirePermission('whatsapp.send')
  @ApiOperation({
    summary: 'Send a WhatsApp message to a lead, customer or number',
    description:
      'Opted-out contacts are refused (422 CONTACT_OPTED_OUT). Free-form text needs an open 24-hour window ' +
      '(422 OUTSIDE_SERVICE_WINDOW); otherwise use an approved template. Meta errors return 502 and are recorded.',
  })
  send(@Ctx() ctx: AuthContext, @Body({ schema: sendBody }) body: z.infer<typeof sendBody>) {
    return this.whatsapp.send(ctx, body);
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
  constructor(private readonly whatsapp: WhatsappService) {}

  @Get(':accountId')
  @Public()
  @ApiOperation({ summary: 'Meta webhook verification handshake' })
  async verify(
    @Param({ schema: accountParam }) params: z.infer<typeof accountParam>,
    @Query({ schema: verifyQuery }) query: z.infer<typeof verifyQuery>,
    @Res() res: Response,
  ): Promise<void> {
    const challenge = await this.whatsapp.verifyWebhook(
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
    return this.whatsapp.receiveWebhook(params.accountId, req.rawBody, signature);
  }
}
