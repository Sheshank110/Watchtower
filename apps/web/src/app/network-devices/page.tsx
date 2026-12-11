'use client';

import * as React from 'react';
import Link from 'next/link';
import { ExternalLink, Network, Plus, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import {
  NetworkDeviceDto,
  NetworkDeviceType,
  Permissions,
  SnmpAuthProtocol,
  SnmpPrivProtocol,
  SnmpSecurityLevel,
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

export default function NetworkDevicesPage() {
  const { activeOrganization, hasPermission } = useAuth();
  const canWrite = hasPermission(Permissions.MONITOR_WRITE);

  const [devices, setDevices] = React.useState<NetworkDeviceDto[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [showCreate, setShowCreate] = React.useState(false);

  const [name, setName] = React.useState('');
  const [deviceType, setDeviceType] = React.useState<NetworkDeviceType>(NetworkDeviceType.SWITCH);
  const [ipAddress, setIpAddress] = React.useState('');
  const [vendor, setVendor] = React.useState('');
  const [snmpUsername, setSnmpUsername] = React.useState('watchtower_ro');
  const [snmpAuthPassphrase, setSnmpAuthPassphrase] = React.useState('');
  const [snmpPrivPassphrase, setSnmpPrivPassphrase] = React.useState('');
  const [pollIntervalSeconds, setPollIntervalSeconds] = React.useState('60');
  const [authorizedConfirmed, setAuthorizedConfirmed] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [deleteTarget, setDeleteTarget] = React.useState<NetworkDeviceDto | null>(null);

  const loadDevices = React.useCallback(async () => {
    if (!activeOrganization) return;
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiRequestWithMeta<NetworkDeviceDto[]>(
        `/organizations/${activeOrganization.id}/network-devices?page=1&limit=25`,
        { organizationId: activeOrganization.id },
      );
      setDevices(res.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load network devices');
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
      await apiRequest(`/organizations/${activeOrganization.id}/network-devices`, {
        method: 'POST',
        organizationId: activeOrganization.id,
        body: JSON.stringify({
          name: name.trim(),
          deviceType,
          ipAddress: ipAddress.trim(),
          vendor: vendor.trim() || null,
          snmpVersion: 'v3',
          snmpPort: 161,
          snmpSecurityLevel: SnmpSecurityLevel.AUTH_PRIV,
          snmpUsername: snmpUsername.trim(),
          snmpAuthProtocol: SnmpAuthProtocol.SHA256,
          snmpAuthPassphrase,
          snmpPrivProtocol: SnmpPrivProtocol.AES,
          snmpPrivPassphrase,
          pollIntervalSeconds: Number(pollIntervalSeconds) || 60,
          authorizedDeviceConfirmed: authorizedConfirmed,
        }),
      });
      setName('');
      setIpAddress('');
      setSnmpAuthPassphrase('');
      setSnmpPrivPassphrase('');
      setAuthorizedConfirmed(false);
      setShowCreate(false);
      await loadDevices();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to register network device');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!activeOrganization || !deleteTarget) return;
    try {
      await apiRequest(
        `/organizations/${activeOrganization.id}/network-devices/${deleteTarget.id}`,
        { method: 'DELETE', organizationId: activeOrganization.id },
      );
      setDeleteTarget(null);
      await loadDevices();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to remove network device');
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Network className="h-6 w-6 text-primary" />
            Network &amp; SNMPv3 Devices
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Monitor authorized routers, switches, firewalls, and SNMPv3 interface metrics without broad network scanning.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadDevices()}>
            <RefreshCw className="h-4 w-4 mr-1.5" /> Refresh
          </Button>
          {canWrite && (
            <Button size="sm" onClick={() => setShowCreate((v) => !v)}>
              <Plus className="h-4 w-4 mr-1.5" /> Add Network Device
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {showCreate && canWrite && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary" /> Register SNMPv3 Network Device
            </CardTitle>
            <CardDescription>
              SNMPv3 authPriv (SHA-256 + AES) is enforced by default. Credentials are encrypted with AES-256-GCM at rest.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="nd-name">Device Name</Label>
                <Input id="nd-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="core-sw-01" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="nd-type">Type</Label>
                <select
                  id="nd-type"
                  value={deviceType}
                  onChange={(e) => setDeviceType(e.target.value as NetworkDeviceType)}
                  className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                >
                  {Object.values(NetworkDeviceType).map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="nd-ip">Target IP Address</Label>
                <Input id="nd-ip" required value={ipAddress} onChange={(e) => setIpAddress(e.target.value)} placeholder="203.0.113.10" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="nd-vendor">Vendor (optional)</Label>
                <Input id="nd-vendor" value={vendor} onChange={(e) => setVendor(e.target.value)} placeholder="Cisco / Juniper" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="nd-user">SNMPv3 Username</Label>
                <Input id="nd-user" required value={snmpUsername} onChange={(e) => setSnmpUsername(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="nd-interval">Poll Interval (sec)</Label>
                <Input id="nd-interval" type="number" min={30} max={86400} value={pollIntervalSeconds} onChange={(e) => setPollIntervalSeconds(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="nd-auth">Auth Passphrase (min 8 chars)</Label>
                <Input id="nd-auth" type="password" required minLength={8} value={snmpAuthPassphrase} onChange={(e) => setSnmpAuthPassphrase(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="nd-priv">Privacy Passphrase (AES, min 8 chars)</Label>
                <Input id="nd-priv" type="password" required minLength={8} value={snmpPrivPassphrase} onChange={(e) => setSnmpPrivPassphrase(e.target.value)} />
              </div>
              <div className="sm:col-span-2 flex items-center gap-2">
                <input
                  id="nd-auth-confirm"
                  type="checkbox"
                  required
                  checked={authorizedConfirmed}
                  onChange={(e) => setAuthorizedConfirmed(e.target.checked)}
                />
                <Label htmlFor="nd-auth-confirm" className="text-xs font-normal">
                  I confirm this device is explicitly authorized by this organization for SNMP monitoring (no network scanning).
                </Label>
              </div>
              <div className="flex items-end gap-2">
                <Button type="submit" disabled={submitting || !authorizedConfirmed}>
                  {submitting ? 'Saving...' : 'Save Device'}
                </Button>
                <Button type="button" variant="ghost" onClick={() => setShowCreate(false)}>
                  Cancel
                </Button>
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
            <Network className="h-8 w-8 text-muted-foreground mx-auto" />
            <p className="text-sm font-medium">No authorized network devices configured</p>
            <p className="text-xs text-muted-foreground">
              Add a switch, router, or firewall with encrypted SNMPv3 credentials to monitor uptime and interfaces.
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
                    <Link href={`/network-devices/${device.id}`} className="font-semibold hover:text-primary">
                      {device.name}
                    </Link>
                    <Badge variant={device.isOnline ? 'default' : 'secondary'}>
                      {device.isOnline ? 'ONLINE' : 'UNVERIFIED / OFFLINE'}
                    </Badge>
                    <Badge variant="outline">{device.deviceType}</Badge>
                    <Badge variant="outline">SNMP {device.snmpVersion}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground font-mono">
                    {device.ipAddress}:{device.snmpPort} • Poll {device.pollIntervalSeconds}s
                    {device.vendor ? ` • ${device.vendor}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Link href={`/network-devices/${device.id}`}>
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
        title="Remove Network Device"
        description={`Remove "${deleteTarget?.name}" (${deleteTarget?.ipAddress}) and halt SNMP polling?`}
        confirmLabel="Remove"
        variant="destructive"
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
