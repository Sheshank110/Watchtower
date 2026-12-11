'use client';

import * as React from 'react';
import { AdminShell } from '@/components/admin/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { apiRequest } from '@/lib/api-client';

interface PlatformHealthPayload {
  api: { status: string; uptimeSeconds: number };
  database: { status: string; latencyMs: number };
  redis: { status: string; message?: string };
  queues: Array<{ name: string; status: string; waiting: number; failed: number }>;
  integrations: { total: number; healthy: number };
  checkedAt: string;
}

export default function AdminPlatformHealthPage() {
  const [data, setData] = React.useState<PlatformHealthPayload | null>(null);

  React.useEffect(() => {
    void apiRequest<PlatformHealthPayload>('/admin/platform-health').then(setData);
  }, []);

  return (
    <AdminShell
      title="Platform Infrastructure & Queue Health"
      description="Live health telemetry across NestJS API, PostgreSQL, Redis, BullMQ queues, and integrations."
    >
      {!data ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3 text-xs">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">PostgreSQL</CardTitle>
              </CardHeader>
              <CardContent className="flex justify-between">
                <span>Latency: {data.database.latencyMs}ms</span>
                <Badge>{data.database.status}</Badge>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Redis Broker</CardTitle>
              </CardHeader>
              <CardContent className="flex justify-between">
                <span>{data.redis.message || 'Connected'}</span>
                <Badge variant={data.redis.status === 'up' ? 'default' : 'secondary'}>
                  {data.redis.status}
                </Badge>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">External Integrations</CardTitle>
              </CardHeader>
              <CardContent>
                {data.integrations.healthy} / {data.integrations.total} healthy
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">BullMQ Worker Queues</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {data.queues.map((q) => (
                <div key={q.name} className="border rounded p-2.5 flex items-center justify-between">
                  <code className="font-mono">{q.name}</code>
                  <div className="flex items-center gap-3">
                    <span>Waiting: {q.waiting}</span>
                    <span>Failed: {q.failed}</span>
                    <Badge variant="outline">{q.status}</Badge>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}
    </AdminShell>
  );
}
