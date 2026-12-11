'use client';

import * as React from 'react';
import Link from 'next/link';
import { Bell, CheckCircle2, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { apiRequest } from '@/lib/api-client';
import { useWatchtowerRealtime } from '@/lib/realtime';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { ThemeToggle } from '../theme-toggle';

export function AppHeader() {
  const { user, activeOrganization, isAuthenticated } = useAuth();
  const [unreadCount, setUnreadCount] = React.useState(0);

  const loadUnread = React.useCallback(async () => {
    if (!isAuthenticated || !activeOrganization) {
      setUnreadCount(0);
      return;
    }
    try {
      const res = await apiRequest<{ unreadCount: number }>(
        `/organizations/${activeOrganization.id}/notifications?page=1&limit=1`,
        { organizationId: activeOrganization.id },
      );
      setUnreadCount(res.unreadCount ?? 0);
    } catch {
      // ignore background poll errors
    }
  }, [isAuthenticated, activeOrganization]);

  React.useEffect(() => {
    void loadUnread();
  }, [loadUnread]);

  const { connected } = useWatchtowerRealtime(activeOrganization?.id, (evt) => {
    if (evt.event === 'notification:created') {
      void loadUnread();
    }
  });

  const initials = React.useMemo(() => {
    if (!user?.fullName) return 'WT';
    return user.fullName
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('');
  }, [user]);

  return (
    <header className="h-16 border-b bg-card px-6 flex items-center justify-between shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        <h1 className="text-sm font-semibold text-foreground truncate">
          {activeOrganization ? activeOrganization.name : 'Infrastructure Overview'}
        </h1>
        <span className="text-muted-foreground/60">/</span>
        <Badge
          variant="outline"
          className="text-xs font-normal gap-1 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 shrink-0"
        >
          <CheckCircle2 className="h-3 w-3" />
          {connected ? 'Live Telemetry' : 'API Healthy'}
        </Badge>
      </div>

      <div className="flex items-center gap-3">
        <div className="hidden md:flex items-center gap-2 text-xs text-muted-foreground border-r pr-4">
          <ShieldCheck className="h-4 w-4 text-primary" />
          <span>Tenant Isolation Active</span>
        </div>

        {isAuthenticated && activeOrganization && (
          <Link
            href="/notifications"
            aria-label="In-app notifications"
            className="relative inline-flex items-center justify-center h-9 w-9 rounded-md border border-input bg-background hover:bg-muted transition-colors"
          >
            <Bell className="h-4 w-4 text-foreground" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 h-4 min-w-[16px] px-1 rounded-full bg-destructive text-destructive-foreground text-[10px] font-bold flex items-center justify-center">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </Link>
        )}

        <ThemeToggle />

        {isAuthenticated && user ? (
          <Link
            href="/settings/profile"
            className="flex items-center gap-2.5 pl-1 hover:opacity-85 transition-opacity"
          >
            <div className="hidden sm:block text-right">
              <p className="text-xs font-medium text-foreground leading-none">
                {user.fullName}
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {user.email}
              </p>
            </div>
            <div className="h-8 w-8 rounded-full bg-primary/20 text-primary border border-primary/30 flex items-center justify-center font-bold text-xs select-none">
              {initials}
            </div>
          </Link>
        ) : (
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" asChild>
              <Link href="/login">Sign In</Link>
            </Button>
            <Button size="sm" asChild>
              <Link href="/register">Get Started</Link>
            </Button>
          </div>
        )}
      </div>
    </header>
  );
}
