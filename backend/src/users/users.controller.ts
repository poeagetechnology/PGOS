import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { Ctx, OrgScope, Perms, RequestCtx } from '../common/decorators';
import { CreateOrgUserDto, CreateUserDto, UpdateUserDto } from './users.dto';
import { UsersService } from './users.service';

@Controller()
export class UsersController {
  constructor(private users: UsersService) {}

  @Perms('role:read')
  @Get('roles')
  roles() {
    return this.users.listRoles();
  }

  @Perms('user:read')
  @Get('users')
  list(@Ctx() ctx: RequestCtx) {
    return this.users.list(ctx);
  }

  @Perms('user:create')
  @Post('users')
  create(@Ctx() ctx: RequestCtx, @Body() dto: CreateUserDto) {
    return this.users.createInCompany(ctx, dto);
  }

  @Perms('user:update')
  @Patch('users/:id')
  update(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateUserDto) {
    return this.users.update(ctx, id, dto);
  }

  @Perms('user:delete')
  @Delete('users/:id')
  @HttpCode(204)
  remove(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.users.remove(ctx, id);
  }

  @OrgScope() @Perms('user:create')
  @Post('admin/users')
  createOrg(@Ctx() ctx: RequestCtx, @Body() dto: CreateOrgUserDto) {
    return this.users.createInOrg(ctx, dto);
  }
}
