'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, FlaskConical, Play, RefreshCw } from 'lucide-react';
import {
  IncidentDto,
  IntegrationDto,
  IntegrationExecutionDto,
  Permissions,
} from '@watchtower/shared';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

interface IntegrationDetailResponse {
  integration: IntegrationDto;
  hasCredential: boolean;
  executions: IntegrationExecutionDto[];
  incidents: IncidentDto[];
}

export default function IntegrationDetailPage() {
  const params = useParams<{ integrationId: string }>();
  const { activeOrganization, hasPermission } = useAuth();
  const canWrite = hasPermission(Permissions.MONITOR_WRITE);

  const [detail, setDetail] = React.useState<IntegrationDetailResponse | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [busyAction, setBusyAction] = React.useState<'test' | 'sync' | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const loadDetail = React.useCallback(async () => {
    if (!activeOrganization || !params.integrationId) return;
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiRequest<IntegrationDetailResponse>(
        `/organizations/${activeOrganization.id}/integrations/${params.integrationId}`,
        { organizationId: activeOrganization.id },
      );
      setDetail(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load integration');
    } finally {
      setIsLoading(false);
    }
  }, [activeOrganization, params.integrationId]);

  React.useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleAction = async (action: 'test' | 'sync') => {
    if (!activeOrganization || !params.integrationId) return;
    setBusyAction(action);
    setError(null);
    try {
      await apiRequest(
        `/organizations/${activeOrganization.id}/integrations/${params.integrationId}/${action}`,
        { method: 'POST', organizationId: activeOrganization.id },
      );
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : `Integration ${action} failed`);
    } finally {
      setBusyAction(null);
    }
  };

  if (isLoading) return <Skeleton className="h-48 w-full" />;

  if (error || !detail) {
    return (
      <div className="space-y-4">
        <Link href="/integrations">
          <Button variant="ghost" size="sm">
            <ArrowLeft className="h-4 w-4 mr-1.5" /> Back to Integrations
          </Button>
        </Link>
        <div className="rounded border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          {error || 'Integration not found.'}
        </div>
      </div>
    );
  }

  const { integration, hasCredential, executions, incidents } = detail;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <Link href="/integrations" className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Integrations
          </Link>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-bold tracking-tight">{integration.name}</h1>
            <Badge>{integration.healthStatus}</Badge>
            <Badge variant="outline">{integration.category}</Badge>
            {integration.isTestFixture && (
              <Badge variant="secondary" className="gap-1">
                <FlaskConical className="h-3 w-3" /> TEST FIXTURE
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Vendor: {integration.vendor} • Credential stored:{' '}
            {hasCredential ? 'Yes (AES-256-GCM encrypted)' : 'None'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadDetail()}>
            <RefreshCw className="h-4 w-4 mr-1.5" /> Refresh
          </Button>
          {canWrite && (
            <>
              <Button variant="outline" size="sm" disabled={busyAction !== null} onClick={() => void handleAction('test')}>
                <Play className="h-4 w-4 mr-1.5" /> {busyAction === 'test' ? 'Testing...' : 'Test'}
              </Button>
              <Button size="sm" disabled={busyAction !== null} onClick={() => void handleAction('sync')}>
                {busyAction === 'sync' ? 'Syncing...' : 'Run Sync'}
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Synchronization &amp; Test History</CardTitle>
            <CardDescription>Audited execution outcomes for this integration adapter.</CardDescription>
          </CardHeader>
          <CardContent>
            {executions.length === 0 ? (
              <p className="text-sm text-muted-foreground">No test or sync runs executed yet.</p>
            ) : (
              <div className="space-y-2 text-xs">
                {executions.map((ex) => (
                  <div key={ex.id} className="border rounded p-2.5 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-mono uppercase">{ex.action} • {ex.durationMs}ms</span>
                      <Badge variant={ex.status === 'SUCCESS' ? 'outline' : 'destructive'}>{ex.status}</Badge>
                    </div>
                    {ex.summary && <p>{ex.summary}</p>}
                    {ex.errorMessage && <p className="text-destructive">{ex.errorMessage}</p>}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Integration Incidents</CardTitle>
          </CardHeader>
          <CardContent>
            {incidents.length === 0 ? (
              <p className="text-sm text-muted-foreground">No integration failures recorded.</p>
            ) : (
              <div className="space-y-2 text-xs">
                {incidents.map((inc) => (
                  <div key={inc.id} className="border rounded p-2.5 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">{inc.title}</span>
                      <Badge variant={inc.status === 'RESOLVED' ? 'outline' : 'destructive'}>{inc.status}</Badge>
                    </div>
                    {inc.reason && <p className="text-muted-foreground">{inc.reason}</p>}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
