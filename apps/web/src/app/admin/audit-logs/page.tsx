'use client';

import * as React from 'react';
import { AdminShell } from '@/components/admin/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { apiRequestWithMeta } from '@/lib/api-client';

interface GlobalAuditItem {
  id: string;
  organizationId: string | null;
  userId: string | null;
  action: string;
  entity: string;
  ipAddress: string | null;
  createdAt: string;
}

export default function AdminAuditLogsPage() {
  const [logs, setLogs] = React.useState<GlobalAuditItem[]>([]);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    void apiRequestWithMeta<GlobalAuditItem[]>('/admin/audit-logs?page=1&limit=50')
      .then((res) => setLogs(res.data))
      .finally(() => setLoading(false));
  }, []);

  return (
    <AdminShell
      title="Platform Audit Logs"
      description="Immutable append-only security, billing, and administrative audit trail."
    >
      {loading ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <Card>
          <CardContent className="pt-4 space-y-2 text-xs">
            {logs.map((l) => (
              <div key={l.id} className="border-b pb-2 flex items-center justify-between gap-2">
                <div>
                  <code className="font-mono font-semibold">{l.action}</code> • {l.entity}
                  {l.organizationId && (
                    <span className="text-muted-foreground ml-2">org={l.organizationId.slice(0, 8)}</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {l.ipAddress && <Badge variant="outline">{l.ipAddress}</Badge>}
                  <span className="text-muted-foreground">
                    {new Date(l.createdAt).toLocaleString()}
                  </span>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </AdminShell>
  );
}
