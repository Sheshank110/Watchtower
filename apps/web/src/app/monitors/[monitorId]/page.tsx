'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  History,
  Lock,
  Pause,
  Play,
  RefreshCw,
  Save,
  Trash2,
} from 'lucide-react';
import {
  IncidentDto,
  MonitorCheckResultDto,
  MonitorDto,
  MonitorSummaryStatsDto,
  MonitorType,
  Permissions,
} from '@watchtower/shared';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest, apiRequestWithMeta } from '@/lib/api-client';
import {
  CheckOutcomeBadge,
  formatMonitorTypeLabel,
  IncidentStatusBadge,
  MonitorStatusBadge,
} from '@/components/monitors/monitor-status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';

export default function MonitorDetailPage() {
  const params = useParams<{ monitorId: string }>();
  const router = useRouter();
  const monitorId = params?.monitorId;
  const { activeOrganization, hasPermission } = useAuth();
  const canWrite = hasPermission(Permissions.MONITOR_WRITE);

  const [monitor, setMonitor] = React.useState<MonitorDto | null>(null);
  const [stats, setStats] = React.useState<MonitorSummaryStatsDto | null>(null);
  const [recentChecks, setRecentChecks] = React.useState<MonitorCheckResultDto[]>([]);
  const [incidents, setIncidents] = React.useState<IncidentDto[]>([]);

  const [isLoading, setIsLoading] = React.useState(true);
  const [isBusy, setIsBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [successMessage, setSuccessMessage] = React.useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = React.useState(false);

  // Editable configuration form state
  const [editName, setEditName] = React.useState('');
  const [editTarget, setEditTarget] = React.useState('');
  const [editInterval, setEditInterval] = React.useState('60');
  const [editTimeoutMs, setEditTimeoutMs] = React.useState('10000');
  const [editFailureThreshold, setEditFailureThreshold] = React.useState('3');
  const [editRecoveryThreshold, setEditRecoveryThreshold] = React.useState('2');

  const loadMonitorData = React.useCallback(async () => {
    if (!activeOrganization || !monitorId) return;
    setIsLoading(true);
    setError(null);
    try {
      const [monData, statsData, checksRes, incidentsRes] = await Promise.all([
        apiRequest<MonitorDto>(
          `/organizations/${activeOrganization.id}/monitors/${monitorId}`,
          { organizationId: activeOrganization.id },
        ),
        apiRequest<MonitorSummaryStatsDto>(
          `/organizations/${activeOrganization.id}/monitors/${monitorId}/stats`,
          { organizationId: activeOrganization.id },
        ),
        apiRequestWithMeta<MonitorCheckResultDto[]>(
          `/organizations/${activeOrganization.id}/monitors/${monitorId}/checks?page=1&limit=10`,
          { organizationId: activeOrganization.id },
        ),
        apiRequestWithMeta<IncidentDto[]>(
          `/organizations/${activeOrganization.id}/monitors/${monitorId}/incidents?page=1&limit=10`,
          { organizationId: activeOrganization.id },
        ),
      ]);

      setMonitor(monData);
      setStats(statsData);
      setRecentChecks(checksRes.data);
      setIncidents(incidentsRes.data);

      setEditName(monData.name);
      setEditTarget(monData.target);
      setEditInterval(String(monData.intervalSeconds));
      setEditTimeoutMs(String(monData.timeoutMs));
      setEditFailureThreshold(String(monData.failureThreshold));
      setEditRecoveryThreshold(String(monData.recoveryThreshold));
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to load monitor details.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [activeOrganization, monitorId]);

  React.useEffect(() => {
    void loadMonitorData();
  }, [loadMonitorData]);

  async function handlePauseOrResume() {
    if (!activeOrganization || !monitor) return;
    setIsBusy(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const action = monitor.enabled ? 'pause' : 'resume';
      await apiRequest<MonitorDto>(
        `/organizations/${activeOrganization.id}/monitors/${monitor.id}/${action}`,
        {
          method: 'POST',
          body: {},
          organizationId: activeOrganization.id,
        },
      );
      setSuccessMessage(
        monitor.enabled ? 'Monitor paused and unscheduled.' : 'Monitor resumed and rescheduled.',
      );
      await loadMonitorData();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to change monitor state.',
      );
    } finally {
      setIsBusy(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrganization || !monitor) return;
    setIsBusy(true);
    setError(null);
    setSuccessMessage(null);
    try {
      await apiRequest<MonitorDto>(
        `/organizations/${activeOrganization.id}/monitors/${monitor.id}`,
        {
          method: 'PATCH',
          organizationId: activeOrganization.id,
          body: {
            name: editName.trim(),
            target: editTarget.trim(),
            intervalSeconds: Number(editInterval),
            timeoutMs: Number(editTimeoutMs),
            failureThreshold: Number(editFailureThreshold),
            recoveryThreshold: Number(editRecoveryThreshold),
          },
        },
      );
      setSuccessMessage('Monitor configuration updated.');
      await loadMonitorData();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to update monitor settings.',
      );
    } finally {
      setIsBusy(false);
    }
  }

  async function handleDelete() {
    if (!activeOrganization || !monitor) return;
    setIsBusy(true);
    setError(null);
    try {
      await apiRequest<{ deleted: true; id: string }>(
        `/organizations/${activeOrganization.id}/monitors/${monitor.id}`,
        {
          method: 'DELETE',
          organizationId: activeOrganization.id,
        },
      );
      router.push('/monitors');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to delete monitor.');
      setIsBusy(false);
    }
  }

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-4 sm:grid-cols-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!monitor) {
    return (
      <div className="space-y-4">
        <Button asChild variant="ghost" size="sm">
          <Link href="/monitors">
            <ArrowLeft className="h-4 w-4 mr-1" />
            Back to Monitors
          </Link>
        </Button>
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          {error || 'Monitor could not be found.'}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Link href="/monitors" className="hover:underline flex items-center gap-1">
              <ArrowLeft className="h-3.5 w-3.5" />
              Monitors
            </Link>
            <span>/</span>
            <span className="font-mono">{monitor.id.slice(0, 8)}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight">{monitor.name}</h1>
            <MonitorStatusBadge status={monitor.status} />
            <Badge variant="outline">{formatMonitorTypeLabel(monitor.type)}</Badge>
          </div>
          <p className="text-sm font-mono text-muted-foreground break-all">
            {monitor.target}
            {monitor.port ? `:${monitor.port}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadMonitorData()}
            disabled={isBusy}
          >
            <RefreshCw className="h-4 w-4 mr-1.5" />
            Refresh
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href={`/monitors/${monitor.id}/history`}>
              <History className="h-4 w-4 mr-1.5" />
              Full History
            </Link>
          </Button>
          {canWrite && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void handlePauseOrResume()}
                disabled={isBusy}
              >
                {monitor.enabled ? (
                  <>
                    <Pause className="h-4 w-4 mr-1.5" />
                    Pause
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4 mr-1.5" />
                    Resume
                  </>
                )}
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => setShowDeleteConfirm(true)}
                disabled={isBusy}
              >
                <Trash2 className="h-4 w-4 mr-1.5" />
                Delete
              </Button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successMessage && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
          {successMessage}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Checks Recorded</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{stats?.totalChecks ?? 0}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Observed Uptime</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {stats ? `${stats.uptimePercentage}%` : '—'}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Average Latency</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {stats?.avgLatencyMs !== null && stats?.avgLatencyMs !== undefined
                ? `${Math.round(stats.avgLatencyMs)} ms`
                : '—'}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Failed Checks</CardDescription>
            <CardTitle className="text-2xl tabular-nums text-destructive">
              {stats?.failedChecks ?? 0}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {monitor.type === MonitorType.SSL_CERTIFICATE && monitor.sslCertificate && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Lock className="h-4 w-4 text-primary" />
              TLS / SSL Certificate Metadata
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-4 text-sm">
            <div>
              <span className="text-xs text-muted-foreground block">Subject</span>
              <span className="font-mono text-xs">{monitor.sslCertificate.subject}</span>
            </div>
            <div>
              <span className="text-xs text-muted-foreground block">Issuer</span>
              <span className="font-mono text-xs">{monitor.sslCertificate.issuer}</span>
            </div>
            <div>
              <span className="text-xs text-muted-foreground block">Expires On</span>
              <span className="font-medium">
                {new Date(monitor.sslCertificate.validTo).toLocaleDateString()} (
                {monitor.sslCertificate.daysRemaining}d remaining)
              </span>
            </div>
            <div>
              <span className="text-xs text-muted-foreground block">Validation</span>
              <Badge
                variant={
                  monitor.sslCertificate.hostnameValid && !monitor.sslCertificate.isExpired
                    ? 'success'
                    : 'destructive'
                }
              >
                {monitor.sslCertificate.isExpired
                  ? 'Expired'
                  : monitor.sslCertificate.hostnameValid
                    ? 'Valid & Matched'
                    : 'Hostname Mismatch'}
              </Badge>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent Check Results</CardTitle>
            <CardDescription>Latest 10 monitoring probes</CardDescription>
          </CardHeader>
          <CardContent>
            {recentChecks.length === 0 ? (
              <p className="text-sm text-muted-foreground py-6 text-center">
                No check executions recorded yet. Start the background worker to begin scheduled probing.
              </p>
            ) : (
              <div className="space-y-2">
                {recentChecks.map((check) => (
                  <div
                    key={check.id}
                    className="flex items-center justify-between text-xs border rounded-md px-3 py-2"
                  >
                    <div className="flex items-center gap-2">
                      <CheckOutcomeBadge outcome={check.outcome} />
                      <span className="text-muted-foreground">
                        {new Date(check.checkedAt).toLocaleString()}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 font-mono">
                      {check.statusCode ? <span>HTTP {check.statusCode}</span> : null}
                      <span>{check.responseTimeMs} ms</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Monitor Incidents</CardTitle>
            <CardDescription>
              Threshold-triggered outages ({monitor.failureThreshold} fail / {monitor.recoveryThreshold} recover)
            </CardDescription>
          </CardHeader>
          <CardContent>
            {incidents.length === 0 ? (
              <p className="text-sm text-muted-foreground py-6 text-center">
                No incidents recorded for this monitor.
              </p>
            ) : (
              <div className="space-y-3">
                {incidents.map((incident) => (
                  <div key={incident.id} className="border rounded-md p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-sm">{incident.title}</span>
                      <IncidentStatusBadge status={incident.status} />
                    </div>
                    {incident.reason && (
                      <p className="text-muted-foreground">{incident.reason}</p>
                    )}
                    <div className="text-muted-foreground flex flex-wrap gap-4 pt-1">
                      <span>Started: {new Date(incident.startedAt).toLocaleString()}</span>
                      {incident.resolvedAt && (
                        <span>
                          Resolved: {new Date(incident.resolvedAt).toLocaleString()}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {canWrite && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Edit Settings</CardTitle>
            <CardDescription>
              Updating interval or target automatically updates the BullMQ job scheduler.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleSaveSettings(e)} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="edit-name">Monitor Name</Label>
                  <Input
                    id="edit-name"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-target">Target</Label>
                  <Input
                    id="edit-target"
                    value={editTarget}
                    onChange={(e) => setEditTarget(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-4">
                <div className="space-y-2">
                  <Label htmlFor="edit-interval">Interval (s)</Label>
                  <Input
                    id="edit-interval"
                    type="number"
                    min={30}
                    max={86400}
                    value={editInterval}
                    onChange={(e) => setEditInterval(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-timeout">Timeout (ms)</Label>
                  <Input
                    id="edit-timeout"
                    type="number"
                    min={1000}
                    max={30000}
                    value={editTimeoutMs}
                    onChange={(e) => setEditTimeoutMs(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-fail">Failure Threshold</Label>
                  <Input
                    id="edit-fail"
                    type="number"
                    min={1}
                    max={20}
                    value={editFailureThreshold}
                    onChange={(e) => setEditFailureThreshold(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-recover">Recovery Threshold</Label>
                  <Input
                    id="edit-recover"
                    type="number"
                    min={1}
                    max={20}
                    value={editRecoveryThreshold}
                    onChange={(e) => setEditRecoveryThreshold(e.target.value)}
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <Button type="submit" size="sm" disabled={isBusy}>
                  <Save className="h-4 w-4 mr-1.5" />
                  Save Changes
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <ConfirmDialog
        open={showDeleteConfirm}
        title="Delete Monitor"
        description={`Delete "${monitor.name}" and stop all future monitoring schedules?`}
        confirmLabel="Delete Monitor"
        isLoading={isBusy}
        onConfirm={handleDelete}
        onCancel={() => setShowDeleteConfirm(false)}
      />
    </div>
  );
}
