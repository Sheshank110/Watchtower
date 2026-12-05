import { Global, Module } from '@nestjs/common';
import { MembershipsController } from './memberships.controller';
import { MembershipsService } from './memberships.service';
import { TenantGuard } from './tenant.guard';

@Global()
@Module({
  controllers: [MembershipsController],
  providers: [MembershipsService, TenantGuard],
  exports: [MembershipsService, TenantGuard],
})
export class MembershipsModule {}
