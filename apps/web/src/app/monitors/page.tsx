'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  ExternalLink,
  History,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import {
  MonitorDto,
  MonitorStatus,
  MonitorType,
  PaginationMeta,
  Permissions,
} from '@watchtower/shared';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest, apiRequestWithMeta } from '@/lib/api-client';
import {
  formatMonitorTypeLabel,
  MonitorStatusBadge,
} from '@/components/monitors/monitor-status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';

const FILTERABLE_TYPES: MonitorType[] = [
  MonitorType.HTTP,
  MonitorType.HTTPS,
  MonitorType.API,
  MonitorType.SSL_CERTIFICATE,
  MonitorType.DNS,
  MonitorType.TCP_PORT,
];

export default function MonitorsListPage() {
  const { activeOrganization, hasPermission } = useAuth();
  const canWrite = hasPermission(Permissions.MONITOR_WRITE);

  const [monitors, setMonitors] = React.useState<MonitorDto[]>([]);
  const [meta, setMeta] = React.useState<PaginationMeta | null>(null);
  const [page, setPage] = React.useState(1);
  const [statusFilter, setStatusFilter] = React.useState<string>('');
  const [typeFilter, setTypeFilter] = React.useState<string>('');
  const [search, setSearch] = React.useState('');
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [actionBusyId, setActionBusyId] = React.useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<MonitorDto | null>(null);

  const fetchMonitors = React.useCallback(async () => {
    if (!activeOrganization) return;
    setIsLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '25',
      });
      if (statusFilter) params.set('status', statusFilter);
      if (typeFilter) params.set('type', typeFilter);
      if (search.trim()) params.set('search', search.trim());

      const res = await apiRequestWithMeta<MonitorDto[]>(
        `/organizations/${activeOrganization.id}/monitors?${params.toString()}`,
        { organizationId: activeOrganization.id },
      );
      setMonitors(res.data);
      setMeta(res.meta ?? null);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to load organization monitors.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [activeOrganization, page, statusFilter, typeFilter, search]);

  React.useEffect(() => {
    void fetchMonitors();
  }, [fetchMonitors]);

  async function handleTogglePause(monitor: MonitorDto) {
    if (!activeOrganization || !canWrite) return;
    setActionBusyId(monitor.id);
    setError(null);
    try {
      const endpoint = monitor.enabled ? 'pause' : 'resume';
      await apiRequest<MonitorDto>(
        `/organizations/${activeOrganization.id}/monitors/${monitor.id}/${endpoint}`,
        {
          method: 'POST',
          body: {},
          organizationId: activeOrganization.id,
        },
      );
      await fetchMonitors();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to update monitor state.',
      );
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!activeOrganization || !deleteTarget) return;
    setActionBusyId(deleteTarget.id);
    setError(null);
    try {
      await apiRequest<{ deleted: true; id: string }>(
        `/organizations/${activeOrganization.id}/monitors/${deleteTarget.id}`,
        {
          method: 'DELETE',
          organizationId: activeOrganization.id,
        },
      );
      setDeleteTarget(null);
      await fetchMonitors();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to delete monitor.',
      );
    } finally {
      setActionBusyId(null);
    }
  }

  const totalCount = meta?.total ?? monitors.length;
  const upCount = monitors.filter((m) => m.status === MonitorStatus.UP).length;
  const downCount = monitors.filter((m) => m.status === MonitorStatus.DOWN).length;
  const pausedOrPendingCount = monitors.filter(
    (m) => m.status === MonitorStatus.PAUSED || m.status === MonitorStatus.PENDING,
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Synthetic Monitors</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Monitor website availability, HTTP APIs, TLS certificates, DNS resolution, and authorized TCP endpoints for{' '}
            <span className="font-medium text-foreground">
              {activeOrganization?.name ?? 'your organization'}
            </span>
            .
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void fetchMonitors()}
            disabled={isLoading}
          >
            <RefreshCw className={`h-4 w-4 mr-1.5 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          {canWrite && (
            <Button asChild size="sm">
              <Link href="/monitors/new">
                <Plus className="h-4 w-4 mr-1.5" />
                New Monitor
              </Link>
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Monitors</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{totalCount}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Healthy (UP)</CardDescription>
            <CardTitle className="text-2xl tabular-nums text-emerald-600 dark:text-emerald-400">
              {upCount}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Critical (DOWN)</CardDescription>
            <CardTitle className="text-2xl tabular-nums text-destructive">{downCount}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Pending / Paused</CardDescription>
            <CardTitle className="text-2xl tabular-nums text-muted-foreground">
              {pausedOrPendingCount}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-col md:flex-row gap-3 md:items-center md:justify-between">
            <div className="relative flex-1 max-w-sm">
              <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => {
                  setPage(1);
                  setSearch(e.target.value);
                }}
                placeholder="Search monitors by name or target..."
                className="pl-9"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={statusFilter}
                onChange={(e) => {
                  setPage(1);
                  setStatusFilter(e.target.value);
                }}
                aria-label="Filter by status"
                className="h-9 rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">All Statuses</option>
                <option value={MonitorStatus.UP}>UP</option>
                <option value={MonitorStatus.DOWN}>DOWN</option>
                <option value={MonitorStatus.PENDING}>PENDING</option>
                <option value={MonitorStatus.PAUSED}>PAUSED</option>
                <option value={MonitorStatus.UNKNOWN}>UNKNOWN</option>
              </select>

              <select
                value={typeFilter}
                onChange={(e) => {
                  setPage(1);
                  setTypeFilter(e.target.value);
                }}
                aria-label="Filter by type"
                className="h-9 rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">All Types</option>
                {FILTERABLE_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {formatMonitorTypeLabel(type)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          ) : monitors.length === 0 ? (
            <div className="text-center py-12 border border-dashed rounded-lg">
              <Activity className="h-10 w-10 text-muted-foreground mx-auto mb-3" />
              <h3 className="font-semibold text-base">No monitors configured</h3>
              <p className="text-sm text-muted-foreground max-w-md mx-auto mt-1">
                Create your first HTTP, API, SSL certificate, DNS, or TCP monitor to start tracking service health.
              </p>
              {canWrite && (
                <Button asChild size="sm" className="mt-4">
                  <Link href="/monitors/new">
                    <Plus className="h-4 w-4 mr-1.5" />
                    Add Monitor
                  </Link>
                </Button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                    <th className="py-3 pr-4 font-medium">Monitor</th>
                    <th className="py-3 px-3 font-medium">Type</th>
                    <th className="py-3 px-3 font-medium">Status</th>
                    <th className="py-3 px-3 font-medium">Interval</th>
                    <th className="py-3 px-3 font-medium">Avg Latency (24h)</th>
                    <th className="py-3 px-3 font-medium">Last Checked</th>
                    <th className="py-3 pl-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {monitors.map((monitor) => (
                    <tr key={monitor.id} className="hover:bg-muted/30 transition-colors">
                      <td className="py-3.5 pr-4">
                        <Link
                          href={`/monitors/${monitor.id}`}
                          className="font-medium text-foreground hover:text-primary hover:underline flex items-center gap-1.5"
                        >
                          {monitor.name}
                          <ExternalLink className="h-3.5 w-3.5 opacity-50" />
                        </Link>
                        <div className="text-xs text-muted-foreground font-mono truncate max-w-xs mt-0.5">
                          {monitor.target}
                          {monitor.port ? `:${monitor.port}` : ''}
                        </div>
                      </td>
                      <td className="py-3.5 px-3">
                        <Badge variant="outline">
                          {formatMonitorTypeLabel(monitor.type)}
                        </Badge>
                      </td>
                      <td className="py-3.5 px-3">
                        <MonitorStatusBadge status={monitor.status} />
                      </td>
                      <td className="py-3.5 px-3 tabular-nums text-muted-foreground">
                        {monitor.intervalSeconds}s
                      </td>
                      <td className="py-3.5 px-3 tabular-nums">
                        {monitor.lastCheckedAt ? `${Math.round(monitor.avgLatency24h)} ms` : '—'}
                      </td>
                      <td className="py-3.5 px-3 text-xs text-muted-foreground">
                        {monitor.lastCheckedAt
                          ? new Date(monitor.lastCheckedAt).toLocaleString()
                          : 'Awaiting first check'}
                      </td>
                      <td className="py-3.5 pl-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button asChild variant="ghost" size="sm" title="Check history">
                            <Link href={`/monitors/${monitor.id}/history`}>
                              <History className="h-4 w-4" />
                            </Link>
                          </Button>
                          {canWrite && (
                            <>
                              <Button
                                variant="ghost"
                                size="sm"
                                title={monitor.enabled ? 'Pause monitor' : 'Resume monitor'}
                                disabled={actionBusyId === monitor.id}
                                onClick={() => void handleTogglePause(monitor)}
                              >
                                {monitor.enabled ? (
                                  <Pause className="h-4 w-4" />
                                ) : (
                                  <Play className="h-4 w-4" />
                                )}
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                title="Delete monitor"
                                disabled={actionBusyId === monitor.id}
                                onClick={() => setDeleteTarget(monitor)}
                              >
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {meta && meta.totalPages > 1 && (
            <div className="flex items-center justify-between pt-4 border-t mt-4 text-xs text-muted-foreground">
              <span>
                Page {meta.page} of {meta.totalPages} ({meta.total} total monitors)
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

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Monitor"
        description={
          deleteTarget
            ? `Permanently delete monitor "${deleteTarget.name}" (${deleteTarget.target}) and stop future checks?`
            : ''
        }
        confirmLabel="Delete Monitor"
        isLoading={Boolean(actionBusyId)}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
