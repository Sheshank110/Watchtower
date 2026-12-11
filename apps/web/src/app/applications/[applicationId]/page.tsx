'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Clock, RefreshCw } from 'lucide-react';
import {
  ApplicationDto,
  ApplicationJobDto,
  IncidentDto,
} from '@watchtower/shared';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

interface ApplicationHeartbeatItem {
  id: string;
  status: string;
  version: string | null;
  reportedAt: string;
}

interface ApplicationDetailResponse {
  application: ApplicationDto;
  heartbeats: ApplicationHeartbeatItem[];
  jobs: ApplicationJobDto[];
  incidents: IncidentDto[];
}

export default function ApplicationDetailPage() {
  const params = useParams<{ applicationId: string }>();
  const { activeOrganization } = useAuth();
  const [detail, setDetail] = React.useState<ApplicationDetailResponse | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const fetchDetail = React.useCallback(async () => {
    if (!activeOrganization || !params.applicationId) return;
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiRequest<ApplicationDetailResponse>(
        `/organizations/${activeOrganization.id}/applications/${params.applicationId}`,
        { organizationId: activeOrganization.id },
      );
      setDetail(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load application details');
    } finally {
      setIsLoading(false);
    }
  }, [activeOrganization, params.applicationId]);

  React.useEffect(() => {
    void fetchDetail();
  }, [fetchDetail]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="space-y-4">
        <Link href="/applications">
          <Button variant="ghost" size="sm">
            <ArrowLeft className="h-4 w-4 mr-1.5" />
            Back to Applications
          </Button>
        </Link>
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          {error || 'Application not found.'}
        </div>
      </div>
    );
  }

  const { application, heartbeats, jobs, incidents } = detail;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <Link href="/applications" className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Applications
          </Link>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight">{application.name}</h1>
            <Badge>{application.healthStatus}</Badge>
            <Badge variant="outline">{application.environment}</Badge>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={() => void fetchDetail()}>
          <RefreshCw className="h-4 w-4 mr-1.5" /> Refresh
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Heartbeat Cadence</CardDescription>
            <CardTitle className="text-xl">{application.heartbeatIntervalSeconds}s</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Missed Count / Threshold</CardDescription>
            <CardTitle className="text-xl">
              {application.missedHeartbeatCount} / {application.failureThreshold}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Tracked Jobs</CardDescription>
            <CardTitle className="text-xl">{jobs.length}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">REST &amp; TypeScript Integration</CardTitle>
          <CardDescription>
            Report heartbeats and background job execution events using header{' '}
            <code className="font-mono">X-Application-Key</code>.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <pre className="rounded-md bg-muted p-3 text-xs font-mono overflow-x-auto">{`POST /api/v1/applications/${application.id}/heartbeat
POST /api/v1/applications/${application.id}/jobs/events
Header: X-Application-Key: ${application.apiKeyPrefix}***`}</pre>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Clock className="h-4 w-4 text-primary" /> Background Jobs
          </CardTitle>
        </CardHeader>
        <CardContent>
          {jobs.length === 0 ? (
            <p className="text-sm text-muted-foreground">No background jobs reported yet.</p>
          ) : (
            <div className="space-y-3">
              {jobs.map((job) => (
                <div key={job.id} className="flex flex-col sm:flex-row sm:items-center justify-between border rounded-md p-3 gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-sm">{job.name}</span>
                      <code className="text-xs text-muted-foreground">{job.jobKey}</code>
                      <Badge variant={job.status === 'FAILED' || job.status === 'MISSED' ? 'destructive' : 'outline'}>
                        {job.status}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      Category: {job.category} • Consecutive failures: {job.consecutiveFailures} • Last duration:{' '}
                      {job.lastDurationMs !== null ? `${job.lastDurationMs}ms` : 'N/A'}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent Heartbeats</CardTitle>
          </CardHeader>
          <CardContent>
            {heartbeats.length === 0 ? (
              <p className="text-sm text-muted-foreground">No heartbeats received yet.</p>
            ) : (
              <div className="space-y-2 text-xs">
                {heartbeats.slice(0, 10).map((hb) => (
                  <div key={hb.id} className="flex items-center justify-between border-b pb-1.5">
                    <span className="font-mono">{new Date(hb.reportedAt).toLocaleString()}</span>
                    <div className="flex items-center gap-2">
                      {hb.version && <span className="text-muted-foreground">v{hb.version}</span>}
                      <Badge variant="outline">{hb.status}</Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Incident History</CardTitle>
          </CardHeader>
          <CardContent>
            {incidents.length === 0 ? (
              <p className="text-sm text-muted-foreground">No incidents recorded for this application.</p>
            ) : (
              <div className="space-y-2 text-xs">
                {incidents.map((inc) => (
                  <div key={inc.id} className="border rounded p-2.5 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">{inc.title}</span>
                      <Badge variant={inc.status === 'RESOLVED' ? 'outline' : 'destructive'}>
                        {inc.status}
                      </Badge>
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
