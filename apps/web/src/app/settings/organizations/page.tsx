'use client';

import * as React from 'react';
import { Building2, CheckCircle2, Plus } from 'lucide-react';
import { OrganizationDto, Permissions } from '@watchtower/shared';
import {
  createOrganizationSchema,
  updateOrganizationSchema,
} from '@watchtower/validators';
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
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest } from '@/lib/api-client';

export default function OrganizationsSettingsPage() {
  const {
    organizations,
    activeOrganization,
    setActiveOrganizationId,
    refreshProfile,
    hasPermission,
  } = useAuth();

  const [newName, setNewName] = React.useState('');
  const [newSlug, setNewSlug] = React.useState('');
  const [createError, setCreateError] = React.useState<string | null>(null);
  const [createSuccess, setCreateSuccess] = React.useState<string | null>(null);
  const [isCreating, setIsCreating] = React.useState(false);

  const [editName, setEditName] = React.useState(activeOrganization?.name ?? '');
  const [editSlug, setEditSlug] = React.useState(activeOrganization?.slug ?? '');
  const [editError, setEditError] = React.useState<string | null>(null);
  const [editSuccess, setEditSuccess] = React.useState<string | null>(null);
  const [isUpdating, setIsUpdating] = React.useState(false);

  React.useEffect(() => {
    setEditName(activeOrganization?.name ?? '');
    setEditSlug(activeOrganization?.slug ?? '');
    setEditError(null);
    setEditSuccess(null);
  }, [activeOrganization?.id, activeOrganization?.name, activeOrganization?.slug]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setCreateSuccess(null);

    const payload = {
      name: newName,
      ...(newSlug.trim() ? { slug: newSlug.trim() } : {}),
    };
    const parsed = createOrganizationSchema.safeParse(payload);
    if (!parsed.success) {
      setCreateError(parsed.error.issues[0]?.message || 'Invalid organization details.');
      return;
    }

    setIsCreating(true);
    try {
      const created = await apiRequest<OrganizationDto>('/organizations', {
        method: 'POST',
        body: parsed.data,
      });
      await refreshProfile();
      setActiveOrganizationId(created.id);
      setNewName('');
      setNewSlug('');
      setCreateSuccess(`Created "${created.name}" and switched active workspace.`);
    } catch (err) {
      setCreateError(
        err instanceof ApiClientError ? err.message : 'Unable to create organization.',
      );
    } finally {
      setIsCreating(false);
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrganization) return;
    setEditError(null);
    setEditSuccess(null);

    const parsed = updateOrganizationSchema.safeParse({
      name: editName,
      slug: editSlug,
    });
    if (!parsed.success) {
      setEditError(parsed.error.issues[0]?.message || 'Invalid organization details.');
      return;
    }

    setIsUpdating(true);
    try {
      await apiRequest<OrganizationDto>(`/organizations/${activeOrganization.id}`, {
        method: 'PATCH',
        body: parsed.data,
      });
      await refreshProfile();
      setEditSuccess('Organization settings updated.');
    } catch (err) {
      setEditError(
        err instanceof ApiClientError ? err.message : 'Unable to update organization.',
      );
    } finally {
      setIsUpdating(false);
    }
  };

  const canUpdateOrg = hasPermission(Permissions.ORG_UPDATE);

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight">Organizations</h2>
        <p className="text-xs text-muted-foreground">
          Create isolated tenant workspaces, switch active organization context, and manage workspace details.
        </p>
      </div>

      {/* My Organizations List */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Building2 className="h-4 w-4 text-primary" />
            <span>Your Workspaces</span>
          </CardTitle>
          <CardDescription className="text-xs">
            Select an organization to switch your active workspace context.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {organizations.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              You do not belong to any organizations yet. Create one below.
            </p>
          ) : (
            <div className="divide-y rounded-md border">
              {organizations.map((org) => {
                const isActive = activeOrganization?.id === org.id;
                return (
                  <div
                    key={org.id}
                    className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm">{org.name}</span>
                        <Badge variant="outline" className="text-[10px]">
                          {org.role}
                        </Badge>
                        {isActive && <Badge variant="success">Active</Badge>}
                      </div>
                      <p className="text-xs text-muted-foreground font-mono">
                        slug: {org.slug} • {org.memberCount ?? 1} member(s)
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant={isActive ? 'secondary' : 'outline'}
                      disabled={isActive}
                      onClick={() => setActiveOrganizationId(org.id)}
                    >
                      {isActive ? 'Current Workspace' : 'Switch'}
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Edit Current Organization */}
      {activeOrganization && canUpdateOrg && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Edit Active Organization ({activeOrganization.name})
            </CardTitle>
            <CardDescription className="text-xs">
              Authorized owners and administrators can update workspace name and slug.
            </CardDescription>
          </CardHeader>
          <form onSubmit={(e) => void handleUpdate(e)}>
            <CardContent className="space-y-4">
              {editError && (
                <div className="p-3 rounded-md bg-destructive/10 border border-destructive/30 text-destructive text-xs">
                  {editError}
                </div>
              )}
              {editSuccess && (
                <div className="p-3 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 text-xs flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{editSuccess}</span>
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="edit-org-name">Organization Name</Label>
                  <Input
                    id="edit-org-name"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-org-slug">Organization Slug</Label>
                  <Input
                    id="edit-org-slug"
                    value={editSlug}
                    onChange={(e) => setEditSlug(e.target.value)}
                    required
                  />
                </div>
              </div>
            </CardContent>
            <CardFooter className="border-t pt-4">
              <Button type="submit" size="sm" disabled={isUpdating}>
                {isUpdating ? 'Saving...' : 'Save Organization'}
              </Button>
            </CardFooter>
          </form>
        </Card>
      )}

      {/* Create New Organization */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Plus className="h-4 w-4 text-primary" />
            <span>Create New Organization</span>
          </CardTitle>
          <CardDescription className="text-xs">
            You will automatically be assigned the OWNER role for the new workspace.
          </CardDescription>
        </CardHeader>
        <form onSubmit={(e) => void handleCreate(e)}>
          <CardContent className="space-y-4">
            {createError && (
              <div className="p-3 rounded-md bg-destructive/10 border border-destructive/30 text-destructive text-xs">
                {createError}
              </div>
            )}
            {createSuccess && (
              <div className="p-3 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 text-xs flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{createSuccess}</span>
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="new-org-name">Organization Name</Label>
                <Input
                  id="new-org-name"
                  placeholder="Acme Cloud Production"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-org-slug">
                  Custom Slug <span className="text-muted-foreground font-normal">(Optional)</span>
                </Label>
                <Input
                  id="new-org-slug"
                  placeholder="acme-cloud-prod"
                  value={newSlug}
                  onChange={(e) => setNewSlug(e.target.value)}
                />
              </div>
            </div>
          </CardContent>
          <CardFooter className="border-t pt-4">
            <Button type="submit" size="sm" disabled={isCreating}>
              {isCreating ? 'Creating...' : 'Create Organization'}
            </Button>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
}
