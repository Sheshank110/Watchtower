'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  Bell,
  CheckCircle2,
  Cpu,
  Globe,
  Network,
  RefreshCw,
  Server,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { DashboardOverviewDto } from '@watchtower/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { useWatchtowerRealtime } from '@/lib/realtime';

interface HealthResponse {
  uptime24hPercent: number | null;
  totalChecks24h: number;
  latencyTrend: Array<{ bucket: string; avgLatencyMs: number; uptimePercent: number }>;
  agents: Array<{ id: string; hostname: string; platform: string; status: string; lastHeartbeatAt: string | null }>;
  applications: Array<{ id: string; name: string; environment: string; healthStatus: string; lastHeartbeatAt: string | null }>;
  networkDevices: Array<{ id: string; name: string; deviceType: string; isOnline: boolean; lastCheckedAt: string | null }>;
  notifications24h: { sent: number; failed: number; pending: number };
}

interface ActivityResponse {
  recentIncidents: Array<{
    id: string;
    title: string;
    source: string;
    severity: string;
    status: string;
    startedAt: string;
  }>;
  recentChecks: Array<{
    id: string;
    monitorId: string;
    monitorName: string;
    monitorType: string;
    outcome: string;
    isUp: boolean;
    responseTimeMs: number;
    checkedAt: string;
  }>;
}

