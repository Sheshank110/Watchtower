'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, CheckCircle2, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest } from '@/lib/api-client';

function AcceptInvitationContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get('token');
  const { isAuthenticated, isLoading, user, refreshProfile, setActiveOrganizationId } =
    useAuth();

  const [error, setError] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);
  const [isProcessing, setIsProcessing] = React.useState(false);

  const handleAction = async (action: 'accept' | 'reject') => {
    if (!token) {
      setError('Missing invitation token in URL.');
      return;
    }

    setError(null);
    setIsProcessing(true);
    try {
      const res = await apiRequest<{
        accepted?: boolean;
        rejected?: boolean;
        organizationId?: string;
        organizationName?: string;
      }>(`/invitations/${action}`, {
        method: 'POST',
        body: { token },
      });

      await refreshProfile();
      if (action === 'accept' && res.organizationId) {
        setActiveOrganizationId(res.organizationId);
        setSuccessMsg(`You joined ${res.organizationName || 'the organization'}. Redirecting...`);
        setTimeout(() => {
          router.push('/dashboard');
        }, 1200);
      } else {
        setSuccessMsg('Invitation declined.');
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to process invitation.',
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const redirectBack = `/invitations/accept${token ? `?token=${encodeURIComponent(token)}` : ''}`;

  return (
    <Card className="w-full max-w-md shadow-lg border">
      <CardHeader>
        <div className="h-10 w-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center mb-2">
          <Users className="h-5 w-5" />
        </div>
        <CardTitle className="text-xl font-bold">Organization Invitation</CardTitle>
        <CardDescription className="text-xs">
          Review and respond to your Watchtower team invitation.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {!token && (
          <div className="p-3 rounded-md bg-destructive/10 border border-destructive/30 text-destructive text-xs flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>No invitation token was found in the URL.</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="p-3 rounded-md bg-destructive/10 border border-destructive/30 text-destructive text-xs"
          >
            {error}
          </div>
        )}

        {successMsg && (
          <div className="p-3 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 text-xs flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {!isLoading && !isAuthenticated && token && (
          <div className="space-y-3 text-xs text-muted-foreground">
            <p>
              Please sign in or register using the email address that received this invitation before accepting.
            </p>
            <div className="flex gap-2">
              <Button asChild className="flex-1" size="sm">
                <Link href={`/login?redirect=${encodeURIComponent(redirectBack)}`}>
                  Sign In
                </Link>
              </Button>
              <Button asChild variant="outline" className="flex-1" size="sm">
                <Link href={`/register?redirect=${encodeURIComponent(redirectBack)}`}>
                  Create Account
                </Link>
              </Button>
            </div>
          </div>
        )}

        {!isLoading && isAuthenticated && user && (
          <p className="text-xs text-muted-foreground">
            Signed in as <strong className="text-foreground">{user.email}</strong>.
          </p>
        )}
      </CardContent>

      {!isLoading && isAuthenticated && token && !successMsg && (
        <CardFooter className="flex gap-3">
          <Button
            className="flex-1"
            onClick={() => void handleAction('accept')}
            disabled={isProcessing}
          >
            {isProcessing ? 'Processing...' : 'Accept Invitation'}
          </Button>
          <Button
            variant="outline"
            className="flex-1"
            onClick={() => void handleAction('reject')}
            disabled={isProcessing}
          >
            Decline
          </Button>
        </CardFooter>
      )}
    </Card>
  );
}

export default function AcceptInvitationPage() {
  return (
    <React.Suspense fallback={<div className="text-sm text-muted-foreground">Loading...</div>}>
      <AcceptInvitationContent />
    </React.Suspense>
  );
}
