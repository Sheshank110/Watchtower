'use client';

import * as React from 'react';
import { CheckCircle2, Mail, Trash2, UserPlus, Users } from 'lucide-react';
import {
  InvitationStatus,
  OrganizationInvitationDto,
  OrganizationMemberDto,
  Permissions,
  UserRole,
} from '@watchtower/shared';
import { createInvitationSchema } from '@watchtower/validators';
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

export default function TeamSettingsPage() {
  const { activeOrganization, user, hasPermission } = useAuth();

  const [members, setMembers] = React.useState<OrganizationMemberDto[]>([]);
  const [invitations, setInvitations] = React.useState<OrganizationInvitationDto[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const [inviteEmail, setInviteEmail] = React.useState('');
  const [inviteRole, setInviteRole] = React.useState<
    UserRole.ADMIN | UserRole.MEMBER | UserRole.VIEWER | UserRole.BILLING
  >(UserRole.MEMBER);
  const [isInviting, setIsInviting] = React.useState(false);

  const [removeTarget, setRemoveTarget] = React.useState<OrganizationMemberDto | null>(null);
  const [revokeInviteTarget, setRevokeInviteTarget] =
    React.useState<OrganizationInvitationDto | null>(null);
  const [isMutating, setIsMutating] = React.useState(false);

  const canInvite = hasPermission(Permissions.INVITATION_CREATE);
  const canReadInvites = hasPermission(Permissions.INVITATION_READ);
  const canRevokeInvites = hasPermission(Permissions.INVITATION_REVOKE);
  const canUpdateRole = hasPermission(Permissions.MEMBER_UPDATE_ROLE);
  const canRemoveMember = hasPermission(Permissions.MEMBER_REMOVE);

  const loadData = React.useCallback(async () => {
    if (!activeOrganization) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [membersData, invitesData] = await Promise.all([
        apiRequest<OrganizationMemberDto[]>(
          `/organizations/${activeOrganization.id}/members`,
        ),
        canReadInvites
          ? apiRequest<OrganizationInvitationDto[]>(
              `/organizations/${activeOrganization.id}/invitations`,
            )
          : Promise.resolve([]),
      ]);
      setMembers(membersData);
      setInvitations(invitesData);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to load team members.',
      );
    } finally {
      setLoading(false);
    }
  }, [activeOrganization, canReadInvites]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrganization) return;
    setError(null);
    setNotice(null);

    const parsed = createInvitationSchema.safeParse({
      email: inviteEmail,
      role: inviteRole,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || 'Invalid invitation fields.');
      return;
    }

    setIsInviting(true);
    try {
      await apiRequest(`/organizations/${activeOrganization.id}/invitations`, {
        method: 'POST',
        body: parsed.data,
      });
      setInviteEmail('');
      setNotice(`Invitation sent to ${parsed.data.email}.`);
      await loadData();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to send invitation.',
      );
    } finally {
      setIsInviting(false);
    }
  };

  const handleRoleChange = async (memberId: string, role: UserRole) => {
    if (!activeOrganization) return;
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/organizations/${activeOrganization.id}/members/${memberId}`, {
        method: 'PATCH',
        body: { role },
      });
      setNotice('Member role updated.');
      await loadData();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to update member role.',
      );
    }
  };

  const handleRemoveMember = async () => {
    if (!activeOrganization || !removeTarget) return;
    setIsMutating(true);
    try {
      await apiRequest(
        `/organizations/${activeOrganization.id}/members/${removeTarget.id}`,
        { method: 'DELETE' },
      );
      setRemoveTarget(null);
      setNotice('Member removed from organization.');
      await loadData();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to remove member.',
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleRevokeInvite = async () => {
    if (!activeOrganization || !revokeInviteTarget) return;
    setIsMutating(true);
    try {
      await apiRequest(
        `/organizations/${activeOrganization.id}/invitations/${revokeInviteTarget.id}`,
        { method: 'DELETE' },
      );
      setRevokeInviteTarget(null);
      setNotice('Invitation revoked.');
      await loadData();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to revoke invitation.',
      );
    } finally {
      setIsMutating(false);
    }
  };

  if (!activeOrganization) {
    return (
      <div className="max-w-4xl mx-auto">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">No Organization Selected</CardTitle>
            <CardDescription className="text-xs">
              Select or create an organization to manage team members.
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
          Team & Invitations — {activeOrganization.name}
        </h2>
        <p className="text-xs text-muted-foreground">
          Manage organization membership, RBAC roles, and pending email invitations.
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

      {notice && (
        <div className="p-3 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 text-xs flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Invite Form */}
      {canInvite && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-primary" />
              <span>Invite Team Member</span>
            </CardTitle>
            <CardDescription className="text-xs">
              Invitations generate a one-time hashed token valid for 7 days.
            </CardDescription>
          </CardHeader>
          <form onSubmit={(e) => void handleInvite(e)}>
            <CardContent className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2 space-y-1.5">
                <Label htmlFor="invite-email">Email Address</Label>
                <div className="relative">
                  <Mail className="h-4 w-4 text-muted-foreground absolute left-3 top-2.5" />
                  <Input
                    id="invite-email"
                    type="email"
                    required
                    placeholder="colleague@company.com"
                    className="pl-9"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="invite-role">Role</Label>
                <select
                  id="invite-role"
                  value={inviteRole}
                  onChange={(e) =>
                    setInviteRole(
                      e.target.value as
                        | UserRole.ADMIN
                        | UserRole.MEMBER
                        | UserRole.VIEWER
                        | UserRole.BILLING,
                    )
                  }
                  className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value={UserRole.ADMIN}>ADMIN</option>
                  <option value={UserRole.MEMBER}>MEMBER</option>
                  <option value={UserRole.VIEWER}>VIEWER</option>
                  <option value={UserRole.BILLING}>BILLING</option>
                </select>
              </div>
            </CardContent>
            <CardFooter className="border-t pt-4">
              <Button type="submit" size="sm" disabled={isInviting}>
                {isInviting ? 'Sending Invitation...' : 'Send Invitation'}
              </Button>
            </CardFooter>
          </form>
        </Card>
      )}

      {/* Members Table */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Users className="h-4 w-4 text-primary" />
            <span>Organization Members ({members.length})</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-xs text-muted-foreground">Loading members...</p>
          ) : members.length === 0 ? (
            <p className="text-xs text-muted-foreground">No members found.</p>
          ) : (
            <div className="overflow-x-auto border rounded-md">
              <table className="w-full text-xs text-left">
                <thead className="bg-muted/50 text-muted-foreground border-b">
                  <tr>
                    <th className="py-2.5 px-3 font-medium">Member</th>
                    <th className="py-2.5 px-3 font-medium">Verification</th>
                    <th className="py-2.5 px-3 font-medium">Role</th>
                    {canRemoveMember && (
                      <th className="py-2.5 px-3 font-medium text-right">Actions</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {members.map((m) => {
                    const isSelf = m.userId === user?.id;
                    const canEditTargetRole =
                      canUpdateRole &&
                      (activeOrganization.role === UserRole.OWNER ||
                        m.role !== UserRole.OWNER);
                    return (
                      <tr key={m.id} className="hover:bg-muted/20">
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-foreground">
                            {m.fullName} {isSelf && '(You)'}
                          </div>
                          <div className="text-muted-foreground">{m.email}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <Badge variant={m.isEmailVerified ? 'success' : 'warning'}>
                            {m.isEmailVerified ? 'Verified' : 'Pending'}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3">
                          {canEditTargetRole ? (
                            <select
                              aria-label={`Role for ${m.fullName}`}
                              value={m.role}
                              onChange={(e) =>
                                void handleRoleChange(m.id, e.target.value as UserRole)
                              }
                              className="h-8 rounded-md border border-input bg-background px-2 text-xs font-medium"
                            >
                              {activeOrganization.role === UserRole.OWNER && (
                                <option value={UserRole.OWNER}>OWNER</option>
                              )}
                              <option value={UserRole.ADMIN}>ADMIN</option>
                              <option value={UserRole.MEMBER}>MEMBER</option>
                              <option value={UserRole.VIEWER}>VIEWER</option>
                              <option value={UserRole.BILLING}>BILLING</option>
                            </select>
                          ) : (
                            <Badge variant="outline">{m.role}</Badge>
                          )}
                        </td>
                        {canRemoveMember && (
                          <td className="py-2.5 px-3 text-right">
                            {(activeOrganization.role === UserRole.OWNER ||
                              m.role !== UserRole.OWNER) && (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-destructive hover:text-destructive"
                                onClick={() => setRemoveTarget(m)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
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

      {/* Invitations Table */}
      {canReadInvites && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Invitations ({invitations.length})</CardTitle>
            <CardDescription className="text-xs">
              Track pending, accepted, rejected, and revoked invitations.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {invitations.length === 0 ? (
              <p className="text-xs text-muted-foreground">No invitations created yet.</p>
            ) : (
              <div className="overflow-x-auto border rounded-md">
                <table className="w-full text-xs text-left">
                  <thead className="bg-muted/50 text-muted-foreground border-b">
                    <tr>
                      <th className="py-2.5 px-3 font-medium">Email</th>
                      <th className="py-2.5 px-3 font-medium">Role</th>
                      <th className="py-2.5 px-3 font-medium">Status</th>
                      <th className="py-2.5 px-3 font-medium">Expires</th>
                      {canRevokeInvites && (
                        <th className="py-2.5 px-3 font-medium text-right">Actions</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {invitations.map((inv) => (
                      <tr key={inv.id} className="hover:bg-muted/20">
                        <td className="py-2.5 px-3 font-medium">{inv.email}</td>
                        <td className="py-2.5 px-3">
                          <Badge variant="outline">{inv.role}</Badge>
                        </td>
                        <td className="py-2.5 px-3">
                          <Badge
                            variant={
                              inv.status === InvitationStatus.ACCEPTED
                                ? 'success'
                                : inv.status === InvitationStatus.PENDING
                                  ? 'warning'
                                  : 'secondary'
                            }
                          >
                            {inv.status}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 text-muted-foreground">
                          {new Date(inv.expiresAt).toLocaleDateString()}
                        </td>
                        {canRevokeInvites && (
                          <td className="py-2.5 px-3 text-right">
                            {inv.status === InvitationStatus.PENDING && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setRevokeInviteTarget(inv)}
                              >
                                Revoke
                              </Button>
                            )}
                          </td>
                        )}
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
        open={Boolean(removeTarget)}
        title="Remove Team Member"
        description={`Remove ${removeTarget?.fullName} (${removeTarget?.email}) from ${activeOrganization.name}? They will lose access immediately.`}
        confirmLabel="Remove Member"
        isLoading={isMutating}
        onConfirm={handleRemoveMember}
        onCancel={() => setRemoveTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(revokeInviteTarget)}
        title="Revoke Invitation"
        description={`Revoke the pending invitation for ${revokeInviteTarget?.email}?`}
        confirmLabel="Revoke Invitation"
        isLoading={isMutating}
        onConfirm={handleRevokeInvite}
        onCancel={() => setRevokeInviteTarget(null)}
      />
    </div>
  );
}
