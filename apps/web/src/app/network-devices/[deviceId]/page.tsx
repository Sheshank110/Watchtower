'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Play, RefreshCw } from 'lucide-react';
import {
  NetworkDeviceDto,
  NetworkMetricSampleDto,
  Permissions,
} from '@watchtower/shared';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

interface NetworkDeviceDetailResponse {
  device: NetworkDeviceDto;
  metrics: NetworkMetricSampleDto[];
}

export default function NetworkDeviceDetailPage() {
  const params = useParams<{ deviceId: string }>();
  const { activeOrganization, hasPermission } = useAuth();
  const canWrite = hasPermission(Permissions.MONITOR_WRITE);

  const [detail, setDetail] = React.useState<NetworkDeviceDetailResponse | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [polling, setPolling] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const loadDetail = React.useCallback(async () => {
    if (!activeOrganization || !params.deviceId) return;
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiRequest<NetworkDeviceDetailResponse>(
        `/organizations/${activeOrganization.id}/network-devices/${params.deviceId}`,
        { organizationId: activeOrganization.id },
      );
      setDetail(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load device');
    } finally {
      setIsLoading(false);
    }
  }, [activeOrganization, params.deviceId]);

  React.useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handlePollNow = async () => {
    if (!activeOrganization || !params.deviceId) return;
    setPolling(true);
    setError(null);
    try {
      await apiRequest(
        `/organizations/${activeOrganization.id}/network-devices/${params.deviceId}/poll`,
        { method: 'POST', organizationId: activeOrganization.id },
      );
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'On-demand SNMP poll failed');
    } finally {
      setPolling(false);
    }
  };

  if (isLoading) {
    return <Skeleton className="h-48 w-full" />;
  }

  if (error || !detail) {
    return (
      <div className="space-y-4">
        <Link href="/network-devices">
          <Button variant="ghost" size="sm">
            <ArrowLeft className="h-4 w-4 mr-1.5" /> Back to Network Devices
          </Button>
        </Link>
        <div className="rounded border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          {error || 'Device not found.'}
        </div>
      </div>
    );
  }

  const { device, metrics } = detail;
  const interfaces = device.interfaces ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <Link href="/network-devices" className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Network Devices
          </Link>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-bold tracking-tight">{device.name}</h1>
            <Badge variant={device.isOnline ? 'default' : 'destructive'}>
              {device.isOnline ? 'ONLINE' : 'OFFLINE'}
            </Badge>
            <Badge variant="outline">SNMP {device.snmpVersion}</Badge>
          </div>
          <p className="text-xs font-mono text-muted-foreground">
            {device.ipAddress}:{device.snmpPort} • sysObjectID: {device.sysObjectId || 'Pending'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadDetail()}>
            <RefreshCw className="h-4 w-4 mr-1.5" /> Refresh
          </Button>
          {canWrite && (
            <Button size="sm" disabled={polling} onClick={() => void handlePollNow()}>
              <Play className="h-4 w-4 mr-1.5" /> {polling ? 'Polling...' : 'Poll SNMP Now'}
            </Button>
          )}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Discovered Interfaces (IF-MIB)</CardTitle>
          <CardDescription>
            Operational status and octave/error counters observed via SNMP.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {interfaces.length === 0 ? (
            <p className="text-sm text-muted-foreground">No interfaces sampled yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-3">Index</th>
                    <th className="py-2 pr-3">Interface</th>
                    <th className="py-2 pr-3">Admin / Oper</th>
                    <th className="py-2 pr-3">In / Out Octets</th>
                    <th className="py-2">Errors / Discards</th>
                  </tr>
                </thead>
                <tbody>
                  {interfaces.map((iface) => (
                    <tr key={iface.id} className="border-b">
                      <td className="py-2 pr-3 font-mono">{iface.ifIndex}</td>
                      <td className="py-2 pr-3 font-medium">{iface.name}</td>
                      <td className="py-2 pr-3">
                        <Badge variant={iface.operStatus === 'up' ? 'default' : 'secondary'}>
                          {iface.adminStatus} / {iface.operStatus}
                        </Badge>
                      </td>
                      <td className="py-2 pr-3 font-mono">{iface.inOctets} / {iface.outOctets}</td>
                      <td className="py-2 font-mono">{iface.inErrors + iface.outErrors} err / {iface.inDiscards + iface.outDiscards} drop</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent SNMP Poll History</CardTitle>
        </CardHeader>
        <CardContent>
          {metrics.length === 0 ? (
            <p className="text-sm text-muted-foreground">No polling samples recorded yet.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {metrics.slice(0, 15).map((sample) => (
                <div key={sample.id} className="flex items-center justify-between border-b pb-1.5">
                  <span className="font-mono">{new Date(sample.collectedAt).toLocaleString()}</span>
                  <div className="flex items-center gap-3">
                    <span>{sample.responseTimeMs}ms</span>
                    {sample.cpuPercent !== null && <span>CPU: {sample.cpuPercent.toFixed(1)}%</span>}
                    <Badge variant={sample.isAvailable ? 'outline' : 'destructive'}>
                      {sample.isAvailable ? 'REACHABLE' : sample.errorMessage || 'FAILED'}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
