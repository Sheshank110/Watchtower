'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  Cpu,
  HardDrive,
  KeyRound,
  Network,
  RefreshCw,
  Save,
  ShieldBan,
} from 'lucide-react';
import {
  AgentDto,
  AgentRotatedCredentialDto,
  AgentStatus,
  AgentStatusSummaryDto,
  Permissions,
} from '@watchtower/shared';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import {
  AgentStatusBadge,
  formatBytes,
} from '@/components/agents/agent-status-badge';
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

export default function AgentDetailPage() {
  const params = useParams<{ agentId: string }>();
  const agentId = params?.agentId;
  const { activeOrganization, hasPermission } = useAuth();
  const canWrite = hasPermission(Permissions.MONITOR_WRITE);

  const [agent, setAgent] = React.useState<AgentDto | null>(null);
  const [statusSummary, setStatusSummary] =
    React.useState<AgentStatusSummaryDto | null>(null);
  const [rotatedSecret, setRotatedSecret] =
    React.useState<AgentRotatedCredentialDto | null>(null);

  const [heartbeatInterval, setHeartbeatInterval] = React.useState('30');
  const [metricsInterval, setMetricsInterval] = React.useState('30');
  const [monitoredProcesses, setMonitoredProcesses] = React.useState('');
  const [monitoredServices, setMonitoredServices] = React.useState('');

  const [isLoading, setIsLoading] = React.useState(true);
  const [isBusy, setIsBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);
  const [showRevokeConfirm, setShowRevokeConfirm] = React.useState(false);

  const loadAgent = React.useCallback(async () => {
    if (!activeOrganization || !agentId) return;
    setIsLoading(true);
    setError(null);
    try {
      const [detail, status] = await Promise.all([
        apiRequest<AgentDto>(
          `/organizations/${activeOrganization.id}/agents/${agentId}`,
          { organizationId: activeOrganization.id },
        ),
        apiRequest<AgentStatusSummaryDto>(
          `/organizations/${activeOrganization.id}/agents/${agentId}/status`,
          { organizationId: activeOrganization.id },
        ),
      ]);
      setAgent(detail);
      setStatusSummary(status);
      setHeartbeatInterval(String(detail.heartbeatIntervalSeconds));
      setMetricsInterval(String(detail.metricsIntervalSeconds));
      setMonitoredProcesses(detail.monitoredProcesses.join(', '));
      setMonitoredServices(detail.monitoredServices.join(', '));
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to fetch agent details.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [activeOrganization, agentId]);

  React.useEffect(() => {
    void loadAgent();
  }, [loadAgent]);

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrganization || !agent) return;
    setIsBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await apiRequest<AgentDto>(
        `/organizations/${activeOrganization.id}/agents/${agent.id}`,
        {
          method: 'PATCH',
          organizationId: activeOrganization.id,
          body: {
            heartbeatIntervalSeconds: Number(heartbeatInterval),
            metricsIntervalSeconds: Number(metricsInterval),
            monitoredProcesses: monitoredProcesses
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
            monitoredServices: monitoredServices
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
          },
        },
      );
      setSuccess('Agent monitoring scope and intervals updated.');
      await loadAgent();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to update agent configuration.',
      );
    } finally {
      setIsBusy(false);
    }
  }

  async function handleRotateCredential() {
    if (!activeOrganization || !agent) return;
    setIsBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const rotated = await apiRequest<AgentRotatedCredentialDto>(
        `/organizations/${activeOrganization.id}/agents/${agent.id}/rotate-credentials`,
        {
          method: 'POST',
          body: {},
          organizationId: activeOrganization.id,
        },
      );
      setRotatedSecret(rotated);
      setSuccess('Agent credential rotated; previous active secret is now invalid.');
      await loadAgent();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to rotate credentials.',
      );
    } finally {
      setIsBusy(false);
    }
  }

  async function handleConfirmRevoke() {
    if (!activeOrganization || !agent) return;
    setIsBusy(true);
    setError(null);
    try {
      await apiRequest<AgentDto>(
        `/organizations/${activeOrganization.id}/agents/${agent.id}/revoke`,
        {
          method: 'POST',
          body: {},
          organizationId: activeOrganization.id,
        },
      );
      setShowRevokeConfirm(false);
      setSuccess('Agent and all credentials permanently revoked.');
      await loadAgent();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to revoke agent.',
      );
    } finally {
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

  if (!agent) {
    return (
      <div className="space-y-4">
        <Button asChild variant="ghost" size="sm">
          <Link href="/agents">
            <ArrowLeft className="h-4 w-4 mr-1" />
            Back to Agents
          </Link>
        </Button>
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          {error || 'Agent not found.'}
        </div>
      </div>
    );
  }

  const latest = agent.latestMetric;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Link href="/agents" className="hover:underline flex items-center gap-1">
              <ArrowLeft className="h-3.5 w-3.5" />
              Server Agents
            </Link>
            <span>/</span>
            <span className="font-mono">{agent.id.slice(0, 8)}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight">{agent.hostname}</h1>
            <AgentStatusBadge status={agent.status} />
            <Badge variant="outline">
              {agent.platform} • {agent.osDistro} {agent.osRelease}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground font-mono">
            Version v{agent.agentVersion} • Arch {agent.architecture}
            {agent.cpuModel ? ` • ${agent.cpuModel}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadAgent()}
            disabled={isBusy}
          >
            <RefreshCw className="h-4 w-4 mr-1.5" />
            Refresh
          </Button>
          {canWrite && agent.status !== AgentStatus.REVOKED && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void handleRotateCredential()}
                disabled={isBusy}
              >
                <KeyRound className="h-4 w-4 mr-1.5" />
                Rotate Credential
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => setShowRevokeConfirm(true)}
                disabled={isBusy}
              >
                <ShieldBan className="h-4 w-4 mr-1.5" />
                Revoke Agent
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

      {success && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
          {success}
        </div>
      )}

      {rotatedSecret && (
        <Card className="border-amber-500/40 bg-amber-500/5">
          <CardHeader>
            <CardTitle className="text-base">
              New Agent Credential Issued (Shown Once)
            </CardTitle>
            <CardDescription>
              Update the host&apos;s stored credential or run <code className="font-mono">watchtower-agent rotate-credentials</code> from the host before rotating out-of-band.
            </CardDescription>
          </CardHeader>
          <CardContent className="font-mono text-xs break-all">
            {rotatedSecret.rawCredential}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <Cpu className="h-3.5 w-3.5" /> CPU Utilization
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {latest?.cpuUsagePercent !== null && latest?.cpuUsagePercent !== undefined
                ? `${latest.cpuUsagePercent}%`
                : 'Awaiting telemetry'}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <HardDrive className="h-3.5 w-3.5" /> Memory Usage
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {latest
                ? `${latest.memoryUsagePercent}%`
                : formatBytes(agent.totalMemoryBytes)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Heartbeat Interval / Lag</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {agent.heartbeatIntervalSeconds}s /{' '}
              {statusSummary?.heartbeatLagSeconds !== null &&
              statusSummary?.heartbeatLagSeconds !== undefined
                ? `${statusSummary.heartbeatLagSeconds}s`
                : '—'}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Last Heartbeat</CardDescription>
            <CardTitle className="text-sm font-medium pt-1">
              {agent.lastHeartbeatAt
                ? new Date(agent.lastHeartbeatAt).toLocaleString()
                : 'Never'}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Hardware & Host Inventory</CardTitle>
          </CardHeader>
          <CardContent className="text-sm space-y-2">
            <div className="flex justify-between py-1 border-b">
              <span className="text-muted-foreground">Manufacturer / Model</span>
              <span>
                {[agent.manufacturer, agent.deviceModel].filter(Boolean).join(' ') || 'N/A'}
              </span>
            </div>
            <div className="flex justify-between py-1 border-b">
              <span className="text-muted-foreground">Logical CPU Cores</span>
              <span>{agent.cpuCores}</span>
            </div>
            <div className="flex justify-between py-1 border-b">
              <span className="text-muted-foreground">Physical Memory</span>
              <span>{formatBytes(agent.totalMemoryBytes)}</span>
            </div>
            <div className="flex justify-between py-1 border-b">
              <span className="text-muted-foreground">Enrolled At</span>
              <span>
                {agent.enrolledAt ? new Date(agent.enrolledAt).toLocaleString() : '—'}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Network className="h-4 w-4" />
              Monitored Services & Credentials
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <h4 className="text-xs font-semibold uppercase text-muted-foreground mb-2">
                Configured Services ({agent.services?.length ?? 0})
              </h4>
              {!agent.services || agent.services.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No monitored system services configured yet.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {agent.services.map((svc) => (
                    <div
                      key={svc.name}
                      className="flex items-center justify-between text-xs border rounded px-2.5 py-1.5"
                    >
                      <span className="font-mono">{svc.name}</span>
                      <Badge variant={svc.supported ? 'outline' : 'warning'}>
                        {svc.status}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase text-muted-foreground mb-2">
                Credentials History
              </h4>
              <div className="space-y-1.5">
                {(agent.credentials ?? []).map((cred) => (
                  <div
                    key={cred.id}
                    className="flex items-center justify-between text-xs border rounded px-2.5 py-1.5"
                  >
                    <span className="font-mono">{cred.keyPrefix}...</span>
                    <Badge
                      variant={
                        cred.status === 'ACTIVE'
                          ? 'success'
                          : cred.status === 'REVOKED'
                            ? 'destructive'
                            : 'secondary'
                      }
                    >
                      {cred.status}
                    </Badge>
                  </div>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {canWrite && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Collection & Allowlist Configuration</CardTitle>
            <CardDescription>
              Specify explicit process names and OS services the read-only agent is permitted to observe.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleSaveConfig(e)} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="hb-interval">Heartbeat Interval (seconds)</Label>
                  <Input
                    id="hb-interval"
                    type="number"
                    min={10}
                    max={3600}
                    value={heartbeatInterval}
                    onChange={(e) => setHeartbeatInterval(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="metrics-interval">Metrics Interval (seconds)</Label>
                  <Input
                    id="metrics-interval"
                    type="number"
                    min={10}
                    max={3600}
                    value={metricsInterval}
                    onChange={(e) => setMetricsInterval(e.target.value)}
                  />
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="monitored-procs">Allowed Process Names (comma-separated)</Label>
                  <Input
                    id="monitored-procs"
                    value={monitoredProcesses}
                    onChange={(e) => setMonitoredProcesses(e.target.value)}
                    placeholder="nginx, postgres, node"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="monitored-svcs">Allowed System Services (comma-separated)</Label>
                  <Input
                    id="monitored-svcs"
                    value={monitoredServices}
                    onChange={(e) => setMonitoredServices(e.target.value)}
                    placeholder="nginx, postgresql, docker"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <Button type="submit" size="sm" disabled={isBusy}>
                  <Save className="h-4 w-4 mr-1.5" />
                  Save Agent Settings
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <ConfirmDialog
        open={showRevokeConfirm}
        title="Revoke Monitoring Agent"
        description={`Immediately revoke "${agent.hostname}" and invalidate all issued agent credentials?`}
        confirmLabel="Revoke Agent"
        isLoading={isBusy}
        onConfirm={handleConfirmRevoke}
        onCancel={() => setShowRevokeConfirm(false)}
      />
    </div>
  );
}
