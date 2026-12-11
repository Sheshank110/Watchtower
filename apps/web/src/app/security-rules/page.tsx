'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft, Plus, RefreshCw, Sliders } from 'lucide-react';
import {
  Permissions,
  SecurityDetectionRuleDto,
  SecurityEventCategory,
  SecuritySeverity,
} from '@watchtower/shared';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';

export default function SecurityRulesPage() {
  const { activeOrganization, hasPermission } = useAuth();
  const canWrite = hasPermission(Permissions.MONITOR_WRITE);

  const [rules, setRules] = React.useState<SecurityDetectionRuleDto[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [busyRuleId, setBusyRuleId] = React.useState<string | null>(null);

  const [showCreate, setShowCreate] = React.useState(false);
  const [ruleKey, setRuleKey] = React.useState('');
  const [name, setName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [category, setCategory] = React.useState<SecurityEventCategory>(
    SecurityEventCategory.AUTHENTICATION,
  );
  const [severity, setSeverity] = React.useState<SecuritySeverity>(SecuritySeverity.HIGH);
  const [threshold, setThreshold] = React.useState('5');
  const [windowSeconds, setWindowSeconds] = React.useState('300');
  const [cooldownSeconds, setCooldownSeconds] = React.useState('900');

  const loadRules = React.useCallback(async () => {
    if (!activeOrganization) return;
    setIsLoading(true);
    setError(null);
    try {
      const data = await apiRequest<SecurityDetectionRuleDto[]>(
        `/organizations/${activeOrganization.id}/security-rules`,
        { organizationId: activeOrganization.id },
      );
      setRules(data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load detection rules');
    } finally {
      setIsLoading(false);
    }
  }, [activeOrganization]);

  React.useEffect(() => {
    void loadRules();
  }, [loadRules]);

  const handleToggleRule = async (rule: SecurityDetectionRuleDto) => {
    if (!activeOrganization) return;
    setBusyRuleId(rule.id);
    setError(null);
    try {
      await apiRequest(
        `/organizations/${activeOrganization.id}/security-rules/${rule.id}`,
        {
          method: 'PATCH',
          organizationId: activeOrganization.id,
          body: JSON.stringify({ enabled: !rule.enabled }),
        },
      );
      await loadRules();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to toggle detection rule');
    } finally {
      setBusyRuleId(null);
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrganization) return;
    setError(null);
    try {
      await apiRequest(`/organizations/${activeOrganization.id}/security-rules`, {
        method: 'POST',
        organizationId: activeOrganization.id,
        body: JSON.stringify({
          ruleKey: ruleKey.trim(),
          name: name.trim(),
          description: description.trim(),
          category,
          severity,
          threshold: Number(threshold) || 5,
          windowSeconds: Number(windowSeconds) || 300,
          cooldownSeconds: Number(cooldownSeconds) || 900,
          enabled: true,
          conditions: {},
        }),
      });
      setRuleKey('');
      setName('');
      setDescription('');
      setShowCreate(false);
      await loadRules();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to create detection rule');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <Link href="/security-events" className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Security Events
          </Link>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Sliders className="h-6 w-6 text-primary" />
            Security Detection Rules
          </h1>
          <p className="text-sm text-muted-foreground">
            Auditable threshold &amp; cooldown rules with zero automated offensive blocking or destructive remediation.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadRules()}>
            <RefreshCw className="h-4 w-4 mr-1.5" /> Refresh
          </Button>
          {canWrite && (
            <Button size="sm" onClick={() => setShowCreate((v) => !v)}>
              <Plus className="h-4 w-4 mr-1.5" /> Custom Rule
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
            <CardTitle className="text-base">Create Custom Detection Rule</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateRule} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="rule-key">Rule Key</Label>
                <Input id="rule-key" required placeholder="custom_api_burst" value={ruleKey} onChange={(e) => setRuleKey(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rule-name">Rule Name</Label>
                <Input id="rule-name" required placeholder="Repeated API Auth Failures" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rule-cat">Category</Label>
                <select id="rule-cat" value={category} onChange={(e) => setCategory(e.target.value as SecurityEventCategory)} className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm">
                  {Object.values(SecurityEventCategory).map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="rule-desc">Description</Label>
                <Input id="rule-desc" required value={description} onChange={(e) => setDescription(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rule-sev">Severity</Label>
                <select id="rule-sev" value={severity} onChange={(e) => setSeverity(e.target.value as SecuritySeverity)} className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm">
                  {Object.values(SecuritySeverity).map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rule-threshold">Threshold Count</Label>
                <Input id="rule-threshold" type="number" min={1} max={10000} value={threshold} onChange={(e) => setThreshold(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rule-window">Window (seconds)</Label>
                <Input id="rule-window" type="number" min={10} max={86400} value={windowSeconds} onChange={(e) => setWindowSeconds(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rule-cooldown">Cooldown (seconds)</Label>
                <Input id="rule-cooldown" type="number" min={30} max={86400} value={cooldownSeconds} onChange={(e) => setCooldownSeconds(e.target.value)} />
              </div>
              <div className="sm:col-span-2 lg:col-span-3 flex gap-2">
                <Button type="submit">Save Rule</Button>
                <Button type="button" variant="ghost" onClick={() => setShowCreate(false)}>Cancel</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <div className="grid gap-4">
          {rules.map((rule) => (
            <Card key={rule.id}>
              <CardHeader className="pb-2 flex flex-row items-start justify-between gap-4">
                <div>
                  <CardTitle className="text-base flex items-center gap-2 flex-wrap">
                    <span>{rule.name}</span>
                    <Badge variant="outline">{rule.category}</Badge>
                    <Badge variant={rule.severity === 'CRITICAL' || rule.severity === 'HIGH' ? 'destructive' : 'secondary'}>
                      {rule.severity}
                    </Badge>
                    <Badge variant={rule.enabled ? 'default' : 'outline'}>
                      {rule.enabled ? 'ENABLED' : 'DISABLED'}
                    </Badge>
                  </CardTitle>
                  <CardDescription className="mt-1">{rule.description}</CardDescription>
                </div>
                {canWrite && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busyRuleId === rule.id}
                    onClick={() => void handleToggleRule(rule)}
                  >
                    {rule.enabled ? 'Disable' : 'Enable'}
                  </Button>
                )}
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground font-mono">
                Key: {rule.ruleKey} • Threshold: {rule.threshold} events / {rule.windowSeconds}s • Cooldown: {rule.cooldownSeconds}s
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
