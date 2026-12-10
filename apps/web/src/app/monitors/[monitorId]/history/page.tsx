'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AlertTriangle, ArrowLeft, RefreshCw } from 'lucide-react';
import {
  MonitorCheckResultDto,
  MonitorDto,
  PaginationMeta,
} from '@watchtower/shared';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest, apiRequestWithMeta } from '@/lib/api-client';
import {
  CheckOutcomeBadge,
  MonitorStatusBadge,
} from '@/components/monitors/monitor-status-badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

export default function MonitorHistoryPage() {
  const params = useParams<{ monitorId: string }>();
  const monitorId = params?.monitorId;
  const { activeOrganization } = useAuth();

  const [monitor, setMonitor] = React.useState<MonitorDto | null>(null);
  const [checks, setChecks] = React.useState<MonitorCheckResultDto[]>([]);
  const [meta, setMeta] = React.useState<PaginationMeta | null>(null);
  const [page, setPage] = React.useState(1);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const loadHistory = React.useCallback(async () => {
    if (!activeOrganization || !monitorId) return;
    setIsLoading(true);
    setError(null);
    try {
      const [monData, checksRes] = await Promise.all([
        apiRequest<MonitorDto>(
          `/organizations/${activeOrganization.id}/monitors/${monitorId}`,
          { organizationId: activeOrganization.id },
        ),
        apiRequestWithMeta<MonitorCheckResultDto[]>(
          `/organizations/${activeOrganization.id}/monitors/${monitorId}/checks?page=${page}&limit=25`,
          { organizationId: activeOrganization.id },
        ),
      ]);
      setMonitor(monData);
      setChecks(checksRes.data);
      setMeta(checksRes.meta ?? null);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to fetch check history.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [activeOrganization, monitorId, page]);

  React.useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1">
            <Link
              href={`/monitors/${monitorId}`}
              className="hover:underline flex items-center gap-1"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Monitor
            </Link>
          </div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight">
              {monitor ? `${monitor.name} — Check History` : 'Check History'}
            </h1>
            {monitor && <MonitorStatusBadge status={monitor.status} />}
          </div>
          {monitor && (
            <p className="text-sm font-mono text-muted-foreground mt-0.5">
              {monitor.target}
            </p>
          )}
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => void loadHistory()}
          disabled={isLoading}
        >
          <RefreshCw className={`h-4 w-4 mr-1.5 ${isLoading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Historical Check Executions</CardTitle>
          <CardDescription>
            Full audit trail of synthetic check outcomes, network timings, and sanitized diagnostics.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : checks.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-10">
              No checks have executed for this monitor yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                    <th className="py-3 pr-4 font-medium">Timestamp</th>
                    <th className="py-3 px-3 font-medium">Outcome</th>
                    <th className="py-3 px-3 font-medium">HTTP Status</th>
                    <th className="py-3 px-3 font-medium">Latency</th>
                    <th className="py-3 px-3 font-medium">DNS / TCP / TLS</th>
                    <th className="py-3 pl-3 font-medium">Diagnostics</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {checks.map((check) => (
                    <tr key={check.id}>
                      <td className="py-3 pr-4 text-xs text-muted-foreground whitespace-nowrap">
                        {new Date(check.checkedAt).toLocaleString()}
                      </td>
                      <td className="py-3 px-3">
                        <CheckOutcomeBadge outcome={check.outcome} />
                      </td>
                      <td className="py-3 px-3 font-mono text-xs">
                        {check.statusCode ?? '—'}
                      </td>
                      <td className="py-3 px-3 font-mono text-xs tabular-nums">
                        {check.responseTimeMs} ms
                      </td>
                      <td className="py-3 px-3 font-mono text-xs text-muted-foreground">
                        {check.dnsLookupMs ?? '—'} / {check.tcpConnectMs ?? '—'} /{' '}
                        {check.tlsHandshakeMs ?? '—'} ms
                      </td>
                      <td className="py-3 pl-3 text-xs">
                        {check.errorMessage ? (
                          <span className="text-destructive">
                            {check.errorCode ? `[${check.errorCode}] ` : ''}
                            {check.errorMessage}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">OK</span>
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
                Page {meta.page} of {meta.totalPages} ({meta.total} checks)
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
