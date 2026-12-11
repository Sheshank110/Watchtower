'use client';

import * as React from 'react';
import { AgentStatus } from '@watchtower/shared';
import { Badge } from '@/components/ui/badge';

export function AgentStatusBadge({ status }: { status: AgentStatus }) {
  switch (status) {
    case AgentStatus.ONLINE:
      return <Badge variant="success">ONLINE</Badge>;
    case AgentStatus.OFFLINE:
      return <Badge variant="destructive">OFFLINE</Badge>;
    case AgentStatus.ERROR:
    case AgentStatus.REVOKED:
    case AgentStatus.SUSPENDED:
      return <Badge variant="destructive">{status}</Badge>;
    case AgentStatus.DEGRADED:
      return <Badge variant="warning">DEGRADED</Badge>;
    case AgentStatus.PENDING:
    default:
      return <Badge variant="outline">PENDING</Badge>;
  }
}

export function formatBytes(bytesStr: string | null | undefined): string {
  if (!bytesStr) return '—';
  const num = Number(bytesStr);
  if (!Number.isFinite(num) || num <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(num) / Math.log(1024)));
  const scaled = num / Math.pow(1024, idx);
  return `${scaled.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}
