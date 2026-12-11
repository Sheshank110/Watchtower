'use client';

import * as React from 'react';
import { AdminShell } from '@/components/admin/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiClientError, apiRequest, apiRequestWithMeta } from '@/lib/api-client';

interface AdminOrgItem {
  id: string;
  name: string;
  slug: string;
  isSuspended: boolean;
  planTier: string;
  subscriptionStatus: string;
  memberCount: number;
  monitorCount: number;
  agentCount: number;
  createdAt: string;
}

export default function AdminOrganizationsPage() {
  const [orgs, setOrgs] = React.useState<AdminOrgItem[]>([]);
  const [search, setSearch] = React.useState('');
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const loadOrgs = React.useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const q = search.trim() ? `&search=${encodeURIComponent(search.trim())}` : '';
      const res = await apiRequestWithMeta<AdminOrgItem[]>(
        `/admin/organizations?page=1&limit=30${q}`,
      );
      setOrgs(res.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load organizations');
    } finally {
      setIsLoading(false);
    }
  }, [search]);

  React.useEffect(() => {
    void loadOrgs();
  }, [loadOrgs]);

  const toggleSuspension = async (org: AdminOrgItem) => {
    await apiRequest(`/admin/organizations/${org.id}/suspension`, {
      method: 'PATCH',
      body: JSON.stringify({
        suspended: !org.isSuspended,
        reason: !org.isSuspended ? 'Administrative review hold' : undefined,
      }),
    });
    await loadOrgs();
  };

  return (
    <AdminShell
      title="Customer Organizations"
      description="Inspect tenant workspaces, subscription tiers, and audited suspension status."
    >
      <div className="flex gap-2 max-w-md">
        <Input
          placeholder="Search organization name or slug..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {error && (
        <div className="rounded border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <div className="space-y-3">
          {orgs.map((o) => (
            <Card key={o.id}>
              <CardContent className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold">{o.name}</span>
                    <code className="text-xs text-muted-foreground">{o.slug}</code>
                    <Badge>{o.planTier}</Badge>
                    <Badge variant={o.isSuspended ? 'destructive' : 'outline'}>
                      {o.isSuspended ? 'SUSPENDED' : 'ACTIVE'}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Members: {o.memberCount} • Monitors: {o.monitorCount} • Agents: {o.agentCount} • Created{' '}
                    {new Date(o.createdAt).toLocaleDateString()}
                  </p>
                </div>
                <Button
                  variant={o.isSuspended ? 'outline' : 'destructive'}
                  size="sm"
                  onClick={() => void toggleSuspension(o)}
                >
                  {o.isSuspended ? 'Reactivate' : 'Suspend'}
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </AdminShell>
  );
}
