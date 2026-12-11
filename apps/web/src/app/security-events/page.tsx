'use client';

import * as React from 'react';
import Link from 'next/link';
import { RefreshCw, ShieldAlert, Sliders } from 'lucide-react';
import {
  Permissions,
  SecurityDetectionDto,
  SecurityEventDto,
  SecuritySeverity,
} from '@watchtower/shared';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest, apiRequestWithMeta } from '@/lib/api-client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

function severityBadge(severity: SecuritySeverity) {
  switch (severity) {
    case SecuritySeverity.CRITICAL:
    case SecuritySeverity.HIGH:
      return <Badge variant="destructive">{severity}</Badge>;
    case SecuritySeverity.MEDIUM:
      return <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30">{severity}</Badge>;
    default:
      return <Badge variant="outline">{severity}</Badge>;
  }
}

export default function SecurityEventsPage() {
  const { activeOrganization, hasPermission } = useAuth();
  const canRead = hasPermission(Permissions.AUDIT_READ);

  const [events, setEvents] = React.useState<SecurityEventDto[]>([]);
  const [detections, setDetections] = React.useState<SecurityDetectionDto[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const loadData = React.useCallback(async () => {
    if (!activeOrganization || !canRead) return;
    setIsLoading(true);
    setError(null);
    try {
      const [eventsRes, detectionsRes] = await Promise.all([
        apiRequestWithMeta<SecurityEventDto[]>(
          `/organizations/${activeOrganization.id}/security-events?page=1&limit=30`,
          { organizationId: activeOrganization.id },
        ),
        apiRequest<SecurityDetectionDto[]>(
          `/organizations/${activeOrganization.id}/security-detections`,
          { organizationId: activeOrganization.id },
        ),
      ]);
      setEvents(eventsRes.data);
      setDetections(detectionsRes);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load security telemetry');
    } finally {
      setIsLoading(false);
    }
  }, [activeOrganization, canRead]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <ShieldAlert className="h-6 w-6 text-primary" />
            Security Event Stream &amp; Detections
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Normalized, redacted security events from authentication, agents, and external products with rule-based detections.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/security-rules">
            <Button variant="outline" size="sm">
              <Sliders className="h-4 w-4 mr-1.5" /> Configure Rules
            </Button>
          </Link>
          <Button variant="outline" size="sm" onClick={() => void loadData()}>
            <RefreshCw className="h-4 w-4 mr-1.5" /> Refresh
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Triggered Detections ({detections.length})</CardTitle>
              <CardDescription>
                Deduplicated alerts produced when event counts cross rule thresholds within configured windows.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {detections.length === 0 ? (
                <p className="text-sm text-muted-foreground">No active or historical detections triggered.</p>
              ) : (
                <div className="space-y-2.5">
                  {detections.map((d) => (
                    <div key={d.id} className="border rounded-md p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-sm">{d.title}</span>
                          {severityBadge(d.severity)}
                          <Badge variant={d.status === 'RESOLVED' ? 'outline' : 'destructive'}>{d.status}</Badge>
                        </div>
                        <p className="text-xs text-muted-foreground mt-1">
                          Rule: {d.ruleName || d.ruleId} • Observed events: {d.eventCount} • Last event:{' '}
                          {new Date(d.lastEventAt).toLocaleString()}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Normalized Security Events</CardTitle>
            </CardHeader>
            <CardContent>
              {events.length === 0 ? (
                <p className="text-sm text-muted-foreground">No security events ingested yet.</p>
              ) : (
                <div className="space-y-2.5 text-xs">
                  {events.map((ev) => (
                    <div key={ev.id} className="border rounded-md p-3 space-y-1">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                          <code className="font-mono font-semibold">{ev.eventType}</code>
                          {severityBadge(ev.severity)}
                          <Badge variant="outline">{ev.category}</Badge>
                        </div>
                        <span className="text-muted-foreground font-mono">
                          {new Date(ev.occurredAt).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-foreground">{ev.description}</p>
                      <p className="text-muted-foreground">
                        Source: {ev.source}
                        {ev.sourceIp ? ` • IP: ${ev.sourceIp}` : ''}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
