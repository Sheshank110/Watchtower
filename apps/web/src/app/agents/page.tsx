'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ExternalLink,
  KeyRound,
  RefreshCw,
  Search,
  Server,
  ShieldBan,
  Terminal,
} from 'lucide-react';
import {
  AgentDto,
  AgentStatus,
  PaginationMeta,
  Permissions,
} from '@watchtower/shared';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest, apiRequestWithMeta } from '@/lib/api-client';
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
import { Skeleton } from '@/components/ui/skeleton';

export default function AgentsPage() {
  const { activeOrganization, hasPermission } = useAuth();
  const canWrite = hasPermission(Permissions.MONITOR_WRITE);

  const [agents, setAgents] = React.useState<AgentDto[]>([]);
  const [meta, setMeta] = React.useState<PaginationMeta | null>(null);
  const [page, setPage] = React.useState(1);
  const [statusFilter, setStatusFilter] = React.useState('');
  const [search, setSearch] = React.useState('');
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = React.useState<AgentDto | null>(null);
  const [isRevoking, setIsRevoking] = React.useState(false);

  const fetchAgents = React.useCallback(async () => {
    if (!activeOrganization) return;
    setIsLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '25',
      });
      if (statusFilter) params.set('status', statusFilter);
      if (search.trim()) params.set('search', search.trim());

      const res = await apiRequestWithMeta<AgentDto[]>(
        `/organizations/${activeOrganization.id}/agents?${params.toString()}`,
        { organizationId: activeOrganization.id },
      );
      setAgents(res.data);
      setMeta(res.meta ?? null);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to fetch agents.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [activeOrganization, page, statusFilter, search]);

  React.useEffect(() => {
    void fetchAgents();
  }, [fetchAgents]);

  async function handleConfirmRevoke() {
    if (!activeOrganization || !revokeTarget) return;
    setIsRevoking(true);
    setError(null);
    try {
      await apiRequest<AgentDto>(
        `/organizations/${activeOrganization.id}/agents/${revokeTarget.id}/revoke`,
        {
          method: 'POST',
          body: {},
          organizationId: activeOrganization.id,
        },
      );
      setRevokeTarget(null);
      await fetchAgents();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to revoke agent.',
      );
    } finally {
      setIsRevoking(false);
    }
  }

  const totalCount = meta?.total ?? agents.length;
  const onlineCount = agents.filter((a) => a.status === AgentStatus.ONLINE).length;
  const offlineCount = agents.filter((a) => a.status === AgentStatus.OFFLINE).length;
  const revokedCount = agents.filter((a) => a.status === AgentStatus.REVOKED).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Server Agents</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Enrolled Windows, Linux, and macOS monitoring agents reporting telemetry for{' '}
            <span className="font-medium text-foreground">
              {activeOrganization?.name ?? 'your organization'}
            </span>
            .
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void fetchAgents()}
            disabled={isLoading}
          >
            <RefreshCw className={`h-4 w-4 mr-1.5 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href="/agents/install">
              <Terminal className="h-4 w-4 mr-1.5" />
              Install Guide
            </Link>
          </Button>
          {canWrite && (
            <Button asChild size="sm">
              <Link href="/agents/enroll">
                <KeyRound className="h-4 w-4 mr-1.5" />
                Enroll Agent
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
            <CardDescription>Total Enrolled</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{totalCount}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Online</CardDescription>
            <CardTitle className="text-2xl tabular-nums text-emerald-600 dark:text-emerald-400">
              {onlineCount}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Offline / Stale</CardDescription>
            <CardTitle className="text-2xl tabular-nums text-destructive">
              {offlineCount}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Revoked</CardDescription>
            <CardTitle className="text-2xl tabular-nums text-muted-foreground">
              {revokedCount}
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
                placeholder="Search hostname or OS..."
                className="pl-9"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => {
                setPage(1);
                setStatusFilter(e.target.value);
              }}
              aria-label="Filter agents by status"
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">All Statuses</option>
              <option value={AgentStatus.ONLINE}>ONLINE</option>
              <option value={AgentStatus.OFFLINE}>OFFLINE</option>
              <option value={AgentStatus.PENDING}>PENDING</option>
              <option value={AgentStatus.DEGRADED}>DEGRADED</option>
              <option value={AgentStatus.REVOKED}>REVOKED</option>
            </select>
          </div>
        </CardHeader>

        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          ) : agents.length === 0 ? (
            <div className="text-center py-12 border border-dashed rounded-lg">
              <Server className="h-10 w-10 text-muted-foreground mx-auto mb-3" />
              <h3 className="font-semibold text-base">No enrolled server agents</h3>
              <p className="text-sm text-muted-foreground max-w-md mx-auto mt-1">
                Generate a single-use enrollment token and run the Watchtower agent CLI on Windows, Linux, or macOS hosts.
              </p>
              {canWrite && (
                <Button asChild size="sm" className="mt-4">
                  <Link href="/agents/enroll">
                    <KeyRound className="h-4 w-4 mr-1.5" />
                    Generate Enrollment Token
                  </Link>
                </Button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                    <th className="py-3 pr-4 font-medium">Hostname</th>
                    <th className="py-3 px-3 font-medium">Operating System</th>
                    <th className="py-3 px-3 font-medium">Hardware</th>
                    <th className="py-3 px-3 font-medium">Status</th>
                    <th className="py-3 px-3 font-medium">Version</th>
                    <th className="py-3 px-3 font-medium">Last Heartbeat</th>
                    <th className="py-3 pl-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {agents.map((agent) => (
                    <tr key={agent.id} className="hover:bg-muted/30 transition-colors">
                      <td className="py-3.5 pr-4">
                        <Link
                          href={`/agents/${agent.id}`}
                          className="font-medium text-foreground hover:text-primary hover:underline flex items-center gap-1.5"
                        >
                          {agent.hostname}
                          <ExternalLink className="h-3.5 w-3.5 opacity-50" />
                        </Link>
                        <div className="text-xs text-muted-foreground font-mono mt-0.5">
                          {agent.id.slice(0, 8)} • {agent.architecture}
                        </div>
                      </td>
                      <td className="py-3.5 px-3">
                        <Badge variant="outline">{agent.platform}</Badge>
                        <span className="text-xs text-muted-foreground ml-2">
                          {agent.osDistro} {agent.osRelease}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 text-xs text-muted-foreground tabular-nums">
                        {agent.cpuCores} vCPU • {formatBytes(agent.totalMemoryBytes)} RAM
                      </td>
                      <td className="py-3.5 px-3">
                        <AgentStatusBadge status={agent.status} />
                      </td>
                      <td className="py-3.5 px-3 font-mono text-xs">
                        v{agent.agentVersion}
                      </td>
                      <td className="py-3.5 px-3 text-xs text-muted-foreground">
                        {agent.lastHeartbeatAt
                          ? new Date(agent.lastHeartbeatAt).toLocaleString()
                          : 'Awaiting heartbeat'}
                      </td>
                      <td className="py-3.5 pl-3 text-right">
                        {canWrite && agent.status !== AgentStatus.REVOKED && (
                          <Button
                            variant="ghost"
                            size="sm"
                            title="Revoke agent credentials"
                            onClick={() => setRevokeTarget(agent)}
                          >
                            <ShieldBan className="h-4 w-4 text-destructive" />
                          </Button>
                        )}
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
                Page {meta.page} of {meta.totalPages} ({meta.total} agents)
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
        open={Boolean(revokeTarget)}
        title="Revoke Monitoring Agent"
        description={
          revokeTarget
            ? `Revoke agent "${revokeTarget.hostname}"? All active agent credentials will be immediately invalidated.`
            : ''
        }
        confirmLabel="Revoke Agent"
        isLoading={isRevoking}
        onConfirm={handleConfirmRevoke}
        onCancel={() => setRevokeTarget(null)}
      />
    </div>
  );
}
