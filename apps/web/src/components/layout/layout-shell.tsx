'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Radio } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { AppHeader } from './header';
import { AppSidebar } from './sidebar';
import { ThemeToggle } from '../theme-toggle';
import { Skeleton } from '../ui/skeleton';

const AUTH_FLOW_ROUTES = new Set([
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/invitations/accept',
]);

export function LayoutShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { isAuthenticated, isLoading } = useAuth();

  const isAuthFlowRoute = AUTH_FLOW_ROUTES.has(pathname);
  const isProtectedRoute =
    pathname.startsWith('/dashboard') ||
    pathname.startsWith('/settings') ||
    pathname.startsWith('/monitors') ||
    pathname.startsWith('/incidents') ||
    pathname.startsWith('/agents') ||
    pathname.startsWith('/applications') ||
    pathname.startsWith('/network-devices') ||
    pathname.startsWith('/security-events') ||
    pathname.startsWith('/security-rules') ||
    pathname.startsWith('/iot-devices') ||
    pathname.startsWith('/integrations') ||
    pathname.startsWith('/alerts') ||
    pathname.startsWith('/notifications') ||
    pathname.startsWith('/reports') ||
    pathname.startsWith('/billing') ||
    pathname.startsWith('/admin');

  React.useEffect(() => {
    if (!isLoading && isProtectedRoute && !isAuthenticated) {
      router.replace(`/login?redirect=${encodeURIComponent(pathname)}`);
    }
  }, [isLoading, isProtectedRoute, isAuthenticated, pathname, router]);

  if (isAuthFlowRoute) {
    return (
      <div className="min-h-screen flex flex-col bg-background">
        <header className="h-16 px-6 flex items-center justify-between border-b bg-card/60">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-primary flex items-center justify-center text-primary-foreground shadow-sm">
              <Radio className="h-4 w-4" />
            </div>
            <span className="font-bold tracking-tight text-base text-foreground">
              WATCHTOWER
            </span>
          </Link>
          <ThemeToggle />
        </header>
        <main className="flex-1 flex items-center justify-center p-6">
          {children}
        </main>
      </div>
    );
  }

  if (isProtectedRoute && (isLoading || !isAuthenticated)) {
    return (
      <div className="flex min-h-screen">
        <div className="w-64 border-r bg-card p-6 space-y-4 hidden md:block">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-6 w-3/4" />
          <Skeleton className="h-6 w-2/3" />
          <Skeleton className="h-6 w-3/4" />
        </div>
        <div className="flex-1 p-8 space-y-6">
          <Skeleton className="h-12 w-1/3" />
          <Skeleton className="h-48 w-full" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen">
      <AppSidebar />
      <div className="flex-1 flex flex-col min-w-0">
        <AppHeader />
        <main className="flex-1 p-6 md:p-8 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
}
