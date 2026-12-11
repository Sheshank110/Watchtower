'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ExternalLink,
  RefreshCw,
  Search,
} from 'lucide-react';
import {
  IncidentDto,
  IncidentSeverity,
  IncidentSource,
  IncidentStatus,
  PaginationMeta,
  Permissions,
} from '@watchtower/shared';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest, apiRequestWithMeta } from '@/lib/api-client';
import { IncidentStatusBadge } from '@/components/monitors/monitor-status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';

export default function IncidentsPage() {
  const { activeOrganization, hasPermission } = useAuth();
  const canManage = hasPermission(Permissions.INCIDENT_MANAGE);

  const [incidents, setIncidents] = React.useState<IncidentDto[]>([]);
  const [meta, setMeta] = React.useState<PaginationMeta | null>(null);
  const [statusFilter, setStatusFilter] = React.useState('');
  const [severityFilter, setSeverityFilter] = React.useState('');
  const [sourceFilter, setSourceFilter] = React.useState('');
  const [search, setSearch] = React.useState('');
  const [sortBy, setSortBy] = React.useState('createdAt');
  const [page, setPage] = React.useState(1);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const loadIncidents = React.useCallback(async () => {
    if (!activeOrganization) return;
    setIsLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '25',
        sortBy,
        sortDir: 'desc',
      });
      if (statusFilter) params.set('status', statusFilter);
      if (severityFilter) params.set('severity', severityFilter);
      if (sourceFilter) params.set('source', sourceFilter);
      if (search.trim()) params.set('search', search.trim());

      const res = await apiRequestWithMeta<IncidentDto[]>(
        `/organizations/${activeOrganization.id}/incidents?${params.toString()}`,
        { organizationId: activeOrganization.id },
      );
      setIncidents(res.data);
      setMeta(res.meta ?? null);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to fetch incidents.');
    } finally {
      setIsLoading(false);
    }
  }, [activeOrganization, page, statusFilter, severityFilter, sourceFilter, search, sortBy]);

  React.useEffect(() => {
    void loadIncidents();
  }, [loadIncidents]);

  const handleAcknowledge = async (incidentId: string) => {
    if (!activeOrganization) return;
    setBusyId(incidentId);
    setError(null);
    try {
      await apiRequest(
        `/organizations/${activeOrganization.id}/incidents/${incidentId}/acknowledge`,
        { method: 'POST', organizationId: activeOrganization.id },
      );
      await loadIncidents();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to acknowledge incident');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <AlertTriangle className="h-6 w-6 text-destructive" /> Central Incident Center
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Triage, assign, acknowledge, investigate, and resolve incidents across all telemetry sources.
          </p>
        </div>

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

      <Card>
        <CardContent className="pt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-2">
            <Search className="h-4 w-4 absolute left-3 top-2.5 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder="Search title or root cause..."
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value);
            }}
            aria-label="Filter status"
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">All Statuses</option>
            {Object.values(IncidentStatus).map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <select
            value={severityFilter}
            onChange={(e) => {
              setPage(1);
              setSeverityFilter(e.target.value);
            }}
            aria-label="Filter severity"
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">All Severities</option>
            {Object.values(IncidentSeverity).map((sev) => (
              <option key={sev} value={sev}>{sev}</option>
            ))}
          </select>
          <div className="flex gap-2">
            <select
              value={sourceFilter}
              onChange={(e) => {
                setPage(1);
                setSourceFilter(e.target.value);
              }}
              aria-label="Filter source"
              className="flex-1 h-9 rounded-md border border-input bg-background px-2 text-sm"
            >
              <option value="">All Sources</option>
              {Object.values(IncidentSource).map((src) => (
                <option key={src} value={src}>{src}</option>
              ))}
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              aria-label="Sort field"
              className="h-9 rounded-md border border-input bg-background px-2 text-sm"
            >
              <option value="createdAt">Newest</option>
              <option value="lastObservedAt">Observed</option>
              <option value="severity">Severity</option>
            </select>
          </div>
        </CardContent>
      </Card>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : incidents.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-2">
            <CheckCircle2 className="h-8 w-8 text-emerald-500 mx-auto" />
            <p className="text-sm font-medium">No matching incidents found</p>
            <p className="text-xs text-muted-foreground">
              Adjust your filters or check back as monitors, agents, and rules evaluate live data.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3">
          {incidents.map((inc) => (
            <Card key={inc.id}>
              <CardHeader className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Link
                      href={`/incidents/${inc.id}`}
                      className="font-semibold text-base hover:text-primary transition-colors"
                    >
                      {inc.title}
                    </Link>
                    <IncidentStatusBadge status={inc.status} />
                    <Badge variant="outline">{inc.severity}</Badge>
                    {inc.source && <Badge variant="secondary">{inc.source}</Badge>}
                    {inc.assignedToName && (
                      <Badge variant="outline">Assigned: {inc.assignedToName}</Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {inc.reason || 'Incident opened'} • Started:{' '}
                    {new Date(inc.startedAt).toLocaleString()}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {canManage &&
                    inc.status !== IncidentStatus.ACKNOWLEDGED &&
                    inc.status !== IncidentStatus.RESOLVED && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busyId === inc.id}
                        onClick={() => void handleAcknowledge(inc.id)}
                      >
                        <Check className="h-4 w-4 mr-1" /> Acknowledge
                      </Button>
                    )}
                  <Link href={`/incidents/${inc.id}`}>
                    <Button variant="outline" size="sm">
                      <ExternalLink className="h-4 w-4 mr-1.5" /> Details
                    </Button>
                  </Link>
                </div>
              </CardHeader>
            </Card>
          ))}
          {meta && (
            <div className="flex items-center justify-between text-xs text-muted-foreground pt-2">
              <span>
                Page {meta.page} of {meta.totalPages} ({meta.total} total)
              </span>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={meta.page <= 1}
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
        </div>
      )}
    </div>
  );
}
