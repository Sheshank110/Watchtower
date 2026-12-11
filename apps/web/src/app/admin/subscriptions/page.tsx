'use client';

import * as React from 'react';
import { AdminShell } from '@/components/admin/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { apiRequest } from '@/lib/api-client';

interface AdminSubPayload {
  plans: Array<{ id: string; name: string; tier: string; maxMonitors: number; maxAgents: number }>;
  subscriptions: Array<{
    id: string;
    organizationName: string;
    planTier: string;
    status: string;
    billingInterval: string;
    provider: string;
    currentPeriodEnd: string;
  }>;
}

export default function AdminSubscriptionsPage() {
  const [data, setData] = React.useState<AdminSubPayload | null>(null);

  React.useEffect(() => {
    void apiRequest<AdminSubPayload>('/admin/subscriptions?page=1&limit=50').then(setData);
  }, []);

  return (
    <AdminShell
      title="Subscriptions & Plan Catalog"
      description="Commercial plan entitlements and active customer subscriptions across all tenants."
    >
      {!data ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <div className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-5">
            {data.plans.map((p) => (
              <Card key={p.id}>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">{p.tier}</CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  {p.maxMonitors} monitors / {p.maxAgents} agents
                </CardContent>
              </Card>
            ))}
          </div>

          <Card>
            <CardContent className="pt-4 space-y-2 text-xs">
              {data.subscriptions.map((s) => (
                <div key={s.id} className="border-b pb-2 flex items-center justify-between">
                  <div>
                    <span className="font-semibold">{s.organizationName}</span> • {s.billingInterval} ({s.provider})
                  </div>
                  <div className="flex gap-2">
                    <Badge>{s.planTier}</Badge>
                    <Badge variant="outline">{s.status}</Badge>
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
