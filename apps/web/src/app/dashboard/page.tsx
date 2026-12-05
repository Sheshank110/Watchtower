'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  KeyRound,
  Mail,
  Shield,
  Users,
} from 'lucide-react';
import { Permissions } from '@watchtower/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest } from '@/lib/api-client';

export default function DashboardPage() {
  const { user, activeOrganization, organizations, hasPermission } = useAuth();
  const [resendMsg, setResendMsg] = React.useState<string | null>(null);
  const [isSending, setIsSending] = React.useState(false);

  const handleResendVerification = async () => {
    if (!user) return;
    setIsSending(true);
    setResendMsg(null);
    try {
      const res = await apiRequest<{ message: string }>('/auth/resend-verification', {
        method: 'POST',
        body: { email: user.email },
      });
      setResendMsg(res.message);
    } catch (err) {
      setResendMsg(
        err instanceof ApiClientError ? err.message : 'Unable to send verification email.',
      );
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-6 rounded-xl bg-card border shadow-sm">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-xl font-bold tracking-tight text-foreground">
              {activeOrganization ? activeOrganization.name : 'Workspace Dashboard'}
            </h2>
            {activeOrganization && (
              <Badge variant="outline" className="font-mono text-xs">
                {activeOrganization.role}
              </Badge>
            )}
            <Badge variant="success">Phase 2 Active</Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Signed in as <strong className="text-foreground">{user?.fullName}</strong> ({user?.email})
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/settings/organizations">Manage Workspaces</Link>
          </Button>
          {hasPermission(Permissions.INVITATION_CREATE) && (
            <Button size="sm" asChild>
              <Link href="/settings/team">Invite Team</Link>
            </Button>
          )}
        </div>
      </div>

      {user && !user.isEmailVerified && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-amber-700 dark:text-amber-300">
                Email verification pending
              </p>
              <p className="text-muted-foreground mt-0.5">
                {resendMsg ||
                  'Please verify your email address using the link sent during registration.'}
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void handleResendVerification()}
            disabled={isSending}
          >
            <Mail className="h-3.5 w-3.5 mr-1.5" />
            {isSending ? 'Sending...' : 'Resend Link'}
          </Button>
        </div>
      )}

      {!activeOrganization && (
        <Card className="border-primary/30 bg-primary/5">
          <CardHeader>
            <CardTitle className="text-base">Create your first organization</CardTitle>
            <CardDescription className="text-xs">
              Organizations isolate monitors, team members, API keys, and audit logs.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button size="sm" asChild>
              <Link href="/settings/organizations">Create Organization</Link>
            </Button>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Organizations</CardDescription>
            <CardTitle className="text-2xl font-bold">{organizations.length}</CardTitle>
          </CardHeader>
          <CardContent>
            <Link
              href="/settings/organizations"
              className="text-xs text-primary hover:underline inline-flex items-center gap-1"
            >
              <Building2 className="h-3.5 w-3.5" />
              <span>Switch or create workspace</span>
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Active Role & RBAC</CardDescription>
            <CardTitle className="text-2xl font-bold">
              {activeOrganization?.role ?? '—'}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              {activeOrganization
                ? `${activeOrganization.permissions.length} granted permissions`
                : 'No active organization'}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Team & Access</CardDescription>
            <CardTitle className="text-2xl font-bold">
              {activeOrganization?.memberCount ?? 0}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {hasPermission(Permissions.MEMBER_READ) ? (
              <Link
                href="/settings/team"
                className="text-xs text-primary hover:underline inline-flex items-center gap-1"
              >
                <Users className="h-3.5 w-3.5" />
                <span>Manage team & invitations</span>
              </Link>
            ) : (
              <span className="text-xs text-muted-foreground">Organization members</span>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Account Security</CardDescription>
            <CardTitle className="text-lg font-bold flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              <span>{user?.isEmailVerified ? 'Verified' : 'Unverified'}</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Link
              href="/settings/security"
              className="text-xs text-primary hover:underline inline-flex items-center gap-1"
            >
              <Shield className="h-3.5 w-3.5" />
              <span>Sessions & security logs</span>
            </Link>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Workspace Administration</CardTitle>
            <CardDescription className="text-xs">
              Configure organization identity, role assignments, and programmatic access keys.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link href="/settings/profile">Profile Settings</Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href="/settings/security">Sessions & Password</Link>
            </Button>
            {hasPermission(Permissions.API_KEY_READ) && (
              <Button variant="outline" size="sm" asChild>
                <Link href="/settings/api-keys">
                  <KeyRound className="h-3.5 w-3.5 mr-1.5" />
                  API Keys
                </Link>
              </Button>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Upcoming Monitoring Engines</CardTitle>
            <CardDescription className="text-xs">
              Authentication and multi-tenant isolation are active. Monitoring workers and local agents activate in Phases 3–5.
            </CardDescription>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground space-y-1.5">
            <p>• Phase 3: Synthetic HTTP/S, SSL, DNS & TCP Monitoring</p>
            <p>• Phase 4: Cross-Platform Local Server Agents</p>
            <p>• Phase 5: Heartbeats, SNMP, Security Events & IoT Telemetry</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
