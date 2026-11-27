import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import type { AuthContext } from '../../common/request-context';
import { idParam } from '../../common/schemas';
import { Ctx, RequirePermission } from '../access/access.decorators';
import { inviteUserBody, listUsersQuery, updateMemberBody, UsersService } from './users.service';

@ApiTags('Users')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @RequirePermission('user.read')
  @ApiOperation({ summary: 'List members of the organisation' })
  list(@Ctx() ctx: AuthContext, @Query({ schema: listUsersQuery }) query: z.infer<typeof listUsersQuery>) {
    return this.users.list(ctx, query);
  }

  @Get(':id')
  @RequirePermission('user.read')
  @ApiOperation({ summary: 'Get a member by user id' })
  get(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: z.infer<typeof idParam>) {
    return this.users.get(ctx, params.id);
  }

  @Post()
  @RequirePermission('user.manage')
  @ApiOperation({
    summary: 'Invite a user',
    description:
      'Adds the person to the organisation with the given roles. When Amazon Cognito is configured, ' +
      'Cognito e-mails them a temporary password (`identityInvitation: "sent"`); otherwise ' +
      '`identityInvitation` is `"not_configured"` and they can sign up with the same e-mail address.',
  })
  invite(@Ctx() ctx: AuthContext, @Body({ schema: inviteUserBody }) body: z.infer<typeof inviteUserBody>) {
    return this.users.invite(ctx, body);
  }

  @Patch(':id')
  @RequirePermission('user.manage')
  @ApiOperation({ summary: "Change a member's roles, manager or status" })
  update(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: z.infer<typeof idParam>,
    @Body({ schema: updateMemberBody }) body: z.infer<typeof updateMemberBody>,
  ) {
    return this.users.update(ctx, params.id, body);
  }
}
