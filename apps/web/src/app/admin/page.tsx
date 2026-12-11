'use client';

import * as React from 'react';
import { AdminShell } from '@/components/admin/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiClientError, apiRequest } from '@/lib/api-client';

interface AdminOverviewResponse {
  totalUsers: number;
  totalOrganizations: number;
  suspendedOrganizations: number;
  activeSubscriptions: number;
  totalMonitors: number;
  totalAgents: number;
  openIncidents: number;
  totalIncidents: number;
  health: {
    api: { status: string; uptimeSeconds: number };
    database: { status: string; latencyMs: number };
    redis: { status: string };
    queues: Array<{ name: string; status: string; waiting: number; failed: number }>;
  };
}

export default function AdminOverviewPage() {
  const [data, setData] = React.useState<AdminOverviewResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    void apiRequest<AdminOverviewResponse>('/admin/overview')
      .then(setData)
      .catch((err) =>
        setError(err instanceof ApiClientError ? err.message : 'Unable to load platform overview'),
      );
  }, []);

  return (
    <AdminShell
      title="Platform Administrator Overview"
      description="Multi-tenant SaaS operations, infrastructure health, and commercial telemetry without accessing customer secrets."
    >
      {error ? (
        <div className="rounded border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          {error}
        </div>
      ) : !data ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Registered Users</CardDescription>
                <CardTitle className="text-2xl">{data.totalUsers}</CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Organizations ({data.suspendedOrganizations} suspended)</CardDescription>
                <CardTitle className="text-2xl">{data.totalOrganizations}</CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Active Subscriptions</CardDescription>
                <CardTitle className="text-2xl">{data.activeSubscriptions}</CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Monitors / Agents / Open Incidents</CardDescription>
                <CardTitle className="text-xl">
                  {data.totalMonitors} / {data.totalAgents} / {data.openIncidents}
                </CardTitle>
              </CardHeader>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Infrastructure &amp; Queue Health</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-3 text-xs">
              <div className="border rounded p-3 flex justify-between">
                <span>PostgreSQL ({data.health.database.latencyMs}ms)</span>
                <Badge variant={data.health.database.status === 'up' ? 'outline' : 'destructive'}>
                  {data.health.database.status.toUpperCase()}
                </Badge>
              </div>
              <div className="border rounded p-3 flex justify-between">
                <span>Redis Queue Broker</span>
                <Badge variant={data.health.redis.status === 'up' ? 'outline' : 'secondary'}>
                  {data.health.redis.status.toUpperCase()}
                </Badge>
              </div>
              <div className="border rounded p-3 flex justify-between">
                <span>API Uptime</span>
                <Badge variant="outline">{data.health.api.uptimeSeconds}s</Badge>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </AdminShell>
  );
}
