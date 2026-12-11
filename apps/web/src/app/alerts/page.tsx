'use client';

import * as React from 'react';
import { Bell, CalendarClock, Plus, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import {
  AlertEventType,
  IncidentSeverity,
  NotificationChannelDto,
  OrgAlertRuleDto,
  Permissions,
} from '@watchtower/shared';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';

interface MaintenanceWindowItem {
  id: string;
  name: string;
  description: string | null;
  startsAt: string;
  endsAt: string;
}

export default function AlertsPage() {
  const { activeOrganization, hasPermission } = useAuth();
  const canWrite = hasPermission(Permissions.MONITOR_WRITE);

  const [rules, setRules] = React.useState<OrgAlertRuleDto[]>([]);
  const [channels, setChannels] = React.useState<NotificationChannelDto[]>([]);
  const [windows, setWindows] = React.useState<MaintenanceWindowItem[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [statusMsg, setStatusMsg] = React.useState<string | null>(null);

  const [showRuleForm, setShowRuleForm] = React.useState(false);
  const [name, setName] = React.useState('');
  const [eventType, setEventType] = React.useState<AlertEventType>(AlertEventType.MONITOR_DOWN);
  const [severity, setSeverity] = React.useState<IncidentSeverity>(IncidentSeverity.ERROR);
  const [cooldownSeconds, setCooldownSeconds] = React.useState('300');
  const [escalationDelaySeconds, setEscalationDelaySeconds] = React.useState('900');
  const [primaryChannelId, setPrimaryChannelId] = React.useState('');
  const [escalationChannelId, setEscalationChannelId] = React.useState('');

  const [showWindowForm, setShowWindowForm] = React.useState(false);
  const [winName, setWinName] = React.useState('');
  const [winStart, setWinStart] = React.useState('');
  const [winEnd, setWinEnd] = React.useState('');

  const loadData = React.useCallback(async () => {
    if (!activeOrganization) return;
    setIsLoading(true);
    setError(null);
    try {
      const [r, c, w] = await Promise.all([
        apiRequest<OrgAlertRuleDto[]>(
          `/organizations/${activeOrganization.id}/alert-rules`,
          { organizationId: activeOrganization.id },
        ),
        apiRequest<NotificationChannelDto[]>(
          `/organizations/${activeOrganization.id}/notification-channels`,
          { organizationId: activeOrganization.id },
        ),
        apiRequest<MaintenanceWindowItem[]>(
          `/organizations/${activeOrganization.id}/maintenance-windows`,
          { organizationId: activeOrganization.id },
        ),
      ]);
      setRules(r);
      setChannels(c);
      setWindows(w);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load alert configuration');
    } finally {
      setIsLoading(false);
    }
  }, [activeOrganization]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrganization) return;
    setError(null);
    try {
      await apiRequest(`/organizations/${activeOrganization.id}/alert-rules`, {
        method: 'POST',
        organizationId: activeOrganization.id,
        body: JSON.stringify({
          name: name.trim(),
          eventType,
          severity,
          cooldownSeconds: Number(cooldownSeconds) || 300,
          escalationDelaySeconds: Number(escalationDelaySeconds) || 900,
          channelIds: primaryChannelId ? [primaryChannelId] : [],
          escalationChannelIds: escalationChannelId ? [escalationChannelId] : [],
        }),
      });
      setName('');
      setShowRuleForm(false);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to create alert rule');
    }
  };

  const handleToggleRule = async (rule: OrgAlertRuleDto) => {
    if (!activeOrganization) return;
    try {
      await apiRequest(
        `/organizations/${activeOrganization.id}/alert-rules/${rule.id}`,
        {
          method: 'PATCH',
          organizationId: activeOrganization.id,
          body: JSON.stringify({ enabled: !rule.enabled }),
        },
      );
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to update rule');
    }
  };

  const handleDeleteRule = async (ruleId: string) => {
    if (!activeOrganization) return;
    try {
      await apiRequest(
        `/organizations/${activeOrganization.id}/alert-rules/${ruleId}`,
        { method: 'DELETE', organizationId: activeOrganization.id },
      );
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to delete alert rule');
    }
  };

  const handleEvaluateEscalations = async () => {
    if (!activeOrganization) return;
    setStatusMsg(null);
    try {
      const res = await apiRequest<{ evaluated: number; escalatedCount: number }>(
        `/organizations/${activeOrganization.id}/alert-rules/evaluate-escalations`,
        { method: 'POST', organizationId: activeOrganization.id },
      );
      setStatusMsg(
        `Evaluated ${res.evaluated} active escalation state(s); escalated ${res.escalatedCount}.`,
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to evaluate escalations');
    }
  };

  const handleCreateWindow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrganization) return;
    setError(null);
    try {
      await apiRequest(`/organizations/${activeOrganization.id}/maintenance-windows`, {
        method: 'POST',
        organizationId: activeOrganization.id,
        body: JSON.stringify({
          name: winName.trim(),
          startsAt: new Date(winStart).toISOString(),
          endsAt: new Date(winEnd).toISOString(),
          monitorIds: [],
        }),
      });
      setWinName('');
      setShowWindowForm(false);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to create maintenance window');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Bell className="h-6 w-6 text-primary" /> Alert Rules &amp; Escalation Policies
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Route failure and recovery notifications with cooldown deduplication, escalation delays, and maintenance windows.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="outline" size="sm" onClick={() => void loadData()}>
            <RefreshCw className="h-4 w-4 mr-1.5" /> Refresh
          </Button>
          {canWrite && (
            <>
              <Button variant="outline" size="sm" onClick={() => void handleEvaluateEscalations()}>
                Run Escalation Check
              </Button>
              <Button size="sm" onClick={() => setShowRuleForm((v) => !v)}>
                <Plus className="h-4 w-4 mr-1.5" /> New Alert Rule
              </Button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}
      {statusMsg && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
          {statusMsg}
        </div>
      )}

      {showRuleForm && canWrite && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Create Alert Rule</CardTitle>
            <CardDescription>
              Configure primary responders and secondary escalation targets when incidents stay unacknowledged.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateRule} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="ar-name">Rule Name</Label>
                <Input id="ar-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Production Outage Escalation" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ar-event">Event Type</Label>
                <select id="ar-event" value={eventType} onChange={(e) => setEventType(e.target.value as AlertEventType)} className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm">
                  {Object.values(AlertEventType).map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ar-sev">Severity</Label>
                <select id="ar-sev" value={severity} onChange={(e) => setSeverity(e.target.value as IncidentSeverity)} className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm">
                  {Object.values(IncidentSeverity).map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ar-ch1">Primary Destination</Label>
                <select id="ar-ch1" value={primaryChannelId} onChange={(e) => setPrimaryChannelId(e.target.value)} className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm">
                  <option value="">In-App Notification Only</option>
                  {channels.map((ch) => (
                    <option key={ch.id} value={ch.id}>{ch.name} ({ch.type})</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ar-ch2">Escalation Destination</Label>
                <select id="ar-ch2" value={escalationChannelId} onChange={(e) => setEscalationChannelId(e.target.value)} className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm">
                  <option value="">No Secondary Escalation</option>
                  {channels.map((ch) => (
                    <option key={ch.id} value={ch.id}>{ch.name} ({ch.type})</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1.5">
                  <Label htmlFor="ar-cool">Cooldown (s)</Label>
                  <Input id="ar-cool" type="number" min={30} value={cooldownSeconds} onChange={(e) => setCooldownSeconds(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ar-esc">Escalate (s)</Label>
                  <Input id="ar-esc" type="number" min={60} value={escalationDelaySeconds} onChange={(e) => setEscalationDelaySeconds(e.target.value)} />
                </div>
              </div>
              <div className="sm:col-span-2 lg:col-span-3 flex gap-2">
                <Button type="submit">Create Alert Rule</Button>
                <Button type="button" variant="ghost" onClick={() => setShowRuleForm(false)}>Cancel</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2 space-y-3">
            <h2 className="text-base font-semibold flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-primary" /> Active &amp; Configured Rules ({rules.length})
            </h2>
            {rules.length === 0 ? (
              <Card>
                <CardContent className="py-10 text-center text-sm text-muted-foreground">
                  No alert rules configured yet. Add a rule to connect monitor/incident triggers to your channels.
                </CardContent>
              </Card>
            ) : (
              rules.map((rule) => (
                <Card key={rule.id}>
                  <CardContent className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold">{rule.name}</span>
                        <Badge variant="outline">{rule.eventType}</Badge>
                        <Badge variant={rule.severity === 'CRITICAL' ? 'destructive' : 'secondary'}>
                          {rule.severity}
                        </Badge>
                        <Badge variant={rule.enabled ? 'default' : 'outline'}>
                          {rule.enabled ? 'ENABLED' : 'DISABLED'}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground font-mono">
                        Cooldown: {rule.cooldownSeconds}s • Escalate after: {rule.escalationDelaySeconds}s • Channels:{' '}
                        {rule.channelIds.length} primary / {rule.escalationChannelIds.length} escalation
                      </p>
                    </div>
                    {canWrite && (
                      <div className="flex items-center gap-2">
                        <Button variant="outline" size="sm" onClick={() => void handleToggleRule(rule)}>
                          {rule.enabled ? 'Disable' : 'Enable'}
                        </Button>
                        <Button variant="ghost" size="sm" className="text-destructive" onClick={() => void handleDeleteRule(rule.id)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))
            )}
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-primary" /> Maintenance Windows
              </h2>
              {canWrite && (
                <Button variant="outline" size="sm" onClick={() => setShowWindowForm((v) => !v)}>
                  <Plus className="h-3.5 w-3.5 mr-1" /> Add
                </Button>
              )}
            </div>

            {showWindowForm && canWrite && (
              <Card>
                <CardContent className="pt-4">
                  <form onSubmit={handleCreateWindow} className="space-y-3">
                    <div className="space-y-1">
                      <Label htmlFor="mw-name">Window Name</Label>
                      <Input id="mw-name" required value={winName} onChange={(e) => setWinName(e.target.value)} placeholder="DB Maintenance Window" />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="mw-start">Starts At</Label>
                      <Input id="mw-start" type="datetime-local" required value={winStart} onChange={(e) => setWinStart(e.target.value)} />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="mw-end">Ends At</Label>
                      <Input id="mw-end" type="datetime-local" required value={winEnd} onChange={(e) => setWinEnd(e.target.value)} />
                    </div>
                    <Button type="submit" size="sm" className="w-full">Schedule Window</Button>
                  </form>
                </CardContent>
              </Card>
            )}

            <Card>
              <CardContent className="pt-4 space-y-2.5 text-xs">
                {windows.length === 0 ? (
                  <p className="text-muted-foreground">No maintenance windows scheduled.</p>
                ) : (
                  windows.map((w) => (
                    <div key={w.id} className="border rounded p-2.5 space-y-1">
                      <p className="font-medium">{w.name}</p>
                      <p className="text-muted-foreground font-mono">
                        {new Date(w.startsAt).toLocaleString()} → {new Date(w.endsAt).toLocaleString()}
                      </p>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
