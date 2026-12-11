'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Copy,
  KeyRound,
  Trash2,
} from 'lucide-react';
import {
  AgentEnrollmentTokenDto,
  CreatedAgentEnrollmentTokenDto,
  Permissions,
} from '@watchtower/shared';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest } from '@/lib/api-client';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';

export default function EnrollAgentPage() {
  const { activeOrganization, hasPermission } = useAuth();
  const canWrite = hasPermission(Permissions.MONITOR_WRITE);

  const [tokens, setTokens] = React.useState<AgentEnrollmentTokenDto[]>([]);
  const [name, setName] = React.useState('Production Server Token');
  const [expiresInMinutes, setExpiresInMinutes] = React.useState('60');
  const [maxUses, setMaxUses] = React.useState('1');

  const [createdToken, setCreatedToken] =
    React.useState<CreatedAgentEnrollmentTokenDto | null>(null);
  const [copiedKey, setCopiedKey] = React.useState(false);
  const [isLoading, setIsLoading] = React.useState(true);
  const [isCreating, setIsCreating] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const loadTokens = React.useCallback(async () => {
    if (!activeOrganization) return;
    setIsLoading(true);
    setError(null);
    try {
      const list = await apiRequest<AgentEnrollmentTokenDto[]>(
        `/organizations/${activeOrganization.id}/agents/enrollment-tokens`,
        { organizationId: activeOrganization.id },
      );
      setTokens(list);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to load enrollment tokens.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [activeOrganization]);

  React.useEffect(() => {
    void loadTokens();
  }, [loadTokens]);

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrganization || !canWrite) return;
    setIsCreating(true);
    setError(null);
    try {
      const res = await apiRequest<CreatedAgentEnrollmentTokenDto>(
        `/organizations/${activeOrganization.id}/agents/enrollment-tokens`,
        {
          method: 'POST',
          organizationId: activeOrganization.id,
          body: {
            name: name.trim(),
            expiresInMinutes: Number(expiresInMinutes) || 60,
            maxUses: Number(maxUses) || 1,
          },
        },
      );
      setCreatedToken(res);
      setCopiedKey(false);
      await loadTokens();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to generate enrollment token.',
      );
    } finally {
      setIsCreating(false);
    }
  }

  async function handleRevokeToken(tokenId: string) {
    if (!activeOrganization || !canWrite) return;
    setError(null);
    try {
      await apiRequest<AgentEnrollmentTokenDto>(
        `/organizations/${activeOrganization.id}/agents/enrollment-tokens/${tokenId}`,
        {
          method: 'DELETE',
          organizationId: activeOrganization.id,
        },
      );
      await loadTokens();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to revoke enrollment token.',
      );
    }
  }

  async function handleCopyCommand(text: string) {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2000);
    }
  }

  const apiBase =
    process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button asChild variant="ghost" size="sm">
            <Link href="/agents">
              <ArrowLeft className="h-4 w-4 mr-1" />
              Agents
            </Link>
          </Button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Enroll Monitoring Agent</h1>
            <p className="text-sm text-muted-foreground">
              Generate single-use or bounded-use tokens to bind hosts strictly to{' '}
              <span className="font-medium text-foreground">
                {activeOrganization?.name ?? 'your organization'}
              </span>
              .
            </p>
          </div>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href="/agents/install">View OS Install Guides</Link>
        </Button>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {createdToken && (
        <Card className="border-emerald-500/40 bg-emerald-500/5">
          <CardHeader>
            <CardTitle className="text-base text-emerald-700 dark:text-emerald-300">
              Enrollment Token Issued (Shown Once)
            </CardTitle>
            <CardDescription>
              Copy this token now. Watchtower stores only a SHA-256 hash and will never display this value again.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="rounded border bg-background p-3 font-mono text-xs break-all">
              watchtower-agent enroll --token {createdToken.rawToken} --api {apiBase}
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                void handleCopyCommand(
                  `watchtower-agent enroll --token ${createdToken.rawToken} --api ${apiBase}`,
                )
              }
            >
              {copiedKey ? (
                <>
                  <Check className="h-4 w-4 mr-1.5 text-emerald-500" />
                  Copied CLI Command
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4 mr-1.5" />
                  Copy Enrollment Command
                </>
              )}
            </Button>
          </CardContent>
        </Card>
      )}

      {canWrite && (
        <form onSubmit={(e) => void handleGenerate(e)}>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Generate New Enrollment Token</CardTitle>
              <CardDescription>
                Tokens expire automatically and enforce strict usage limits to prevent unauthorized host proliferation.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor="token-name">Token Label</Label>
                <Input
                  id="token-name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="token-expiry">Expiration (Minutes)</Label>
                <Input
                  id="token-expiry"
                  type="number"
                  min={5}
                  max={10080}
                  value={expiresInMinutes}
                  onChange={(e) => setExpiresInMinutes(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="token-max-uses">Max Enrollments</Label>
                <Input
                  id="token-max-uses"
                  type="number"
                  min={1}
                  max={100}
                  value={maxUses}
                  onChange={(e) => setMaxUses(e.target.value)}
                />
              </div>
            </CardContent>
            <CardFooter className="border-t pt-4">
              <Button type="submit" size="sm" disabled={isCreating}>
                <KeyRound className="h-4 w-4 mr-1.5" />
                {isCreating ? 'Generating...' : 'Create Enrollment Token'}
              </Button>
            </CardFooter>
          </Card>
        </form>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Existing Enrollment Tokens</CardTitle>
          <CardDescription>Audited issuance and usage history</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : tokens.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">
              No enrollment tokens created for this organization yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                    <th className="py-2.5 pr-3 font-medium">Name / Prefix</th>
                    <th className="py-2.5 px-3 font-medium">Usage</th>
                    <th className="py-2.5 px-3 font-medium">State</th>
                    <th className="py-2.5 px-3 font-medium">Expires</th>
                    <th className="py-2.5 pl-3 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {tokens.map((token) => (
                    <tr key={token.id}>
                      <td className="py-3 pr-3">
                        <div className="font-medium">{token.name}</div>
                        <div className="text-xs font-mono text-muted-foreground">
                          {token.tokenPrefix}...
                        </div>
                      </td>
                      <td className="py-3 px-3 tabular-nums text-xs">
                        {token.usedCount} / {token.maxUses}
                      </td>
                      <td className="py-3 px-3">
                        {token.isRevoked ? (
                          <Badge variant="destructive">REVOKED</Badge>
                        ) : token.isExhausted ? (
                          <Badge variant="secondary">USED</Badge>
                        ) : token.isExpired ? (
                          <Badge variant="warning">EXPIRED</Badge>
                        ) : (
                          <Badge variant="success">ACTIVE</Badge>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs text-muted-foreground">
                        {new Date(token.expiresAt).toLocaleString()}
                      </td>
                      <td className="py-3 pl-3 text-right">
                        {canWrite && !token.isRevoked && !token.isExhausted && (
                          <Button
                            variant="ghost"
                            size="sm"
                            title="Revoke token"
                            onClick={() => void handleRevokeToken(token.id)}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
