import { Global, Module } from '@nestjs/common';
import { AgentAuthGuard } from './agent-auth.guard';

@Global()
@Module({
  providers: [AgentAuthGuard],
  exports: [AgentAuthGuard],
})
export class AgentAuthenticationModule {}
