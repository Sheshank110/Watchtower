'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Building2, Eye, EyeOff, Lock, Mail, User } from 'lucide-react';
import { AuthSessionResponseDto } from '@watchtower/shared';
import { registerSchema } from '@watchtower/validators';
import { PasswordStrengthMeter } from '@/components/auth/password-strength-meter';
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

function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setSessionData } = useAuth();

  const [fullName, setFullName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [organizationName, setOrganizationName] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [showPassword, setShowPassword] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  const redirectPath = searchParams.get('redirect') || '/dashboard';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const payload = {
      fullName,
      email,
      password,
      ...(organizationName.trim() ? { organizationName: organizationName.trim() } : {}),
    };

    const parsed = registerSchema.safeParse(payload);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || 'Please review the highlighted fields.');
      return;
    }

    setIsSubmitting(true);
    try {
      const data = await apiRequest<AuthSessionResponseDto>('/auth/register', {
        method: 'POST',
        body: parsed.data,
      });
      setSessionData(data);
      router.push(redirectPath.startsWith('/') ? redirectPath : '/dashboard');
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError('Unable to complete registration.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Card className="w-full max-w-md shadow-lg border">
      <CardHeader className="space-y-1">
        <CardTitle className="text-xl font-bold">Create your Watchtower account</CardTitle>
        <CardDescription className="text-xs">
          Set up your personal account and launch your first monitoring organization.
        </CardDescription>
      </CardHeader>

      <form onSubmit={(e) => void handleSubmit(e)}>
        <CardContent className="space-y-4">
          {error && (
            <div
              role="alert"
              className="p-3 rounded-md bg-destructive/10 border border-destructive/30 text-destructive text-xs font-medium"
            >
              {error}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="register-name">Full Name</Label>
            <div className="relative">
              <User className="h-4 w-4 text-muted-foreground absolute left-3 top-2.5" />
              <Input
                id="register-name"
                type="text"
                autoComplete="name"
                required
                placeholder="Jane Doe"
                className="pl-9"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="register-email">Work Email</Label>
            <div className="relative">
              <Mail className="h-4 w-4 text-muted-foreground absolute left-3 top-2.5" />
              <Input
                id="register-email"
                type="email"
                autoComplete="email"
                required
                placeholder="jane@acme.io"
                className="pl-9"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="register-org">
              Organization Name <span className="text-muted-foreground font-normal">(Optional)</span>
            </Label>
            <div className="relative">
              <Building2 className="h-4 w-4 text-muted-foreground absolute left-3 top-2.5" />
              <Input
                id="register-org"
                type="text"
                placeholder="Acme Infrastructure"
                className="pl-9"
                value={organizationName}
                onChange={(e) => setOrganizationName(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="register-password">Password</Label>
            <div className="relative">
              <Lock className="h-4 w-4 text-muted-foreground absolute left-3 top-2.5" />
              <Input
                id="register-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                placeholder="Create a strong password"
                className="pl-9 pr-9"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
            <PasswordStrengthMeter password={password} />
          </div>
        </CardContent>

        <CardFooter className="flex flex-col space-y-4">
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? 'Creating Account...' : 'Create Account'}
          </Button>
          <p className="text-xs text-center text-muted-foreground">
            Already have an account?{' '}
            <Link href="/login" className="text-primary font-medium hover:underline">
              Sign in
            </Link>
          </p>
        </CardFooter>
      </form>
    </Card>
  );
}

export default function RegisterPage() {
  return (
    <React.Suspense fallback={<div className="text-sm text-muted-foreground">Loading...</div>}>
      <RegisterForm />
    </React.Suspense>
  );
}
