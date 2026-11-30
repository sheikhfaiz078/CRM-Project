import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import type { AuthContext } from '../../common/request-context';
import { idParam } from '../../common/schemas';
import { Ctx, RequirePermission } from '../access/access.decorators';
import { documentEmailBody, EmailService, emailListQuery, sendEmailBody } from './email.service';

@ApiTags('E-mail')
@Controller('emails')
export class EmailController {
  constructor(private readonly emails: EmailService) {}

  @Get()
  @RequirePermission('email.read')
  @ApiOperation({
    summary: 'E-mail log with delivery status (sent, delivered, delayed, bounced, complained, failed)',
  })
  list(@Ctx() ctx: AuthContext, @Query({ schema: emailListQuery }) query: z.infer<typeof emailListQuery>) {
    return this.emails.list(ctx, query);
  }

  @Get('status')
  @RequirePermission('settings.read')
  @ApiOperation({
    summary: 'Amazon SES set-up: sender, domain verification (DKIM), sandbox, quota and delivery events',
    description:
      'Read-only calls to SES (GetAccount, GetEmailIdentity). Reports problems instead of failing.',
  })
  status() {
    return this.emails.status();
  }

  @Get(':id')
  @RequirePermission('email.read')
  @ApiOperation({ summary: 'One e-mail with its delivery events' })
  get(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: z.infer<typeof idParam>) {
    return this.emails.get(ctx, params.id);
  }

  @Post()
  @RequirePermission('email.send')
  @ApiOperation({
    summary: 'Send an e-mail through Amazon SES (branded layout unless "html" is given)',
    description:
      '503 when SES is not configured; 422 when a recipient opted out; 502 when SES rejects (logged as failed).',
  })
  send(@Ctx() ctx: AuthContext, @Body({ schema: sendEmailBody }) body: z.infer<typeof sendEmailBody>) {
    return this.emails.send(ctx, body);
  }

  @Post('documents')
  @RequirePermission('email.send')
  @ApiOperation({
    summary: 'E-mail a quotation, proforma, tax invoice or credit/debit note with its PDF attached',
  })
  sendDocument(
    @Ctx() ctx: AuthContext,
    @Body({ schema: documentEmailBody }) body: z.infer<typeof documentEmailBody>,
  ) {
    return this.emails.sendDocument(ctx, body);
  }
}
