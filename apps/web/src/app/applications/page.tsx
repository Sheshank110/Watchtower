'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  Activity,
  AppWindow,
  Check,
  Copy,
  ExternalLink,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  ApplicationDto,
  ApplicationEnvironment,
  ApplicationHealthStatus,
  CreatedApplicationDto,
  PaginationMeta,
  Permissions,
} from '@watchtower/shared';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest, apiRequestWithMeta } from '@/lib/api-client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';

function appHealthBadge(status: ApplicationHealthStatus) {
  switch (status) {
    case ApplicationHealthStatus.HEALTHY:
      return <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30">HEALTHY</Badge>;
    case ApplicationHealthStatus.DEGRADED:
      return <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30">DEGRADED</Badge>;
    case ApplicationHealthStatus.DOWN:
      return <Badge variant="destructive">DOWN</Badge>;
    default:
      return <Badge variant="outline">PENDING</Badge>;
  }
}

export default function ApplicationsPage() {
  const { activeOrganization, hasPermission } = useAuth();
  const canWrite = hasPermission(Permissions.MONITOR_WRITE);

  const [applications, setApplications] = React.useState<ApplicationDto[]>([]);
  const [meta, setMeta] = React.useState<PaginationMeta | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [showCreateForm, setShowCreateForm] = React.useState(false);
  const [name, setName] = React.useState('');
  const [environment, setEnvironment] = React.useState<ApplicationEnvironment>(
    ApplicationEnvironment.PRODUCTION,
  );
  const [version, setVersion] = React.useState('1.0.0');
  const [heartbeatIntervalSeconds, setHeartbeatIntervalSeconds] = React.useState('60');
  const [failureThreshold, setFailureThreshold] = React.useState('3');
  const [submitting, setSubmitting] = React.useState(false);
  const [createdResult, setCreatedResult] = React.useState<CreatedApplicationDto | null>(null);
  const [copiedKey, setCopiedKey] = React.useState(false);
  const [deleteTarget, setDeleteTarget] = React.useState<ApplicationDto | null>(null);

  const loadApplications = React.useCallback(async () => {
    if (!activeOrganization) return;
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiRequestWithMeta<ApplicationDto[]>(
        `/organizations/${activeOrganization.id}/applications?page=1&limit=25`,
        { organizationId: activeOrganization.id },
      );
      setApplications(res.data);
      setMeta(res.meta ?? null);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load applications');
    } finally {
      setIsLoading(false);
    }
  }, [activeOrganization]);

  React.useEffect(() => {
    void loadApplications();
  }, [loadApplications]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrganization) return;
    setSubmitting(true);
    setError(null);
    try {
      const created = await apiRequest<CreatedApplicationDto>(
        `/organizations/${activeOrganization.id}/applications`,
        {
          method: 'POST',
          organizationId: activeOrganization.id,
          body: JSON.stringify({
            name: name.trim(),
            environment,
            version: version.trim() || null,
            heartbeatIntervalSeconds: Number(heartbeatIntervalSeconds) || 60,
            failureThreshold: Number(failureThreshold) || 3,
          }),
        },
      );
      setCreatedResult(created);
      setName('');
      setShowCreateForm(false);
      await loadApplications();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to register application');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!activeOrganization || !deleteTarget) return;
    try {
      await apiRequest(
        `/organizations/${activeOrganization.id}/applications/${deleteTarget.id}`,
        {
          method: 'DELETE',
          organizationId: activeOrganization.id,
        },
      );
      setDeleteTarget(null);
      await loadApplications();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to delete application');
      setDeleteTarget(null);
    }
  };

  const handleCopyKey = async () => {
    if (!createdResult) return;
    await navigator.clipboard.writeText(createdResult.rawApiKey);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 2000);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <AppWindow className="h-6 w-6 text-primary" />
            Applications &amp; Background Jobs
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Monitor application heartbeats, deployment versions, and scheduled background jobs.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadApplications()}>
            <RefreshCw className="h-4 w-4 mr-1.5" />
            Refresh
          </Button>
          {canWrite && (
            <Button size="sm" onClick={() => setShowCreateForm((v) => !v)}>
              <Plus className="h-4 w-4 mr-1.5" />
              Register Application
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {createdResult && (
        <Card className="border-emerald-500/40 bg-emerald-500/5">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">
              Application Registered: {createdResult.application.name}
            </CardTitle>
            <CardDescription>
              Copy your ingestion key now. Watchtower stores only its SHA-256 hash and will not show it again.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center gap-2">
              <code className="flex-1 rounded border bg-background px-3 py-2 text-xs font-mono break-all">
                {createdResult.rawApiKey}
              </code>
              <Button variant="outline" size="sm" onClick={() => void handleCopyKey()}>
                {copiedKey ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground font-mono">
              POST /api/v1/applications/{createdResult.application.id}/heartbeat with header X-Application-Key
            </p>
          </CardContent>
        </Card>
      )}

      {showCreateForm && canWrite && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Register New Application</CardTitle>
            <CardDescription>
              Configure heartbeat expectations and failure thresholds for missed heartbeats.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="app-name">Application Name</Label>
                <Input
                  id="app-name"
                  required
                  placeholder="billing-worker-prod"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="app-env">Environment</Label>
                <select
                  id="app-env"
                  value={environment}
                  onChange={(e) => setEnvironment(e.target.value as ApplicationEnvironment)}
                  className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                >
                  {Object.values(ApplicationEnvironment).map((env) => (
                    <option key={env} value={env}>
                      {env}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="app-version">Version</Label>
                <Input
                  id="app-version"
                  placeholder="1.0.0"
                  value={version}
                  onChange={(e) => setVersion(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="app-interval">Heartbeat Interval (sec)</Label>
                <Input
                  id="app-interval"
                  type="number"
                  min={15}
                  max={86400}
                  value={heartbeatIntervalSeconds}
                  onChange={(e) => setHeartbeatIntervalSeconds(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="app-threshold">Missed Threshold</Label>
                <Input
                  id="app-threshold"
                  type="number"
                  min={1}
                  max={20}
                  value={failureThreshold}
                  onChange={(e) => setFailureThreshold(e.target.value)}
                />
              </div>
              <div className="flex items-end gap-2 sm:col-span-2">
                <Button type="submit" disabled={submitting}>
                  {submitting ? 'Creating...' : 'Create Application'}
                </Button>
                <Button type="button" variant="ghost" onClick={() => setShowCreateForm(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : applications.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-2">
            <Activity className="h-8 w-8 text-muted-foreground mx-auto" />
            <p className="text-sm font-medium">No applications registered yet</p>
            <p className="text-xs text-muted-foreground">
              Register an application to receive passive heartbeat pushes and track background job runs.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {applications.map((app) => (
            <Card key={app.id}>
              <CardContent className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <Link
                      href={`/applications/${app.id}`}
                      className="font-semibold text-base hover:text-primary transition-colors"
                    >
                      {app.name}
                    </Link>
                    {appHealthBadge(app.healthStatus)}
                    <Badge variant="outline">{app.environment}</Badge>
                    {app.version && (
                      <span className="text-xs font-mono text-muted-foreground">
                        v{app.version}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Key prefix: <code className="font-mono">{app.apiKeyPrefix}...</code> • Interval:{' '}
                    {app.heartbeatIntervalSeconds}s • Last heartbeat:{' '}
                    {app.lastHeartbeatAt ? new Date(app.lastHeartbeatAt).toLocaleString() : 'Never'}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Link href={`/applications/${app.id}`}>
                    <Button variant="outline" size="sm">
                      <ExternalLink className="h-4 w-4 mr-1.5" />
                      Inspect
                    </Button>
                  </Link>
                  {canWrite && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      onClick={() => setDeleteTarget(app)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
          {meta && (
            <p className="text-xs text-muted-foreground text-right">
              Showing {applications.length} of {meta.total} applications
            </p>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Application"
        description={`Soft-delete "${deleteTarget?.name}"? Its API key will stop accepting heartbeats and job events immediately.`}
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
