'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { IncidentDto, IoTDeviceDto } from '@watchtower/shared';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

interface IoTDetailResponse {
  device: IoTDeviceDto;
  telemetry: Array<{
    id: string;
    collectedAt: string;
    metrics: Record<string, unknown>;
  }>;
  incidents: IncidentDto[];
}

export default function IoTDeviceDetailPage() {
  const params = useParams<{ deviceId: string }>();
  const { activeOrganization } = useAuth();
  const [detail, setDetail] = React.useState<IoTDetailResponse | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const loadDetail = React.useCallback(async () => {
    if (!activeOrganization || !params.deviceId) return;
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiRequest<IoTDetailResponse>(
        `/organizations/${activeOrganization.id}/iot-devices/${params.deviceId}`,
        { organizationId: activeOrganization.id },
      );
      setDetail(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load device details');
    } finally {
      setIsLoading(false);
    }
  }, [activeOrganization, params.deviceId]);

  React.useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  if (isLoading) return <Skeleton className="h-48 w-full" />;

  if (error || !detail) {
    return (
      <div className="space-y-4">
        <Link href="/iot-devices">
          <Button variant="ghost" size="sm">
            <ArrowLeft className="h-4 w-4 mr-1.5" /> Back to IoT Devices
          </Button>
        </Link>
        <div className="rounded border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          {error || 'Device not found.'}
        </div>
      </div>
    );
  }

  const { device, telemetry, incidents } = detail;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <Link href="/iot-devices" className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to IoT &amp; Equipment
          </Link>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-bold tracking-tight">{device.name}</h1>
            <Badge variant={device.isOnline ? 'default' : 'secondary'}>
              {device.isOnline ? 'ONLINE' : 'OFFLINE / PENDING'}
            </Badge>
            <Badge variant="outline">{device.category}</Badge>
            <Badge variant="outline">READ-ONLY</Badge>
          </div>
          <p className="text-xs text-muted-foreground font-mono">
            POST /api/v1/iot-devices/{device.id}/telemetry (Header: X-Device-Key)
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void loadDetail()}>
          <RefreshCw className="h-4 w-4 mr-1.5" /> Refresh
        </Button>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent Sensor &amp; Health Readings</CardTitle>
            <CardDescription>Read-only telemetry metrics reported by the device or bridge.</CardDescription>
          </CardHeader>
          <CardContent>
            {telemetry.length === 0 ? (
              <p className="text-sm text-muted-foreground">No telemetry ingested yet.</p>
            ) : (
              <div className="space-y-3 text-xs">
                {telemetry.slice(0, 12).map((sample) => (
                  <div key={sample.id} className="border rounded p-2.5 space-y-1">
                    <div className="flex justify-between">
                      <span className="font-mono text-muted-foreground">
                        {new Date(sample.collectedAt).toLocaleString()}
                      </span>
                      <Badge variant="outline">{String(sample.metrics['status'] ?? 'OK')}</Badge>
                    </div>
                    <pre className="font-mono overflow-x-auto text-[11px] bg-muted/50 p-2 rounded">
                      {JSON.stringify(sample.metrics['readings'] ?? sample.metrics, null, 2)}
                    </pre>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Equipment Incident History</CardTitle>
          </CardHeader>
          <CardContent>
            {incidents.length === 0 ? (
              <p className="text-sm text-muted-foreground">No incidents recorded for this device.</p>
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
