import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, Res } from '@nestjs/common';
import { ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { z } from 'zod';
import { forbidden } from '../../common/errors';
import type { AuthContext } from '../../common/request-context';
import { idParam } from '../../common/schemas';
import { Ctx, RequirePermission } from '../access/access.decorators';
import {
  activityBody,
  assignBody,
  bulkAssignBody,
  bulkTransferBody,
  convertBody,
  createLeadBody,
  historyQuery,
  listLeadsQuery,
  statusBody,
  transferBody,
  updateLeadBody,
} from './leads.schemas';
import { LeadsService } from './leads.service';

type IdParam = z.infer<typeof idParam>;

@ApiTags('Leads')
@Controller('leads')
export class LeadsController {
  constructor(private readonly leads: LeadsService) {}

  @Get()
  @RequirePermission('lead.read')
  @ApiOperation({
    summary: 'Search leads',
    description:
      'Own/team scopes return only leads assigned to you or your team; members who can assign also see unassigned leads.',
  })
  list(@Ctx() ctx: AuthContext, @Query({ schema: listLeadsQuery }) query: z.infer<typeof listLeadsQuery>) {
    return this.leads.list(ctx, query);
  }

  @Get('export')
  @RequirePermission('lead.export')
  @ApiProduces('text/csv')
  @ApiOperation({
    summary: 'Export leads as CSV',
    description:
      'Same filters and scope as the list (paging ignored); up to 10,000 rows. The export is audited.',
  })
  async export(
    @Ctx() ctx: AuthContext,
    @Query({ schema: listLeadsQuery }) query: z.infer<typeof listLeadsQuery>,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!ctx.permissions.has('lead.read')) {
      throw forbidden('Requires the lead.read permission');
    }
    const csv = await this.leads.export(ctx, query);
    res
      .type('text/csv; charset=utf-8')
      .setHeader(
        'Content-Disposition',
        `attachment; filename="leads-${new Date().toISOString().slice(0, 10)}.csv"`,
      );
    return csv;
  }

  @Post()
  @RequirePermission('lead.create')
  @ApiOperation({
    summary: 'Create a lead',
    description: 'Returns 409 DUPLICATE_LEAD when an open lead has the same mobile or e-mail.',
  })
  create(@Ctx() ctx: AuthContext, @Body({ schema: createLeadBody }) body: z.infer<typeof createLeadBody>) {
    return this.leads.create(ctx, body);
  }

  @Post('bulk-assign')
  @RequirePermission('lead.assign')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Assign up to 200 unassigned leads to one executive (already assigned leads are skipped)',
  })
  bulkAssign(
    @Ctx() ctx: AuthContext,
    @Body({ schema: bulkAssignBody }) body: z.infer<typeof bulkAssignBody>,
  ) {
    return this.leads.bulkAssign(ctx, body);
  }

  @Post('bulk-transfer')
  @RequirePermission('lead.transfer')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Transfer up to 200 leads to one executive in one transaction',
    description:
      'Either every lead moves or none does; the reply lists the leads that block it. Each transfer is recorded ' +
      'with its reason and remarks, history and follow-ups are kept, and the executives get one summary notification.',
  })
  bulkTransfer(
    @Ctx() ctx: AuthContext,
    @Body({ schema: bulkTransferBody }) body: z.infer<typeof bulkTransferBody>,
  ) {
    return this.leads.bulkTransfer(ctx, body);
  }

  @Get(':id')
  @RequirePermission('lead.read')
  @ApiOperation({ summary: 'Get a lead' })
  get(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.leads.get(ctx, params.id);
  }

  @Patch(':id')
  @RequirePermission('lead.update')
  @ApiOperation({ summary: 'Edit lead details' })
  update(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: updateLeadBody }) body: z.infer<typeof updateLeadBody>,
  ) {
    return this.leads.update(ctx, params.id, body);
  }

  @Delete(':id')
  @RequirePermission('lead.delete')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a lead (soft delete; history is kept)' })
  async remove(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam): Promise<void> {
    await this.leads.remove(ctx, params.id);
  }

  @Post(':id/status')
  @RequirePermission('lead.update')
  @HttpCode(200)
  @ApiOperation({ summary: 'Change the lead status (a reason is required for "lost")' })
  status(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: statusBody }) body: z.infer<typeof statusBody>,
  ) {
    return this.leads.changeStatus(ctx, params.id, body);
  }

  @Post(':id/assign')
  @RequirePermission('lead.assign')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Assign an unassigned lead',
    description: 'Returns 409 USE_TRANSFER if the lead already has an owner.',
  })
  assign(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: assignBody }) body: z.infer<typeof assignBody>,
  ) {
    return this.leads.assign(ctx, params.id, body);
  }

  @Post(':id/transfer')
  @RequirePermission('lead.transfer')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Transfer a lead to another executive',
    description:
      'One database transaction: closes the current assignment, records the transfer with its mandatory reason, ' +
      'moves pending follow-ups, notifies both executives and writes the audit entry.',
  })
  transfer(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: transferBody }) body: z.infer<typeof transferBody>,
  ) {
    return this.leads.transfer(ctx, params.id, body);
  }

  @Get(':id/assignments')
  @RequirePermission('lead.read')
  @ApiOperation({ summary: 'Ownership history of a lead' })
  assignments(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.leads.leadAssignments(ctx, params.id);
  }

  @Get(':id/transfers')
  @RequirePermission('lead.read')
  @ApiOperation({ summary: 'Transfers of a lead with reasons' })
  transfers(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.leads.leadTransfers(ctx, params.id);
  }

  @Get(':id/activities')
  @RequirePermission('lead.read')
  @ApiOperation({ summary: 'Lead timeline (notes, calls, status changes, assignments)' })
  activities(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.leads.activities(ctx, params.id);
  }

  @Post(':id/activities')
  @RequirePermission('lead.update')
  @ApiOperation({ summary: 'Log a note, call, e-mail, WhatsApp or meeting' })
  addActivity(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: activityBody }) body: z.infer<typeof activityBody>,
  ) {
    return this.leads.addActivity(ctx, params.id, body);
  }

  @Post(':id/convert-to-customer')
  @RequirePermission('lead.update')
  @HttpCode(200)
  @ApiOperation({ summary: 'Create a customer from the lead (or link an existing one); history is kept' })
  convert(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: convertBody }) body: z.infer<typeof convertBody>,
  ) {
    return this.leads.convertToCustomer(ctx, params.id, body);
  }
}

@ApiTags('Lead assignments and transfers')
@Controller()
export class LeadHistoryController {
  constructor(private readonly leads: LeadsService) {}

  @Get('lead-assignments')
  @RequirePermission('lead.read')
  @ApiOperation({ summary: 'Assignment history across leads (within your scope)' })
  assignments(@Ctx() ctx: AuthContext, @Query({ schema: historyQuery }) query: z.infer<typeof historyQuery>) {
    return this.leads.listAssignments(ctx, query);
  }

  @Get('lead-transfers')
  @RequirePermission('lead.read')
  @ApiOperation({ summary: 'Transfer history across leads (within your scope)' })
  transfers(@Ctx() ctx: AuthContext, @Query({ schema: historyQuery }) query: z.infer<typeof historyQuery>) {
    return this.leads.listTransfers(ctx, query);
  }
}
