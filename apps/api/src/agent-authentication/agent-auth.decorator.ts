import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { AgentStatus } from '@watchtower/shared';
import { Request } from 'express';

export interface AuthenticatedAgentPrincipal {
  id: string;
  organizationId: string;
  credentialId: string;
  hostname: string;
  platform: string;
  status: AgentStatus;
}

export interface RequestWithAgent extends Request {
  agent?: AuthenticatedAgentPrincipal;
}

export const CurrentAgent = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedAgentPrincipal => {
    const req = ctx.switchToHttp().getRequest<RequestWithAgent>();
    return req.agent!;
  },
);
