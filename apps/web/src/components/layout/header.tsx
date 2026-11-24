'use client';

import * as React from 'react';
import { Bell, CheckCircle2, ShieldCheck } from 'lucide-react';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { ThemeToggle } from '../theme-toggle';

export function AppHeader() {
  return (
    <header className="h-16 border-b bg-card px-6 flex items-center justify-between shrink-0">
      <div className="flex items-center gap-3">
        <h1 className="text-sm font-semibold text-foreground">
          Infrastructure Overview
        </h1>
        <span className="text-muted-foreground/60">/</span>
        <Badge
          variant="outline"
          className="text-xs font-normal gap-1 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
        >
          <CheckCircle2 className="h-3 w-3" />
          API Healthy
        </Badge>
      </div>

      <div className="flex items-center gap-3">
        <div className="hidden md:flex items-center gap-2 text-xs text-muted-foreground border-r pr-4">
          <ShieldCheck className="h-4 w-4 text-primary" />
          <span>Tenant Isolation Active</span>
        </div>

        <Button variant="ghost" size="icon" className="h-9 w-9 text-muted-foreground">
          <Bell className="h-4 w-4" />
          <span className="sr-only">Notifications</span>
        </Button>

        <ThemeToggle />

        {/* User Avatar Placeholder */}
        <div className="h-8 w-8 rounded-full bg-primary/20 text-primary border border-primary/30 flex items-center justify-center font-bold text-xs select-none">
          SA
        </div>
      </div>
    </header>
  );
}
