'use client';

import * as React from 'react';
import {
  CheckOutcome,
  IncidentStatus,
  MonitorStatus,
  MonitorType,
} from '@watchtower/shared';
import { Badge } from '@/components/ui/badge';

export function MonitorStatusBadge({ status }: { status: MonitorStatus }) {
  switch (status) {
    case MonitorStatus.UP:
      return <Badge variant="success">UP</Badge>;
    case MonitorStatus.DOWN:
      return <Badge variant="destructive">DOWN</Badge>;
    case MonitorStatus.PAUSED:
      return <Badge variant="secondary">PAUSED</Badge>;
    case MonitorStatus.MAINTENANCE:
      return <Badge variant="warning">MAINTENANCE</Badge>;
    case MonitorStatus.DEGRADED:
    case MonitorStatus.FLAPPING:
      return <Badge variant="warning">{status}</Badge>;
    case MonitorStatus.PENDING:
      return <Badge variant="outline">PENDING</Badge>;
    default:
      return <Badge variant="outline">UNKNOWN</Badge>;
  }
}

export function CheckOutcomeBadge({ outcome }: { outcome: CheckOutcome }) {
  switch (outcome) {
    case CheckOutcome.SUCCESS:
      return <Badge variant="success">SUCCESS</Badge>;
    case CheckOutcome.TIMEOUT:
      return <Badge variant="warning">TIMEOUT</Badge>;
    case CheckOutcome.FAILURE:
      return <Badge variant="destructive">FAILURE</Badge>;
    case CheckOutcome.ERROR:
      return <Badge variant="destructive">ERROR</Badge>;
  }
}

export function IncidentStatusBadge({ status }: { status: IncidentStatus }) {
  switch (status) {
    case IncidentStatus.RESOLVED:
      return <Badge variant="success">RESOLVED</Badge>;
    case IncidentStatus.ACKNOWLEDGED:
      return <Badge variant="warning">ACKNOWLEDGED</Badge>;
    case IncidentStatus.INVESTIGATING:
      return <Badge variant="warning">INVESTIGATING</Badge>;
    case IncidentStatus.OPEN:
    case IncidentStatus.TRIGGERED:
    default:
      return <Badge variant="destructive">OPEN</Badge>;
  }
}

export function formatMonitorTypeLabel(type: MonitorType): string {
  switch (type) {
    case MonitorType.HTTP:
      return 'HTTP';
    case MonitorType.HTTPS:
      return 'HTTPS';
    case MonitorType.API:
      return 'API (GET)';
    case MonitorType.SSL_CERTIFICATE:
      return 'SSL Cert';
    case MonitorType.DNS:
      return 'DNS';
    case MonitorType.TCP_PORT:
      return 'TCP Port';
    case MonitorType.ICMP_PING:
      return 'Ping';
  }
}
