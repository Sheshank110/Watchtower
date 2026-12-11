'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Check, MessageSquarePlus, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  IncidentDto,
  IncidentNoteDto,
  IncidentSeverity,
  IncidentStatus,
  OrganizationMemberDto,
  Permissions,
} from '@watchtower/shared';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { IncidentStatusBadge } from '@/components/monitors/monitor-status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';

interface IncidentDetailResponse extends IncidentDto {
  events: Array<{
    id: string;
    eventType: string;
    message: string;
    createdAt: string;
  }>;
  notes: IncidentNoteDto[];
  relatedChecks: Array<{
    id: string;
    outcome: string;
    responseTimeMs: number;
    statusCode: number | null;
    checkedAt: string;
  }>;
}

export default function IncidentDetailPage() {
  const params = useParams<{ incidentId: string }>();
  const { activeOrganization, hasPermission } = useAuth();
  const canManage = hasPermission(Permissions.INCIDENT_MANAGE);

  const [detail, setDetail] = React.useState<IncidentDetailResponse | null>(null);
  const [members, setMembers] = React.useState<OrganizationMemberDto[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [assigneeId, setAssigneeId] = React.useState('');
  const [severity, setSeverity] = React.useState<IncidentSeverity>(IncidentSeverity.ERROR);
  const [resolutionNotes, setResolutionNotes] = React.useState('');
  const [noteContent, setNoteContent] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const loadData = React.useCallback(async () => {
    if (!activeOrganization || !params.incidentId) return;
    setIsLoading(true);
    setError(null);
    try {
      const [inc, memberList] = await Promise.all([
        apiRequest<IncidentDetailResponse>(
          `/organizations/${activeOrganization.id}/incidents/${params.incidentId}`,
          { organizationId: activeOrganization.id },
        ),
        apiRequest<OrganizationMemberDto[]>(
          `/organizations/${activeOrganization.id}/members`,
          { organizationId: activeOrganization.id },
        ).catch(() => [] as OrganizationMemberDto[]),
      ]);
      setDetail(inc);
      setAssigneeId(inc.assignedToUserId ?? '');
      setSeverity(inc.severity);
      setResolutionNotes(inc.resolutionNotes ?? '');
      setMembers(memberList);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load incident details');
    } finally {
      setIsLoading(false);
    }
  }, [activeOrganization, params.incidentId]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAcknowledge = async () => {
    if (!activeOrganization || !detail) return;
    setBusy(true);
    try {
      await apiRequest(
        `/organizations/${activeOrganization.id}/incidents/${detail.id}/acknowledge`,
        { method: 'POST', organizationId: activeOrganization.id },
      );
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Acknowledge failed');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdate = async (newStatus?: IncidentStatus) => {
    if (!activeOrganization || !detail) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest(
        `/organizations/${activeOrganization.id}/incidents/${detail.id}`,
        {
          method: 'PATCH',
          organizationId: activeOrganization.id,
          body: JSON.stringify({
            ...(newStatus ? { status: newStatus } : {}),
            severity,
            assignedToUserId: assigneeId || null,
            resolutionNotes: resolutionNotes.trim() || null,
          }),
        },
      );
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to update incident');
    } finally {
      setBusy(false);
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrganization || !detail || !noteContent.trim()) return;
    setBusy(true);
    try {
      await apiRequest(
        `/organizations/${activeOrganization.id}/incidents/${detail.id}/notes`,
        {
          method: 'POST',
          organizationId: activeOrganization.id,
          body: JSON.stringify({ content: noteContent.trim(), isInternal: true }),
        },
      );
      setNoteContent('');
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to add note');
    } finally {
      setBusy(false);
    }
  };

  if (isLoading) return <Skeleton className="h-48 w-full" />;

  if (error && !detail) {
    return (
      <div className="space-y-4">
        <Link href="/incidents">
          <Button variant="ghost" size="sm">
            <ArrowLeft className="h-4 w-4 mr-1.5" /> Back to Incident Center
          </Button>
        </Link>
        <div className="rounded border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          {error}
        </div>
      </div>
    );
  }

  if (!detail) return null;

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <Link href="/incidents" className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Incident Center
          </Link>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-bold tracking-tight">{detail.title}</h1>
            <IncidentStatusBadge status={detail.status} />
            <Badge variant="outline">{detail.severity}</Badge>
            {detail.source && <Badge variant="secondary">{detail.source}</Badge>}
          </div>
          <p className="text-xs text-muted-foreground">
            ID: <code className="font-mono">{detail.id}</code> • Started:{' '}
            {new Date(detail.startedAt).toLocaleString()}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadData()}>
            <RefreshCw className="h-4 w-4 mr-1.5" /> Refresh
          </Button>
          {canManage &&
            detail.status !== IncidentStatus.ACKNOWLEDGED &&
            detail.status !== IncidentStatus.RESOLVED && (
              <Button variant="outline" size="sm" disabled={busy} onClick={() => void handleAcknowledge()}>
                <Check className="h-4 w-4 mr-1.5" /> Acknowledge
              </Button>
            )}
          {canManage && detail.status !== IncidentStatus.RESOLVED && (
            <Button size="sm" disabled={busy} onClick={() => void handleUpdate(IncidentStatus.RESOLVED)}>
              <ShieldCheck className="h-4 w-4 mr-1.5" /> Resolve Incident
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {canManage && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Assignment, Severity &amp; Resolution</CardTitle>
            <CardDescription>
              Acknowledgment halts further alert escalations without closing the incident prematurely.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="inc-assignee">Assignee</Label>
              <select
                id="inc-assignee"
                value={assigneeId}
                onChange={(e) => setAssigneeId(e.target.value)}
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">Unassigned</option>
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.fullName} ({m.role})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="inc-sev">Severity</Label>
              <select
                id="inc-sev"
                value={severity}
                onChange={(e) => setSeverity(e.target.value as IncidentSeverity)}
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
              >
                {Object.values(IncidentSeverity).map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="inc-res">Resolution Summary / Notes</Label>
              <Input
                id="inc-res"
                value={resolutionNotes}
                onChange={(e) => setResolutionNotes(e.target.value)}
                placeholder="Root cause and mitigation details..."
              />
            </div>
            <div className="sm:col-span-3 flex gap-2 flex-wrap">
              <Button variant="outline" size="sm" disabled={busy} onClick={() => void handleUpdate()}>
                Save Assignment &amp; Metadata
              </Button>
              {detail.status !== IncidentStatus.INVESTIGATING &&
                detail.status !== IncidentStatus.RESOLVED && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => void handleUpdate(IncidentStatus.INVESTIGATING)}
                  >
                    Mark Investigating
                  </Button>
                )}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Investigation Notes</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {canManage && (
              <form onSubmit={handleAddNote} className="flex gap-2">
                <Input
                  placeholder="Add an internal investigation note..."
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                />
                <Button type="submit" size="sm" disabled={busy}>
                  <MessageSquarePlus className="h-4 w-4 mr-1" /> Post
                </Button>
              </form>
            )}
            {detail.notes.length === 0 ? (
              <p className="text-sm text-muted-foreground">No investigation notes recorded yet.</p>
            ) : (
              <div className="space-y-2.5 text-xs">
                {detail.notes.map((n) => (
                  <div key={n.id} className="border rounded p-2.5 space-y-1">
                    <div className="flex justify-between text-muted-foreground">
                      <span className="font-medium text-foreground">{n.authorName || 'System'}</span>
                      <span>{new Date(n.createdAt).toLocaleString()}</span>
                    </div>
                    <p>{n.content}</p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Audit &amp; Event Timeline</CardTitle>
          </CardHeader>
          <CardContent>
            {detail.events.length === 0 ? (
              <p className="text-sm text-muted-foreground">No timeline events.</p>
            ) : (
              <div className="space-y-2.5 text-xs">
                {detail.events.map((ev) => (
                  <div key={ev.id} className="border-l-2 border-primary pl-3 py-1">
                    <div className="flex justify-between gap-2">
                      <code className="font-mono font-semibold">{ev.eventType}</code>
                      <span className="text-muted-foreground">
                        {new Date(ev.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-muted-foreground mt-0.5">{ev.message}</p>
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
