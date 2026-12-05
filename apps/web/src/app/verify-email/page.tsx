'use client';

import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AlertCircle, CheckCircle2, Loader2, Mail } from 'lucide-react';
import { resendVerificationSchema } from '@watchtower/validators';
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

function VerifyEmailContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token');
  const { refreshProfile, isAuthenticated } = useAuth();

  const [status, setStatus] = React.useState<'idle' | 'verifying' | 'verified' | 'error'>(
    token ? 'verifying' : 'idle',
  );
  const [message, setMessage] = React.useState<string | null>(null);
  const [resendEmail, setResendEmail] = React.useState('');
  const [resendNotice, setResendNotice] = React.useState<string | null>(null);
  const [isResending, setIsResending] = React.useState(false);

  React.useEffect(() => {
    if (!token) return;
    let cancelled = false;

    async function verify() {
      setStatus('verifying');
      try {
        await apiRequest('/auth/verify-email', {
          method: 'POST',
          body: { token },
        });
        if (!cancelled) {
          setStatus('verified');
          setMessage('Your email address has been verified successfully.');
          await refreshProfile();
        }
      } catch (err) {
        if (!cancelled) {
          setStatus('error');
          setMessage(
            err instanceof ApiClientError
              ? err.message
              : 'Verification link is invalid or expired.',
          );
        }
      }
    }

    void verify();
    return () => {
      cancelled = true;
    };
  }, [token, refreshProfile]);

  const handleResend = async (e: React.FormEvent) => {
    e.preventDefault();
    setResendNotice(null);

    const parsed = resendVerificationSchema.safeParse({ email: resendEmail });
    if (!parsed.success) {
      setResendNotice(parsed.error.issues[0]?.message || 'Invalid email address.');
      return;
    }

    setIsResending(true);
    try {
      const res = await apiRequest<{ message: string }>('/auth/resend-verification', {
        method: 'POST',
        body: parsed.data,
      });
      setResendNotice(res.message);
    } catch (err) {
      setResendNotice(
        err instanceof ApiClientError ? err.message : 'Could not resend verification email.',
      );
    } finally {
      setIsResending(false);
    }
  };

  return (
    <Card className="w-full max-w-md shadow-lg border">
      <CardHeader>
        <CardTitle className="text-xl font-bold">Email Verification</CardTitle>
        <CardDescription className="text-xs">
          Confirm your email address to secure your Watchtower account.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {status === 'verifying' && (
          <div className="flex items-center gap-3 p-4 rounded-md bg-muted text-sm">
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
            <span>Verifying your email token...</span>
          </div>
        )}

        {status === 'verified' && (
          <div className="flex items-start gap-3 p-4 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 text-xs">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{message}</span>
          </div>
        )}

        {status === 'error' && (
          <div className="flex items-start gap-3 p-4 rounded-md bg-destructive/10 border border-destructive/30 text-destructive text-xs">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{message}</span>
          </div>
        )}

        {(status === 'idle' || status === 'error') && (
          <form onSubmit={(e) => void handleResend(e)} className="space-y-3 pt-2 border-t">
            <Label htmlFor="resend-email">Need a new verification link?</Label>
            <div className="relative">
              <Mail className="h-4 w-4 text-muted-foreground absolute left-3 top-2.5" />
              <Input
                id="resend-email"
                type="email"
                required
                placeholder="you@company.com"
                className="pl-9"
                value={resendEmail}
                onChange={(e) => setResendEmail(e.target.value)}
              />
            </div>
            {resendNotice && (
              <p className="text-xs text-muted-foreground">{resendNotice}</p>
            )}
            <Button type="submit" variant="outline" className="w-full" disabled={isResending}>
              {isResending ? 'Sending...' : 'Resend Verification Email'}
            </Button>
          </form>
        )}
      </CardContent>

      <CardFooter className="flex justify-center">
        <Button asChild size="sm" variant={status === 'verified' ? 'default' : 'ghost'}>
          <Link href={isAuthenticated ? '/dashboard' : '/login'}>
            {isAuthenticated ? 'Continue to Workspace' : 'Go to Sign In'}
          </Link>
        </Button>
      </CardFooter>
    </Card>
  );
}

export default function VerifyEmailPage() {
  return (
    <React.Suspense fallback={<div className="text-sm text-muted-foreground">Loading...</div>}>
      <VerifyEmailContent />
    </React.Suspense>
  );
}