export default function DashboardPage() {
  const { user, activeOrganization } = useAuth();
  const [overview, setOverview] = React.useState<DashboardOverviewDto | null>(null);
  const [health, setHealth] = React.useState<HealthResponse | null>(null);
  const [activity, setActivity] = React.useState<ActivityResponse | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const loadDashboard = React.useCallback(async () => {
    if (!activeOrganization) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const q = `?organizationId=${encodeURIComponent(activeOrganization.id)}`;
      const [ov, hl, act] = await Promise.all([
        apiRequest<DashboardOverviewDto>(`/dashboard/overview${q}`, {
          organizationId: activeOrganization.id,
        }),
        apiRequest<HealthResponse>(`/dashboard/health${q}`, {
          organizationId: activeOrganization.id,
        }),
        apiRequest<ActivityResponse>(`/dashboard/activity${q}`, {
          organizationId: activeOrganization.id,
        }),
      ]);
      setOverview(ov);
      setHealth(hl);
      setActivity(act);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to load dashboard metrics.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [activeOrganization]);

  React.useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const { connected } = useWatchtowerRealtime(activeOrganization?.id, () => {
    void loadDashboard();
  });

  if (isLoading && !overview) {
    return (
      <div className="space-y-6 max-w-7xl mx-auto">
        <Skeleton className="h-24 w-full" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-6 rounded-xl bg-card border shadow-sm">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-xl font-bold tracking-tight text-foreground">
              {activeOrganization ? activeOrganization.name : 'Watchtower Command'}
            </h2>
            {overview && (
              <Badge variant="outline" className="font-mono text-xs">
                {overview.subscription.planName} ({overview.subscription.tier})
              </Badge>
            )}
            <Badge variant={connected ? 'default' : 'secondary'}>
              {connected ? 'WebSocket Connected' : 'API Sync Mode'}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Operator: <strong className="text-foreground">{user?.fullName}</strong> • Real-time operational overview
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="outline" size="sm" onClick={() => void loadDashboard()}>
            <RefreshCw className="h-4 w-4 mr-1.5" /> Refresh
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href="/reports">Reports</Link>
          </Button>
          <Button size="sm" asChild>
            <Link href="/monitors/new">Add Monitor</Link>
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {overview && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center justify-between">
                  <span>Synthetic Monitors</span>
                  <Globe className="h-4 w-4 text-primary" />
                </CardDescription>
                <CardTitle className="text-2xl">{overview.totalMonitors}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground flex gap-3">
                <span className="text-emerald-600 dark:text-emerald-400">
                  {overview.onlineMonitors} up
                </span>
                <span className="text-destructive">{overview.offlineMonitors} down</span>
                <span>{overview.pausedMonitors} paused</span>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center justify-between">
                  <span>Server Agents</span>
                  <Server className="h-4 w-4 text-primary" />
                </CardDescription>
                <CardTitle className="text-2xl">{overview.registeredAgents}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground flex gap-3">
                <span className="text-emerald-600 dark:text-emerald-400">
                  {overview.onlineAgents} online
                </span>
                <span className="text-destructive">{overview.offlineAgents} offline</span>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center justify-between">
                  <span>Apps &amp; Network Devices</span>
                  <Network className="h-4 w-4 text-primary" />
                </CardDescription>
                <CardTitle className="text-2xl">
                  {overview.monitoredApplications + overview.networkDevices}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground flex gap-3 flex-wrap">
                <span>
                  {overview.healthyApplications}/{overview.monitoredApplications} apps healthy
                </span>
                <span>
                  {overview.onlineNetworkDevices}/{overview.networkDevices} SNMP online
                </span>
                <span>{overview.iotDevices} IoT</span>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center justify-between">
                  <span>Incidents &amp; Alerts</span>
                  <AlertTriangle className="h-4 w-4 text-destructive" />
                </CardDescription>
                <CardTitle className="text-2xl">{overview.openIncidents}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground flex gap-3">
                <span>{overview.openIncidents} open</span>
                <span className="text-emerald-600 dark:text-emerald-400">
                  {overview.recentRecoveries} resolved (7d)
                </span>
                <span>{overview.unreadNotifications} unread</span>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-base flex items-center justify-between">
                  <span>24h Response Latency &amp; Uptime Trend</span>
                  <Badge variant="outline">
                    {health?.uptime24hPercent !== null && health?.uptime24hPercent !== undefined
                      ? `${health.uptime24hPercent}% (${health.totalChecks24h} checks)`
                      : 'No probe samples in last 24h'}
                  </Badge>
                </CardTitle>
                <CardDescription>
                  Hourly average response time (ms) from recorded monitoring executions.
                </CardDescription>
              </CardHeader>
              <CardContent className="h-64">
                {!health || health.latencyTrend.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-sm text-muted-foreground">
                    <Activity className="h-8 w-8 mb-2 opacity-60" />
                    <p>No monitor checks recorded yet in the last 24 hours.</p>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={health.latencyTrend}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                      <XAxis
                        dataKey="bucket"
                        tickFormatter={(v: string) => v.slice(11, 16)}
                        fontSize={11}
                      />
                      <YAxis fontSize={11} unit="ms" />
                      <Tooltip />
                      <Area
                        type="monotone"
                        dataKey="avgLatencyMs"
                        stroke="hsl(var(--primary))"
                        fill="hsl(var(--primary))"
                        fillOpacity={0.2}
                        name="Avg Latency (ms)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Plan Quota &amp; Notifications</CardTitle>
                <CardDescription>
                  Active tier: {overview.subscription.planName}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div>
                  <div className="flex justify-between mb-1">
                    <span>Monitors</span>
                    <span className="font-mono">
                      {overview.subscription.monitorsUsed} / {overview.subscription.monitorsLimit}
                    </span>
                  </div>
                  <div className="h-2 rounded bg-muted overflow-hidden">
                    <div
                      className="h-full bg-primary"
                      style={{
                        width: `${Math.min(100, Math.round((overview.subscription.monitorsUsed / Math.max(1, overview.subscription.monitorsLimit)) * 100))}%`,
                      }}
                    />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between mb-1">
                    <span>Agents</span>
                    <span className="font-mono">
                      {overview.subscription.agentsUsed} / {overview.subscription.agentsLimit}
                    </span>
                  </div>
                  <div className="h-2 rounded bg-muted overflow-hidden">
                    <div
                      className="h-full bg-primary"
                      style={{
                        width: `${Math.min(100, Math.round((overview.subscription.agentsUsed / Math.max(1, overview.subscription.agentsLimit)) * 100))}%`,
                      }}
                    />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between mb-1">
                    <span>Applications</span>
                    <span className="font-mono">
                      {overview.subscription.appsUsed} / {overview.subscription.appsLimit}
                    </span>
                  </div>
                  <div className="h-2 rounded bg-muted overflow-hidden">
                    <div
                      className="h-full bg-primary"
                      style={{
                        width: `${Math.min(100, Math.round((overview.subscription.appsUsed / Math.max(1, overview.subscription.appsLimit)) * 100))}%`,
                      }}
                    />
                  </div>
                </div>
                <div className="pt-2 border-t flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <Bell className="h-3.5 w-3.5" /> Notifications (24h)
                  </span>
                  <span className="font-mono">
                    {health?.notifications24h.sent ?? 0} sent / {health?.notifications24h.failed ?? 0} failed
                  </span>
                </div>
                <Button variant="outline" size="sm" className="w-full" asChild>
                  <Link href="/billing/subscription">Manage Subscription</Link>
                </Button>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-base">Recent Incidents</CardTitle>
                  <CardDescription>Across monitors, agents, apps, SNMP &amp; IoT.</CardDescription>
                </div>
                <Button variant="ghost" size="sm" asChild>
                  <Link href="/incidents">Open Center</Link>
                </Button>
              </CardHeader>
              <CardContent>
                {!activity || activity.recentIncidents.length === 0 ? (
                  <div className="py-8 text-center text-xs text-muted-foreground">
                    <CheckCircle2 className="h-6 w-6 mx-auto mb-1.5 text-emerald-500" />
                    All systems operational — no recent incidents.
                  </div>
                ) : (
                  <div className="space-y-2 text-xs">
                    {activity.recentIncidents.slice(0, 6).map((inc) => (
                      <Link
                        key={inc.id}
                        href={`/incidents/${inc.id}`}
                        className="flex items-center justify-between border rounded p-2.5 hover:bg-muted/50 transition-colors"
                      >
                        <div className="truncate pr-2">
                          <p className="font-medium truncate">{inc.title}</p>
                          <p className="text-muted-foreground">
                            {inc.source} • {new Date(inc.startedAt).toLocaleString()}
                          </p>
                        </div>
                        <Badge variant={inc.status === 'RESOLVED' ? 'outline' : 'destructive'}>
                          {inc.status}
                        </Badge>
                      </Link>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-base">Recent Monitoring Activity</CardTitle>
                  <CardDescription>Latest recorded synthetic check outcomes.</CardDescription>
                </div>
                <Button variant="ghost" size="sm" asChild>
                  <Link href="/monitors">View Monitors</Link>
                </Button>
              </CardHeader>
              <CardContent>
                {!activity || activity.recentChecks.length === 0 ? (
                  <div className="py-8 text-center text-xs text-muted-foreground">
                    <Cpu className="h-6 w-6 mx-auto mb-1.5 opacity-60" />
                    No check history recorded yet.
                  </div>
                ) : (
                  <div className="space-y-2 text-xs">
                    {activity.recentChecks.slice(0, 6).map((chk) => (
                      <div key={chk.id} className="flex items-center justify-between border-b pb-1.5">
                        <div className="truncate pr-2">
                          <span className="font-medium">{chk.monitorName}</span>{' '}
                          <span className="text-muted-foreground">({chk.monitorType})</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono text-muted-foreground">
                            {chk.responseTimeMs}ms
                          </span>
                          <Badge variant={chk.isUp ? 'outline' : 'destructive'}>
                            {chk.outcome}
                          </Badge>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
