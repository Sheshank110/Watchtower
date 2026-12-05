'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  History,
  Key,
  Laptop,
  LogOut,
  Trash2,
} from 'lucide-react';
import { AuditLogDto, Permissions, UserSessionDto } from '@watchtower/shared';
import { changePasswordSchema } from '@watchtower/validators';
import { PasswordStrengthMeter } from '@/components/auth/password-strength-meter';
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

export default function SecuritySettingsPage() {
  const router = useRouter();
  const { activeOrganization, hasPermission, logout } = useAuth();

  const [currentPassword, setCurrentPassword] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [showPasswords, setShowPasswords] = React.useState(false);
  const [pwError, setPwError] = React.useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = React.useState<string | null>(null);
  const [isUpdatingPw, setIsUpdatingPw] = React.useState(false);

  const [sessions, setSessions] = React.useState<UserSessionDto[]>([]);
  const [loadingSessions, setLoadingSessions] = React.useState(true);
  const [sessionError, setSessionError] = React.useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = React.useState<UserSessionDto | null>(null);
  const [confirmLogoutAll, setConfirmLogoutAll] = React.useState(false);
  const [isRevoking, setIsRevoking] = React.useState(false);

  const [auditLogs, setAuditLogs] = React.useState<AuditLogDto[]>([]);
  const [loadingAudit, setLoadingAudit] = React.useState(false);

  const canReadAudit = hasPermission(Permissions.AUDIT_READ);

  const loadSessions = React.useCallback(async () => {
    setLoadingSessions(true);
    try {
      const data = await apiRequest<UserSessionDto[]>('/sessions');
      setSessions(data);
    } catch (err) {
      setSessionError(
        err instanceof ApiClientError ? err.message : 'Unable to load active sessions.',
      );
    } finally {
      setLoadingSessions(false);
    }
  }, []);

  const loadAuditLogs = React.useCallback(async () => {
    if (!activeOrganization || !canReadAudit) {
      setAuditLogs([]);
      return;
    }
    setLoadingAudit(true);
    try {
      const data = await apiRequest<AuditLogDto[]>(
        `/organizations/${activeOrganization.id}/audit-logs?page=1&limit=15`,
      );
      setAuditLogs(data);
    } catch {
      setAuditLogs([]);
    } finally {
      setLoadingAudit(false);
    }
  }, [activeOrganization, canReadAudit]);

  React.useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  React.useEffect(() => {
    void loadAuditLogs();
  }, [loadAuditLogs]);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(null);

    const parsed = changePasswordSchema.safeParse({ currentPassword, newPassword });
    if (!parsed.success) {
      setPwError(parsed.error.issues[0]?.message || 'Invalid password.');
      return;
    }

    setIsUpdatingPw(true);
    try {
      const res = await apiRequest<{ updated: boolean; revokedOtherSessions: number }>(
        '/users/me/change-password',
        {
          method: 'POST',
          body: parsed.data,
        },
      );
      setCurrentPassword('');
      setNewPassword('');
      setPwSuccess(
        `Password updated. ${res.revokedOtherSessions} other session(s) signed out.`,
      );
      await loadSessions();
    } catch (err) {
      setPwError(
        err instanceof ApiClientError ? err.message : 'Unable to change password.',
      );
    } finally {
      setIsUpdatingPw(false);
    }
  };

  const handleRevokeSession = async () => {
    if (!revokeTarget) return;
    setIsRevoking(true);
    try {
      await apiRequest(`/sessions/${revokeTarget.id}`, { method: 'DELETE' });
      const wasCurrent = revokeTarget.isCurrent;
      setRevokeTarget(null);
      if (wasCurrent) {
        await logout();
        router.push('/login');
        return;
      }
      await loadSessions();
    } catch (err) {
      setSessionError(
        err instanceof ApiClientError ? err.message : 'Could not revoke session.',
      );
    } finally {
      setIsRevoking(false);
    }
  };

  const handleLogoutAll = async () => {
    setIsRevoking(true);
    try {
      await apiRequest('/auth/logout-all', { method: 'POST' });
      setConfirmLogoutAll(false);
      await logout();
      router.push('/login');
    } catch (err) {
      setSessionError(
        err instanceof ApiClientError ? err.message : 'Failed to revoke all sessions.',
      );
      setIsRevoking(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight">Security & Sessions</h2>
        <p className="text-xs text-muted-foreground">
          Update your password, inspect active login sessions, and review security audit events.
        </p>
      </div>

      {/* Password Change */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Key className="h-4 w-4 text-primary" />
            <span>Change Password</span>
          </CardTitle>
          <CardDescription className="text-xs">
            Changing your password revokes all other active sessions for your account.
          </CardDescription>
        </CardHeader>

        <form onSubmit={(e) => void handleChangePassword(e)}>
          <CardContent className="space-y-4">
            {pwError && (
              <div className="p-3 rounded-md bg-destructive/10 border border-destructive/30 text-destructive text-xs">
                {pwError}
              </div>
            )}
            {pwSuccess && (
              <div className="p-3 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 text-xs flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{pwSuccess}</span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="current-password">Current Password</Label>
                <div className="relative">
                  <Input
                    id="current-password"
                    type={showPasswords ? 'text' : 'password'}
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    aria-label="Toggle password visibility"
                    onClick={() => setShowPasswords((p) => !p)}
                    className="absolute right-2.5 top-2.5 text-muted-foreground"
                  >
                    {showPasswords ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="new-password">New Password</Label>
                <Input
                  id="new-password"
                  type={showPasswords ? 'text' : 'password'}
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
            </div>

            <PasswordStrengthMeter password={newPassword} />
          </CardContent>
          <CardFooter className="border-t pt-4">
            <Button type="submit" size="sm" disabled={isUpdatingPw}>
              {isUpdatingPw ? 'Updating Password...' : 'Update Password'}
            </Button>
          </CardFooter>
        </form>
      </Card>

      {/* Active Sessions */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <Laptop className="h-4 w-4 text-primary" />
              <span>Active Sessions</span>
            </CardTitle>
            <CardDescription className="text-xs">
              Server-side sessions authenticated with rotating refresh tokens.
            </CardDescription>
          </div>
          <Button
            variant="destructive"
            size="sm"
            onClick={() => setConfirmLogoutAll(true)}
            disabled={sessions.length === 0}
          >
            <LogOut className="h-3.5 w-3.5 mr-1.5" />
            Sign Out All Devices
          </Button>
        </CardHeader>

        <CardContent className="space-y-3">
          {sessionError && (
            <div className="p-3 rounded-md bg-destructive/10 border border-destructive/30 text-destructive text-xs">
              {sessionError}
            </div>
          )}

          {loadingSessions ? (
            <p className="text-xs text-muted-foreground">Loading active sessions...</p>
          ) : sessions.length === 0 ? (
            <p className="text-xs text-muted-foreground">No active sessions found.</p>
          ) : (
            <div className="divide-y rounded-md border">
              {sessions.map((s) => (
                <div
                  key={s.id}
                  className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-foreground truncate">
                        {s.userAgent || 'API / Browser Client'}
                      </span>
                      {s.isCurrent && <Badge variant="success">Current</Badge>}
                    </div>
                    <p className="text-muted-foreground">
                      IP: {s.ipAddress || 'unknown'} • Last active:{' '}
                      {new Date(s.lastActivityAt).toLocaleString()}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setRevokeTarget(s)}
                  >
                    <Trash2 className="h-3.5 w-3.5 mr-1" />
                    Revoke
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Organization Audit Logs */}
      {canReadAudit && activeOrganization && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <History className="h-4 w-4 text-primary" />
              <span>Organization Security Audit Log</span>
            </CardTitle>
            <CardDescription className="text-xs">
              Recent immutable security events recorded for {activeOrganization.name}.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {loadingAudit ? (
              <p className="text-xs text-muted-foreground">Loading audit logs...</p>
            ) : auditLogs.length === 0 ? (
              <p className="text-xs text-muted-foreground">No audit events recorded yet.</p>
            ) : (
              <div className="overflow-x-auto border rounded-md">
                <table className="w-full text-xs text-left">
                  <thead className="bg-muted/50 text-muted-foreground border-b">
                    <tr>
                      <th className="py-2 px-3 font-medium">Action</th>
                      <th className="py-2 px-3 font-medium">Actor</th>
                      <th className="py-2 px-3 font-medium">Entity</th>
                      <th className="py-2 px-3 font-medium">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-muted/20">
                        <td className="py-2 px-3 font-mono font-medium">{log.action}</td>
                        <td className="py-2 px-3 text-muted-foreground">
                          {log.actorEmail || log.userId || 'System'}
                        </td>
                        <td className="py-2 px-3 text-muted-foreground">{log.entity}</td>
                        <td className="py-2 px-3 text-muted-foreground">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title="Revoke Session"
        description={
          revokeTarget?.isCurrent
            ? 'This will sign you out of your current session immediately.'
            : 'The selected device will be signed out and required to authenticate again.'
        }
        confirmLabel="Revoke Session"
        isLoading={isRevoking}
        onConfirm={handleRevokeSession}
        onCancel={() => setRevokeTarget(null)}
      />

      <ConfirmDialog
        open={confirmLogoutAll}
        title="Sign Out All Devices"
        description="Every active session across all browsers and devices will be revoked immediately."
        confirmLabel="Sign Out All"
        isLoading={isRevoking}
        onConfirm={handleLogoutAll}
        onCancel={() => setConfirmLogoutAll(false)}
      />
    </div>
  );
}
