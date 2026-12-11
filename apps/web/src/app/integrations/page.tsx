'use client';

import * as React from 'react';
import Link from 'next/link';
import { ExternalLink, FlaskConical, Plug, Plus, RefreshCw, Trash2 } from 'lucide-react';
import {
  IntegrationCategory,
  IntegrationDto,
  IntegrationHealthStatus,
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

function healthBadge(status: IntegrationHealthStatus) {
  switch (status) {
    case IntegrationHealthStatus.HEALTHY:
      return <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30">HEALTHY</Badge>;
    case IntegrationHealthStatus.ERROR:
      return <Badge variant="destructive">ERROR</Badge>;
    case IntegrationHealthStatus.DEGRADED:
      return <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30">DEGRADED</Badge>;
    default:
      return <Badge variant="outline">{status}</Badge>;
  }
}

export default function IntegrationsPage() {
  const { activeOrganization, hasPermission } = useAuth();
  const canWrite = hasPermission(Permissions.MONITOR_WRITE);

  const [integrations, setIntegrations] = React.useState<IntegrationDto[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [showCreate, setShowCreate] = React.useState(false);

  const [name, setName] = React.useState('');
  const [vendor, setVendor] = React.useState('');
  const [category, setCategory] = React.useState<IntegrationCategory>(IntegrationCategory.CAMERA);
  const [healthUrl, setHealthUrl] = React.useState('');
  const [credentialSecret, setCredentialSecret] = React.useState('');
  const [isTestFixture, setIsTestFixture] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<IntegrationDto | null>(null);

  const loadIntegrations = React.useCallback(async () => {
    if (!activeOrganization) return;
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiRequestWithMeta<IntegrationDto[]>(
        `/organizations/${activeOrganization.id}/integrations?page=1&limit=25`,
        { organizationId: activeOrganization.id },
      );
      setIntegrations(res.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load integrations');
    } finally {
      setIsLoading(false);
    }
  }, [activeOrganization]);

  React.useEffect(() => {
    void loadIntegrations();
  }, [loadIntegrations]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrganization) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest(`/organizations/${activeOrganization.id}/integrations`, {
        method: 'POST',
        organizationId: activeOrganization.id,
        body: JSON.stringify({
          name: name.trim(),
          vendor: vendor.trim(),
          category,
          authMethod: credentialSecret ? 'BEARER_TOKEN' : 'NONE',
          enabled: true,
          isTestFixture,
          config: healthUrl.trim() ? { healthUrl: healthUrl.trim() } : {},
          credentialSecret: credentialSecret || null,
        }),
      });
      setName('');
      setVendor('');
      setHealthUrl('');
      setCredentialSecret('');
      setIsTestFixture(false);
      setShowCreate(false);
      await loadIntegrations();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to create integration');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTest = async (integrationId: string) => {
    if (!activeOrganization) return;
    setBusyId(integrationId);
    setError(null);
    try {
      await apiRequest(
        `/organizations/${activeOrganization.id}/integrations/${integrationId}/test`,
        { method: 'POST', organizationId: activeOrganization.id },
      );
      await loadIntegrations();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Integration connectivity test failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async () => {
    if (!activeOrganization || !deleteTarget) return;
    try {
      await apiRequest(
        `/organizations/${activeOrganization.id}/integrations/${deleteTarget.id}`,
        { method: 'DELETE', organizationId: activeOrganization.id },
      );
      setDeleteTarget(null);
      await loadIntegrations();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to revoke integration');
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Plug className="h-6 w-6 text-primary" />
            External Vendor Integrations
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Modular adapter platform with AES-256-GCM encrypted secrets, connection tests, and explicit test fixture labeling.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadIntegrations()}>
            <RefreshCw className="h-4 w-4 mr-1.5" /> Refresh
          </Button>
          {canWrite && (
            <Button size="sm" onClick={() => setShowCreate((v) => !v)}>
              <Plus className="h-4 w-4 mr-1.5" /> Add Integration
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
            <CardTitle className="text-base">Configure External Integration Adapter</CardTitle>
            <CardDescription>
              Any secret is encrypted at rest and never exposed in API responses or logs.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="int-name">Integration Name</Label>
                <Input id="int-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="lobby-camera-health-api" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="int-vendor">Vendor</Label>
                <Input id="int-vendor" required value={vendor} onChange={(e) => setVendor(e.target.value)} placeholder="Axis / APC / Cloudflare" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="int-category">Category</Label>
                <select id="int-category" value={category} onChange={(e) => setCategory(e.target.value as IntegrationCategory)} className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm">
                  {Object.values(IntegrationCategory).map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="int-url">Vendor Health Endpoint URL (optional for Test Fixtures)</Label>
                <Input id="int-url" value={healthUrl} onChange={(e) => setHealthUrl(e.target.value)} placeholder="https://vendor.example.com/health" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="int-secret">Encrypted Token / Secret (optional)</Label>
                <Input id="int-secret" type="password" value={credentialSecret} onChange={(e) => setCredentialSecret(e.target.value)} />
              </div>
              <div className="flex items-center gap-2 sm:col-span-2">
                <input
                  id="int-fixture"
                  type="checkbox"
                  checked={isTestFixture}
                  onChange={(e) => setIsTestFixture(e.target.checked)}
                />
                <Label htmlFor="int-fixture" className="text-xs font-normal">
                  Mark as controlled Test Fixture adapter (explicitly flagged, not a production vendor connection)
                </Label>
              </div>
              <div className="flex items-end gap-2">
                <Button type="submit" disabled={submitting}>{submitting ? 'Saving...' : 'Create Integration'}</Button>
                <Button type="button" variant="ghost" onClick={() => setShowCreate(false)}>Cancel</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {isLoading ? (
        <Skeleton className="h-32 w-full" />
      ) : integrations.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-2">
            <Plug className="h-8 w-8 text-muted-foreground mx-auto" />
            <p className="text-sm font-medium">No external integrations configured</p>
            <p className="text-xs text-muted-foreground">
              Connect vendor API health endpoints or controlled test fixtures to centralize infrastructure monitoring.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {integrations.map((intg) => (
            <Card key={intg.id}>
              <CardContent className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <Link href={`/integrations/${intg.id}`} className="font-semibold hover:text-primary">
                      {intg.name}
                    </Link>
                    {healthBadge(intg.healthStatus)}
                    <Badge variant="outline">{intg.category}</Badge>
                    {intg.isTestFixture && (
                      <Badge variant="secondary" className="gap-1">
                        <FlaskConical className="h-3 w-3" /> TEST FIXTURE
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Vendor: {intg.vendor} • Auth: {intg.authMethod} • Last sync:{' '}
                    {intg.lastSyncAt ? new Date(intg.lastSyncAt).toLocaleString() : 'Never'}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {canWrite && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busyId === intg.id}
                      onClick={() => void handleTest(intg.id)}
                    >
                      {busyId === intg.id ? 'Testing...' : 'Test Connection'}
                    </Button>
                  )}
                  <Link href={`/integrations/${intg.id}`}>
                    <Button variant="outline" size="sm">
                      <ExternalLink className="h-4 w-4 mr-1.5" /> Inspect
                    </Button>
                  </Link>
                  {canWrite && (
                    <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setDeleteTarget(intg)}>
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
        title="Revoke Integration"
        description={`Revoke credentials and disable "${deleteTarget?.name}"?`}
        confirmLabel="Revoke"
        variant="destructive"
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
