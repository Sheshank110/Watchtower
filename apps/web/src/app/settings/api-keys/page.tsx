'use client';

import * as React from 'react';
import {
  ASSIGNABLE_API_KEY_SCOPES,
  ApiKeyDto,
  CreatedApiKeyDto,
  Permissions,
} from '@watchtower/shared';
import { createApiKeySchema } from '@watchtower/validators';
import { Check, Copy, KeyRound, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest } from '@/lib/api-client';

export default function ApiKeysSettingsPage() {
  const { activeOrganization, hasPermission } = useAuth();

  const [keys, setKeys] = React.useState<ApiKeyDto[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [name, setName] = React.useState('');
  const [selectedScopes, setSelectedScopes] = React.useState<string[]>([
    Permissions.ORG_READ,
  ]);
  const [isCreating, setIsCreating] = React.useState(false);

  const [revealedKey, setRevealedKey] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);

  const [revokeTarget, setRevokeTarget] = React.useState<ApiKeyDto | null>(null);
  const [rotateTarget, setRotateTarget] = React.useState<ApiKeyDto | null>(null);
  const [isMutating, setIsMutating] = React.useState(false);

  const canCreate = hasPermission(Permissions.API_KEY_CREATE);
  const canRotate = hasPermission(Permissions.API_KEY_ROTATE);
  const canRevoke = hasPermission(Permissions.API_KEY_REVOKE);

  const loadKeys = React.useCallback(async () => {
    if (!activeOrganization) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<ApiKeyDto[]>(
        `/organizations/${activeOrganization.id}/api-keys`,
      );
      setKeys(data);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to load API keys.',
      );
    } finally {
      setLoading(false);
    }
  }, [activeOrganization]);

  React.useEffect(() => {
    void loadKeys();
  }, [loadKeys]);

  const toggleScope = (scope: string) => {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope],
    );
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrganization) return;
    setError(null);
    setRevealedKey(null);

    const parsed = createApiKeySchema.safeParse({
      name,
      scopes: selectedScopes,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || 'Invalid API key settings.');
      return;
    }

    setIsCreating(true);
    try {
      const created = await apiRequest<CreatedApiKeyDto>(
        `/organizations/${activeOrganization.id}/api-keys`,
        {
          method: 'POST',
          body: parsed.data,
        },
      );
      setRevealedKey(created.rawKey);
      setName('');
      await loadKeys();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to generate API key.',
      );
    } finally {
      setIsCreating(false);
    }
  };

  const handleRotate = async () => {
    if (!activeOrganization || !rotateTarget) return;
    setIsMutating(true);
    setError(null);
    try {
      const rotated = await apiRequest<CreatedApiKeyDto>(
        `/organizations/${activeOrganization.id}/api-keys/${rotateTarget.id}/rotate`,
        { method: 'POST' },
      );
      setRevealedKey(rotated.rawKey);
      setRotateTarget(null);
      await loadKeys();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to rotate API key.',
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleRevoke = async () => {
    if (!activeOrganization || !revokeTarget) return;
    setIsMutating(true);
    setError(null);
    try {
      await apiRequest(
        `/organizations/${activeOrganization.id}/api-keys/${revokeTarget.id}`,
        { method: 'DELETE' },
      );
      setRevokeTarget(null);
      await loadKeys();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to revoke API key.',
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleCopy = async () => {
    if (!revealedKey) return;
    await navigator.clipboard.writeText(revealedKey);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (!activeOrganization) {
    return (
      <div className="max-w-4xl mx-auto">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">No Organization Selected</CardTitle>
            <CardDescription className="text-xs">
              Select an organization to manage API keys.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight">
          API Keys — {activeOrganization.name}
        </h2>
        <p className="text-xs text-muted-foreground">
          Generate scoped organization API keys. Raw secrets are hashed with SHA-256 and shown only once.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3 rounded-md bg-destructive/10 border border-destructive/30 text-destructive text-xs"
        >
          {error}
        </div>
      )}

      {revealedKey && (
        <Card className="border-emerald-500/40 bg-emerald-500/5">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-emerald-700 dark:text-emerald-400">
              Save your new API key now
            </CardTitle>
            <CardDescription className="text-xs">
              This secret key will never be displayed again. Copy and store it securely.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex items-center gap-2">
            <code className="flex-1 p-2.5 rounded border bg-background font-mono text-xs break-all">
              {revealedKey}
            </code>
            <Button size="sm" variant="outline" onClick={() => void handleCopy()}>
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 mr-1 text-emerald-500" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 mr-1" />
                  Copy
                </>
              )}
            </Button>
          </CardContent>
        </Card>
      )}

      {canCreate && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Plus className="h-4 w-4 text-primary" />
              <span>Generate New API Key</span>
            </CardTitle>
            <CardDescription className="text-xs">
              Select only the minimum permission scopes required for your integration.
            </CardDescription>
          </CardHeader>
          <form onSubmit={(e) => void handleCreate(e)}>
            <CardContent className="space-y-4">
              <div className="space-y-1.5 max-w-md">
                <Label htmlFor="api-key-name">Key Name</Label>
                <Input
                  id="api-key-name"
                  placeholder="CI/CD Pipeline Read-Only"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label>Permission Scopes</Label>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                  {ASSIGNABLE_API_KEY_SCOPES.filter((s) => hasPermission(s)).map(
                    (scope) => {
                      const checked = selectedScopes.includes(scope);
                      return (
                        <label
                          key={scope}
                          className="flex items-center gap-2 p-2 rounded border bg-background hover:bg-muted/30 cursor-pointer text-xs font-mono"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleScope(scope)}
                            className="rounded border-input"
                          />
                          <span>{scope}</span>
                        </label>
                      );
                    },
                  )}
                </div>
              </div>
            </CardContent>
            <CardFooter className="border-t pt-4">
              <Button type="submit" size="sm" disabled={isCreating}>
                {isCreating ? 'Generating...' : 'Generate API Key'}
              </Button>
            </CardFooter>
          </form>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-primary" />
            <span>Issued API Keys ({keys.length})</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-xs text-muted-foreground">Loading API keys...</p>
          ) : keys.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No API keys have been created for this organization yet.
            </p>
          ) : (
            <div className="overflow-x-auto border rounded-md">
              <table className="w-full text-xs text-left">
                <thead className="bg-muted/50 text-muted-foreground border-b">
                  <tr>
                    <th className="py-2.5 px-3 font-medium">Name & Prefix</th>
                    <th className="py-2.5 px-3 font-medium">Scopes</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 px-3 font-medium">Last Used</th>
                    {(canRotate || canRevoke) && (
                      <th className="py-2.5 px-3 font-medium text-right">Actions</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {keys.map((k) => {
                    const isRevoked = Boolean(k.revokedAt);
                    return (
                      <tr key={k.id} className="hover:bg-muted/20">
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-foreground">{k.name}</div>
                          <div className="font-mono text-muted-foreground">
                            {k.keyPrefix}••••••••
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex flex-wrap gap-1">
                            {k.scopes.map((s) => (
                              <Badge key={s} variant="outline" className="font-mono text-[10px]">
                                {s}
                              </Badge>
                            ))}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <Badge variant={isRevoked ? 'secondary' : 'success'}>
                            {isRevoked ? 'Revoked' : 'Active'}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 text-muted-foreground">
                          {k.lastUsedAt
                            ? new Date(k.lastUsedAt).toLocaleString()
                            : 'Never'}
                        </td>
                        {(canRotate || canRevoke) && (
                          <td className="py-2.5 px-3 text-right">
                            {!isRevoked && (
                              <div className="inline-flex items-center gap-1">
                                {canRotate && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => setRotateTarget(k)}
                                  >
                                    <RefreshCw className="h-3.5 w-3.5 mr-1" />
                                    Rotate
                                  </Button>
                                )}
                                {canRevoke && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="text-destructive hover:text-destructive"
                                    onClick={() => setRevokeTarget(k)}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                )}
                              </div>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={Boolean(rotateTarget)}
        title="Rotate API Key"
        description={`Rotating "${rotateTarget?.name}" will immediately revoke the old key and generate a new secret with the same scopes.`}
        confirmLabel="Rotate Key"
        variant="default"
        isLoading={isMutating}
        onConfirm={handleRotate}
        onCancel={() => setRotateTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title="Revoke API Key"
        description={`Revoking "${revokeTarget?.name}" (${revokeTarget?.keyPrefix}...) cannot be undone. Any integration using this key will fail immediately.`}
        confirmLabel="Revoke Key"
        isLoading={isMutating}
        onConfirm={handleRevoke}
        onCancel={() => setRevokeTarget(null)}
      />
    </div>
  );
}
