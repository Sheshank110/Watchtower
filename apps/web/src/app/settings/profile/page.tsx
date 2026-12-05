'use client';

import * as React from 'react';
import { CheckCircle2, Mail, User } from 'lucide-react';
import { updateProfileSchema } from '@watchtower/validators';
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

export default function ProfileSettingsPage() {
  const { user, refreshProfile } = useAuth();
  const [fullName, setFullName] = React.useState(user?.fullName ?? '');
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);
  const [isSaving, setIsSaving] = React.useState(false);
  const [resendMsg, setResendMsg] = React.useState<string | null>(null);
  const [isResending, setIsResending] = React.useState(false);

  React.useEffect(() => {
    if (user?.fullName) {
      setFullName(user.fullName);
    }
  }, [user?.fullName]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const parsed = updateProfileSchema.safeParse({ fullName });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || 'Invalid profile data.');
      return;
    }

    setIsSaving(true);
    try {
      await apiRequest('/users/me', {
        method: 'PATCH',
        body: parsed.data,
      });
      await refreshProfile();
      setSuccess('Profile updated successfully.');
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to update profile.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleResendVerification = async () => {
    if (!user) return;
    setIsResending(true);
    setResendMsg(null);
    try {
      const res = await apiRequest<{ message: string }>('/auth/resend-verification', {
        method: 'POST',
        body: { email: user.email },
      });
      setResendMsg(res.message);
    } catch (err) {
      setResendMsg(
        err instanceof ApiClientError ? err.message : 'Unable to resend email.',
      );
    } finally {
      setIsResending(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight">Profile Settings</h2>
        <p className="text-xs text-muted-foreground">
          Manage your personal Watchtower identity and email verification status.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <User className="h-4 w-4 text-primary" />
            <span>Personal Details</span>
          </CardTitle>
          <CardDescription className="text-xs">
            Update how your name appears to members of your organizations.
          </CardDescription>
        </CardHeader>

        <form onSubmit={(e) => void handleSave(e)}>
          <CardContent className="space-y-4">
            {error && (
              <div className="p-3 rounded-md bg-destructive/10 border border-destructive/30 text-destructive text-xs">
                {error}
              </div>
            )}
            {success && (
              <div className="p-3 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 text-xs flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{success}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="profile-name">Full Name</Label>
              <Input
                id="profile-name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label>Email Address</Label>
              <div className="flex items-center gap-2">
                <Input value={user?.email ?? ''} disabled className="bg-muted/40" />
                <Badge variant={user?.isEmailVerified ? 'success' : 'warning'}>
                  {user?.isEmailVerified ? 'Verified' : 'Unverified'}
                </Badge>
              </div>
            </div>

            {user && !user.isEmailVerified && (
              <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-t">
                <p className="text-xs text-muted-foreground">
                  {resendMsg || 'Your email address is not verified yet.'}
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void handleResendVerification()}
                  disabled={isResending}
                >
                  <Mail className="h-3.5 w-3.5 mr-1.5" />
                  {isResending ? 'Sending...' : 'Resend Verification'}
                </Button>
              </div>
            )}
          </CardContent>

          <CardFooter className="border-t pt-4">
            <Button type="submit" size="sm" disabled={isSaving}>
              {isSaving ? 'Saving...' : 'Save Profile'}
            </Button>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
}
