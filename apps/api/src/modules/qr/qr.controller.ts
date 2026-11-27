import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { z } from 'zod';
import type { AuthContext } from '../../common/request-context';
import { idParam } from '../../common/schemas';
import { Ctx, Public, RequirePermission } from '../access/access.decorators';
import {
  campaignBody,
  codeBody,
  imageQuery,
  listCampaignsQuery,
  listSubmissionsQuery,
  publicFormQuery,
  publicSubmissionBody,
  QrService,
  updateCampaignBody,
} from './qr.service';

type IdParam = z.infer<typeof idParam>;
const codeParam = z.object({ code: z.string().regex(/^[a-zA-Z0-9]{6,16}$/) });

@ApiTags('QR campaigns')
@Controller()
export class QrController {
  constructor(private readonly qr: QrService) {}

  @Get('qr-campaigns')
  @RequirePermission('qr.read')
  @ApiOperation({ summary: 'List campaigns with scan, submission and lead counts' })
  list(
    @Ctx() ctx: AuthContext,
    @Query({ schema: listCampaignsQuery }) query: z.infer<typeof listCampaignsQuery>,
  ) {
    return this.qr.listCampaigns(ctx, query);
  }

  @Post('qr-campaigns')
  @RequirePermission('qr.manage')
  @ApiOperation({ summary: 'Create a campaign' })
  create(@Ctx() ctx: AuthContext, @Body({ schema: campaignBody }) body: z.infer<typeof campaignBody>) {
    return this.qr.createCampaign(ctx, body);
  }

  @Get('qr-campaigns/:id')
  @RequirePermission('qr.read')
  @ApiOperation({ summary: 'Get a campaign with its statistics' })
  get(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.qr.getCampaign(ctx, params.id);
  }

  @Patch('qr-campaigns/:id')
  @RequirePermission('qr.manage')
  @ApiOperation({ summary: 'Update a campaign (dates, status)' })
  update(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: updateCampaignBody }) body: z.infer<typeof updateCampaignBody>,
  ) {
    return this.qr.updateCampaign(ctx, params.id, body);
  }

  @Delete('qr-campaigns/:id')
  @RequirePermission('qr.manage')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a campaign and deactivate its codes (leads are kept)' })
  async remove(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam): Promise<void> {
    await this.qr.removeCampaign(ctx, params.id);
  }

  @Get('qr-campaigns/:id/codes')
  @RequirePermission('qr.read')
  @ApiOperation({ summary: 'QR codes of a campaign with their public URLs' })
  codes(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.qr.listCodes(ctx, params.id);
  }

  @Post('qr-campaigns/:id/codes')
  @RequirePermission('qr.manage')
  @ApiOperation({
    summary: 'Create a QR code',
    description:
      'assignmentMode: manual (an admin assigns), fixed (always fixedAssigneeId) or round_robin (members with lead.receive).',
  })
  createCode(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: codeBody }) body: z.infer<typeof codeBody>,
  ) {
    return this.qr.createCode(ctx, params.id, body);
  }

  @Get('qr-codes/:id')
  @RequirePermission('qr.read')
  @ApiOperation({ summary: 'Get a QR code' })
  getCode(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.qr.getCode(ctx, params.id);
  }

  @Patch('qr-codes/:id')
  @RequirePermission('qr.manage')
  @ApiOperation({ summary: 'Update a QR code (label, product, assignment, active)' })
  updateCode(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: codeBody.partial() }) body: Partial<z.infer<typeof codeBody>>,
  ) {
    return this.qr.updateCode(ctx, params.id, body);
  }

  @Get('qr-codes/:id/image')
  @RequirePermission('qr.read')
  @ApiProduces('image/svg+xml', 'image/png')
  @ApiOperation({ summary: 'Download the QR code image (SVG or PNG) pointing at the public enquiry page' })
  async image(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Query({ schema: imageQuery }) query: z.infer<typeof imageQuery>,
    @Res() res: Response,
  ): Promise<void> {
    const image = await this.qr.image(ctx, params.id, query);
    res
      .status(200)
      .type(image.contentType)
      .setHeader('Content-Disposition', `inline; filename="qr-${image.code}.${query.format}"`)
      .send(image.body);
  }

  @Get('qr-submissions')
  @RequirePermission('qr.read')
  @ApiOperation({ summary: 'Every enquiry form submission, including repeat submissions' })
  submissions(
    @Ctx() ctx: AuthContext,
    @Query({ schema: listSubmissionsQuery }) query: z.infer<typeof listSubmissionsQuery>,
  ) {
    return this.qr.listSubmissions(ctx, query);
  }
}

@ApiTags('Public QR enquiry form')
@Controller('public/qr')
export class PublicQrController {
  constructor(private readonly qr: QrService) {}

  @Get(':code')
  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Landing page content and form settings (counts a scan unless preview=true)',
    description: 'Returns a signed formToken that must be sent back with the submission.',
  })
  form(
    @Param({ schema: codeParam }) params: z.infer<typeof codeParam>,
    @Query({ schema: publicFormQuery }) query: z.infer<typeof publicFormQuery>,
  ) {
    return this.qr.publicForm(params.code, query.preview === true);
  }

  @Post(':code/submissions')
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Submit an enquiry',
    description:
      'Creates a lead with source "qr" and assigns it by the code\'s rule. A second submission with the same mobile ' +
      'number for the same code within 24 hours is linked to the existing lead instead of creating a duplicate. ' +
      'Spam protection: signed form token with a minimum fill time, hidden honeypot field, 5 submissions per minute ' +
      'per client and 3 per hour per mobile number.',
  })
  submit(
    @Param({ schema: codeParam }) params: z.infer<typeof codeParam>,
    @Body({ schema: publicSubmissionBody }) body: z.infer<typeof publicSubmissionBody>,
    @Req() req: Request,
  ) {
    return this.qr.submit(params.code, body, { ip: req.ip, userAgent: req.headers['user-agent'] });
  }
}
