'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  Bell,
  Clock,
  Globe,
  Radio,
  Server,
  Settings,
  Shield,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '../ui/badge';

interface NavItem {
  title: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  isActive?: boolean;
}

const navItems: NavItem[] = [
  {
    title: 'Overview',
    href: '/',
    icon: Activity,
    isActive: true,
  },
  {
    title: 'Synthetic Monitors',
    href: '/monitors',
    icon: Globe,
    badge: 'Phase 3',
  },
  {
    title: 'Server Agents',
    href: '/agents',
    icon: Server,
    badge: 'Phase 4',
  },
  {
    title: 'Cron Heartbeats',
    href: '/heartbeats',
    icon: Clock,
    badge: 'Phase 5',
  },
  {
    title: 'Incidents',
    href: '/incidents',
    icon: AlertTriangle,
    badge: 'Phase 3',
  },
  {
    title: 'Alert Policies',
    href: '/alerts',
    icon: Bell,
    badge: 'Phase 7',
  },
  {
    title: 'Security & Audit',
    href: '/security',
    icon: Shield,
    badge: 'Phase 5',
  },
  {
    title: 'Organization Settings',
    href: '/settings',
    icon: Settings,
  },
];

export function AppSidebar() {
  return (
    <aside className="w-64 border-r bg-card flex flex-col shrink-0 min-h-screen">
      {/* Brand Header */}
      <div className="h-16 px-6 border-b flex items-center gap-3">
        <div className="h-8 w-8 rounded-lg bg-primary flex items-center justify-center text-primary-foreground shadow-sm">
          <Radio className="h-5 w-5 animate-pulse" />
        </div>
        <div>
          <span className="font-bold tracking-tight text-base text-foreground block">
            WATCHTOWER
          </span>
          <span className="text-[10px] text-muted-foreground uppercase font-semibold tracking-wider block">
            Monitoring SaaS
          </span>
        </div>
      </div>

      {/* Organization Badge / Switcher */}
      <div className="px-4 py-3 border-b bg-muted/20">
        <div className="flex items-center justify-between">
          <div className="truncate">
            <p className="text-xs font-medium text-foreground truncate">
              Acme Production
            </p>
            <p className="text-[11px] text-muted-foreground">Admin Workspace</p>
          </div>
          <Badge variant="outline" className="text-[10px] px-1.5 py-0">
            PRO TIER
          </Badge>
        </div>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 px-3 py-4 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.title}
              href={item.href}
              className={cn(
                'flex items-center justify-between px-3 py-2 rounded-md text-sm font-medium transition-colors group',
                item.isActive
                  ? 'bg-primary/10 text-primary font-semibold'
                  : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
              )}
            >
              <div className="flex items-center gap-3">
                <Icon
                  className={cn(
                    'h-4 w-4 transition-colors',
                    item.isActive
                      ? 'text-primary'
                      : 'text-muted-foreground group-hover:text-foreground',
                  )}
                />
                <span>{item.title}</span>
              </div>
              {item.badge && (
                <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-mono">
                  {item.badge}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Footer Info */}
      <div className="p-4 border-t text-xs text-muted-foreground">
        <div className="flex items-center justify-between mb-1">
          <span>Engine Status</span>
          <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
            Phase 1 Ready
          </span>
        </div>
        <p className="text-[11px] text-muted-foreground/80">v0.1.0 Foundation</p>
      </div>
    </aside>
  );
}
