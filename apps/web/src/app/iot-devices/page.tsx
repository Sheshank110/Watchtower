'use client';

import * as React from 'react';
import Link from 'next/link';
import { Check, Copy, Cpu, ExternalLink, Plus, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import {
  CreatedIoTDeviceDto,
  EquipmentCategory,
  IoTDeviceDto,
  IoTProtocol,
  Permissions,
} from '@watchtower/shared';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest, apiRequestWithMeta } from '@/lib/api-client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';

export default function IoTDevicesPage() {
  const { activeOrganization, hasPermission } = useAuth();
  const canWrite = hasPermission(Permissions.MONITOR_WRITE);

  const [devices, setDevices] = React.useState<IoTDeviceDto[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [showCreate, setShowCreate] = React.useState(false);

  const [name, setName] = React.useState('');
  const [deviceType, setDeviceType] = React.useState('environmental-sensor');
  const [category, setCategory] = React.useState<EquipmentCategory>(EquipmentCategory.ENV_SENSOR);
  const [protocol, setProtocol] = React.useState<IoTProtocol>(IoTProtocol.HTTPS_PUSH);
  const [mqttTopic, setMqttTopic] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [createdDevice, setCreatedDevice] = React.useState<CreatedIoTDeviceDto | null>(null);
  const [copiedKey, setCopiedKey] = React.useState(false);
  const [deleteTarget, setDeleteTarget] = React.useState<IoTDeviceDto | null>(null);

  const loadDevices = React.useCallback(async () => {
    if (!activeOrganization) return;
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiRequestWithMeta<IoTDeviceDto[]>(
        `/organizations/${activeOrganization.id}/iot-devices?page=1&limit=25`,
        { organizationId: activeOrganization.id },
      );
      setDevices(res.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load IoT & physical equipment');
    } finally {
      setIsLoading(false);
    }
  }, [activeOrganization]);

  React.useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrganization) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiRequest<CreatedIoTDeviceDto>(
        `/organizations/${activeOrganization.id}/iot-devices`,
        {
          method: 'POST',
          organizationId: activeOrganization.id,
          body: JSON.stringify({
            name: name.trim(),
            deviceType: deviceType.trim(),
            category,
            protocol,
            mqttTopic: mqttTopic.trim() || null,
          }),
        },
      );
      setCreatedDevice(res);
      setName('');
      setMqttTopic('');
      setShowCreate(false);
      await loadDevices();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to register device');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!activeOrganization || !deleteTarget) return;
    try {
      await apiRequest(
        `/organizations/${activeOrganization.id}/iot-devices/${deleteTarget.id}`,
        { method: 'DELETE', organizationId: activeOrganization.id },
      );
      setDeleteTarget(null);
      await loadDevices();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to delete device');
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Cpu className="h-6 w-6 text-primary" />
            IoT &amp; Physical Equipment
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Read-only health, environmental sensors, UPS status, and IP camera availability (no video streams or actuator commands).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadDevices()}>
            <RefreshCw className="h-4 w-4 mr-1.5" /> Refresh
          </Button>
          {canWrite && (
            <Button size="sm" onClick={() => setShowCreate((v) => !v)}>
              <Plus className="h-4 w-4 mr-1.5" /> Register Equipment
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {createdDevice && (
        <Card className="border-emerald-500/40 bg-emerald-500/5">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">
              Device Enrolled: {createdDevice.device.name}
            </CardTitle>
            <CardDescription>
              Copy the device credential header (<code className="font-mono">X-Device-Key</code>) now; it is hashed server-side and never shown again.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <div className="flex items-center gap-2">
              <code className="flex-1 rounded border bg-background px-3 py-2 text-xs font-mono break-all">
                {createdDevice.rawDeviceKey}
              </code>
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  await navigator.clipboard.writeText(createdDevice.rawDeviceKey);
                  setCopiedKey(true);
                  setTimeout(() => setCopiedKey(false), 2000);
                }}
              >
                {copiedKey ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {showCreate && canWrite && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary" /> Register IoT / Physical Equipment (Read-Only)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="iot-name">Device Name</Label>
                <Input id="iot-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="rack-b-temp-sensor" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="iot-category">Category</Label>
                <select id="iot-category" value={category} onChange={(e) => setCategory(e.target.value as EquipmentCategory)} className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm">
                  {Object.values(EquipmentCategory).map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="iot-proto">Protocol</Label>
                <select id="iot-proto" value={protocol} onChange={(e) => setProtocol(e.target.value as IoTProtocol)} className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm">
                  {Object.values(IoTProtocol).map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="iot-type">Hardware / Sensor Model</Label>
                <Input id="iot-type" required value={deviceType} onChange={(e) => setDeviceType(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="iot-topic">Authorized MQTT Topic (optional)</Label>
                <Input id="iot-topic" value={mqttTopic} onChange={(e) => setMqttTopic(e.target.value)} placeholder="tenants/acme/rack-b/health" />
              </div>
              <div className="flex items-end gap-2">
                <Button type="submit" disabled={submitting}>{submitting ? 'Registering...' : 'Register Device'}</Button>
                <Button type="button" variant="ghost" onClick={() => setShowCreate(false)}>Cancel</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {isLoading ? (
        <Skeleton className="h-32 w-full" />
      ) : devices.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-2">
            <Cpu className="h-8 w-8 text-muted-foreground mx-auto" />
            <p className="text-sm font-medium">No IoT or physical equipment registered</p>
            <p className="text-xs text-muted-foreground">
              Onboard temperature sensors, UPS power supplies, or IP camera health probes cleanly with topic authorization.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {devices.map((device) => (
            <Card key={device.id}>
              <CardContent className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <Link href={`/iot-devices/${device.id}`} className="font-semibold hover:text-primary">
                      {device.name}
                    </Link>
                    <Badge variant={device.isOnline ? 'default' : 'secondary'}>
                      {device.isOnline ? 'ONLINE' : 'PENDING / OFFLINE'}
                    </Badge>
                    <Badge variant="outline">{device.category}</Badge>
                    <Badge variant="outline">READ-ONLY</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground font-mono">
                    Protocol: {device.protocol} • Key prefix: {device.deviceKeyPrefix}...
                    {device.mqttTopic ? ` • Topic: ${device.mqttTopic}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Link href={`/iot-devices/${device.id}`}>
                    <Button variant="outline" size="sm">
                      <ExternalLink className="h-4 w-4 mr-1.5" /> Inspect
                    </Button>
                  </Link>
                  {canWrite && (
                    <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setDeleteTarget(device)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Decommission Device"
        description={`Decommission "${deleteTarget?.name}"? Telemetry ingestion with its device key will stop immediately.`}
        confirmLabel="Decommission"
        variant="destructive"
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
