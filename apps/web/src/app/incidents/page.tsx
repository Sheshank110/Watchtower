'use client';

import * as React from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react';
import { IncidentDto, IncidentStatus, PaginationMeta } from '@watchtower/shared';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequestWithMeta } from '@/lib/api-client';
import { IncidentStatusBadge } from '@/components/monitors/monitor-status-badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

export default function IncidentsPage() {
  const { activeOrganization } = useAuth();
  const [incidents, setIncidents] = React.useState<IncidentDto[]>([]);
  const [meta, setMeta] = React.useState<PaginationMeta | null>(null);
  const [statusFilter, setStatusFilter] = React.useState('');
  const [page, setPage] = React.useState(1);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const loadIncidents = React.useCallback(async () => {
    if (!activeOrganization) return;
    setIsLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '25',
      });
      if (statusFilter) params.set('status', statusFilter);

      const res = await apiRequestWithMeta<IncidentDto[]>(
        `/organizations/${activeOrganization.id}/incidents?${params.toString()}`,
        { organizationId: activeOrganization.id },
      );
      setIncidents(res.data);
      setMeta(res.meta ?? null);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to fetch incidents.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [activeOrganization, page, statusFilter]);

  React.useEffect(() => {
    void loadIncidents();
  }, [loadIncidents]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Incidents</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Automated failure threshold incidents and recovery timeline for{' '}
            <span className="font-medium text-foreground">
              {activeOrganization?.name ?? 'your organization'}
            </span>
            .
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value);
            }}
            aria-label="Filter incidents by status"
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">All Statuses</option>
            <option value={IncidentStatus.OPEN}>OPEN</option>
            <option value={IncidentStatus.RESOLVED}>RESOLVED</option>
          </select>

          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadIncidents()}
            disabled={isLoading}
          >
            <RefreshCw className={`h-4 w-4 mr-1.5 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Incident History</CardTitle>
          <CardDescription>
            Duplicate open incidents are prevented atomically; resolved records remain auditable.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          ) : incidents.length === 0 ? (
            <div className="text-center py-12 border border-dashed rounded-lg">
              <CheckCircle2 className="h-10 w-10 text-emerald-500 mx-auto mb-3" />
              <h3 className="font-semibold text-base">No incidents logged</h3>
              <p className="text-sm text-muted-foreground mt-1">
                All monitors are operating within their failure thresholds.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {incidents.map((incident) => (
                <div
                  key={incident.id}
                  className="border rounded-lg p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <IncidentStatusBadge status={incident.status} />
                      <span className="font-medium text-sm">{incident.title}</span>
                    </div>
                    {incident.reason && (
                      <p className="text-xs text-muted-foreground">{incident.reason}</p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      Started {new Date(incident.startedAt).toLocaleString()}
                      {incident.resolvedAt
                        ? ` • Resolved ${new Date(incident.resolvedAt).toLocaleString()}`
                        : ` • Last observed ${new Date(incident.lastObservedAt).toLocaleString()}`}
                    </p>
                  </div>
                  {incident.monitorId && (
                    <Button asChild variant="outline" size="sm">
                      <Link href={`/monitors/${incident.monitorId}`}>Inspect Monitor</Link>
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}

          {meta && meta.totalPages > 1 && (
            <div className="flex items-center justify-between pt-4 border-t mt-4 text-xs text-muted-foreground">
              <span>
                Page {meta.page} of {meta.totalPages} ({meta.total} incidents)
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!meta.hasMore}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
