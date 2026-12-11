'use client';

import * as React from 'react';
import { AdminShell } from '@/components/admin/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { apiRequest } from '@/lib/api-client';

interface AdminMonitoringPayload {
  monitorsByStatus: Array<{ status: string; count: number }>;
  agentsByStatus: Array<{ status: string; count: number }>;
  openIncidents: number;
  failingIntegrations: number;
  recentFailedDeliveries: number;
}

export default function AdminMonitoringPage() {
  const [data, setData] = React.useState<AdminMonitoringPayload | null>(null);

  React.useEffect(() => {
    void apiRequest<AdminMonitoringPayload>('/admin/monitoring').then(setData);
  }, []);

  return (
    <AdminShell
      title="Global Monitoring Operations"
      description="Cross-tenant aggregate counts without accessing individual customer payloads or secrets."
    >
      {!data ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Monitors by Status</CardTitle>
            </CardHeader>
            <CardContent className="flex gap-2 flex-wrap">
              {data.monitorsByStatus.map((m) => (
                <Badge key={m.status} variant="outline">
                  {m.status}: {m.count}
                </Badge>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Agents by Status &amp; Incidents</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              <div className="flex gap-2 flex-wrap">
                {data.agentsByStatus.map((a) => (
                  <Badge key={a.status} variant="outline">
                    {a.status}: {a.count}
                  </Badge>
                ))}
              </div>
              <p className="text-muted-foreground">
                Open incidents: {data.openIncidents} • Failing integrations: {data.failingIntegrations} • Failed deliveries:{' '}
                {data.recentFailedDeliveries}
              </p>
            </CardContent>
          </Card>
        </div>
      )}
    </AdminShell>
  );
}
