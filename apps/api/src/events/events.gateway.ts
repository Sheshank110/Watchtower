import { Injectable, Logger } from '@nestjs/common';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { ACCESS_TOKEN_COOKIE_NAME } from '@watchtower/shared';
import * as jwt from 'jsonwebtoken';
import { Server, Socket } from 'socket.io';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../database/prisma.service';

interface SocketUserData {
  userId?: string;
}

@Injectable()
@WebSocketGateway({
  namespace: '/ws/telemetry',
  cors: {
    origin: true,
    credentials: true,
  },
})
export class EventsGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(EventsGateway.name);

  @WebSocketServer()
  server?: Server;

  constructor(
    private readonly config: AppConfigService,
    private readonly prisma: PrismaService,
  ) {}

  private extractToken(client: Socket): string | null {
    const authToken = client.handshake.auth?.token;
    if (typeof authToken === 'string' && authToken.trim().length > 0) {
      return authToken.trim();
    }

    const authHeader = client.handshake.headers['authorization'];
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      return authHeader.slice(7).trim();
    }

    const rawCookie = client.handshake.headers['cookie'];
    if (typeof rawCookie === 'string') {
      for (const pair of rawCookie.split(';')) {
        const [k, ...rest] = pair.trim().split('=');
        if (k === ACCESS_TOKEN_COOKIE_NAME) {
          return decodeURIComponent(rest.join('='));
        }
      }
    }

    return null;
  }

  async handleConnection(client: Socket): Promise<void> {
    const token = this.extractToken(client);
    if (!token) {
      this.logger.warn(`Rejected unauthenticated WebSocket client: ${client.id}`);
      client.disconnect(true);
      return;
    }

    try {
      const payload = jwt.verify(token, this.config.jwtSecret, {
        algorithms: ['HS256'],
      }) as { sub?: string; sid?: string; type?: string };

      if (!payload.sub || !payload.sid || payload.type !== 'access') {
        client.disconnect(true);
        return;
      }

      const session = await this.prisma.userSession.findUnique({
        where: { id: payload.sid },
        select: { userId: true, revokedAt: true, expiresAt: true },
      });

      if (
        !session ||
        session.userId !== payload.sub ||
        session.revokedAt !== null ||
        session.expiresAt <= new Date()
      ) {
        client.disconnect(true);
        return;
      }

      (client.data as SocketUserData).userId = payload.sub;
      this.logger.log(`Authenticated WebSocket client ${client.id} (user=${payload.sub})`);
    } catch {
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket): void {
    this.logger.log(`WebSocket disconnected: ${client.id}`);
  }

  @SubscribeMessage('subscribe')
  async handleSubscribe(
    client: Socket,
    payload: string | { organizationId?: string; room?: string },
  ) {
    const userId = (client.data as SocketUserData).userId;
    if (!userId) {
      client.disconnect(true);
      return { event: 'error', message: 'Unauthorized' };
    }

    let orgId: string | null = null;
    let targetRoom = '';

    if (typeof payload === 'string') {
      targetRoom = payload;
      const match = payload.match(/^org:([0-9a-fA-F-]{36})/);
      orgId = match?.[1] ?? null;
    } else if (payload && typeof payload === 'object') {
      orgId = payload.organizationId ?? null;
      targetRoom = payload.room || (orgId ? `org:${orgId}` : '');
    }

    if (!orgId || !targetRoom.startsWith(`org:${orgId}`)) {
      return { event: 'error', message: 'Tenant-scoped room org:<uuid> is required' };
    }

    const membership = await this.prisma.organizationMember.findUnique({
      where: {
        organizationId_userId: {
          organizationId: orgId,
          userId,
        },
      },
    });

    if (!membership) {
      return { event: 'error', message: 'Forbidden organization room' };
    }

    await client.join(targetRoom);
    return { event: 'subscribed', room: targetRoom };
  }

  @SubscribeMessage('unsubscribe')
  async handleUnsubscribe(client: Socket, room: string) {
    await client.leave(room);
    return { event: 'unsubscribed', room };
  }

  emitToOrganization(
    organizationId: string,
    event: string,
    payload: Record<string, unknown>,
  ): void {
    try {
      this.server?.to(`org:${organizationId}`).emit(event, {
        organizationId,
        timestamp: new Date().toISOString(),
        ...payload,
      });
    } catch {
      // Never break business mutations if WebSocket server is inactive in tests
    }
  }
}
