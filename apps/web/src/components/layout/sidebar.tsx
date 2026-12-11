'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  AlertTriangle,
  AppWindow,
  Bell,
  Building2,
  Cpu,
  Globe,
  KeyRound,
  LogOut,
  Network,
  Plug,
  Radio,
  Server,
  Shield,
  ShieldAlert,
  Sliders,
  User,
  Users,
} from 'lucide-react';
import { Permissions, PermissionCode } from '@watchtower/shared';
import { useAuth } from '@/contexts/auth-context';
import { cn } from '@/lib/utils';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';

interface NavItem {
  title: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  requiredPermission?: PermissionCode;
}

const monitoringItems: NavItem[] = [
  {
    title: 'Overview',
    href: '/dashboard',
    icon: Activity,
  },
  {
    title: 'Synthetic Monitors',
    href: '/monitors',
    icon: Globe,
  },
  {
    title: 'Server Agents',
    href: '/agents',
    icon: Server,
  },
  {
    title: 'Applications & Jobs',
    href: '/applications',
    icon: AppWindow,
  },
  {
    title: 'Network & SNMP',
    href: '/network-devices',
    icon: Network,
  },
  {
    title: 'IoT & Equipment',
    href: '/iot-devices',
    icon: Cpu,
  },
  {
    title: 'Security Events',
    href: '/security-events',
    icon: ShieldAlert,
    requiredPermission: Permissions.AUDIT_READ,
  },
  {
    title: 'Detection Rules',
    href: '/security-rules',
    icon: Sliders,
    requiredPermission: Permissions.AUDIT_READ,
  },
  {
    title: 'Integrations',
    href: '/integrations',
    icon: Plug,
  },
  {
    title: 'Incidents',
    href: '/incidents',
    icon: AlertTriangle,
  },
  {
    title: 'Alert Policies',
    href: '/alerts',
    icon: Bell,
    badge: 'Phase 7',
  },
];

const settingsItems: NavItem[] = [
  {
    title: 'Profile',
    href: '/settings/profile',
    icon: User,
  },
  {
    title: 'Security & Sessions',
    href: '/settings/security',
    icon: Shield,
  },
  {
    title: 'Organizations',
    href: '/settings/organizations',
    icon: Building2,
  },
  {
    title: 'Team & Invitations',
    href: '/settings/team',
    icon: Users,
    requiredPermission: Permissions.MEMBER_READ,
  },
  {
    title: 'API Keys',
    href: '/settings/api-keys',
    icon: KeyRound,
    requiredPermission: Permissions.API_KEY_READ,
  },
];

const guestItems: NavItem[] = [{ title: 'Overview', href: '/', icon: Activity }];

export function AppSidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const {
    isAuthenticated,
    organizations,
    activeOrganization,
    setActiveOrganizationId,
    hasPermission,
    logout,
  } = useAuth();

  const handleLogout = async () => {
    await logout();
    router.push('/login');
  };

  const visiblePlatformItems = isAuthenticated ? monitoringItems : guestItems;

  return (
    <aside className="w-64 border-r bg-card flex flex-col shrink-0 min-h-screen">
      {/* Brand Header */}
      <div className="h-16 px-6 border-b flex items-center gap-3">
        <Link href={isAuthenticated ? '/dashboard' : '/'} className="flex items-center gap-3">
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
        </Link>
      </div>

      {/* Organization Switcher */}
      <div className="px-4 py-3 border-b bg-muted/20">
        {isAuthenticated ? (
          organizations.length > 0 && activeOrganization ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="org-switcher"
                  className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"
                >
                  Workspace
                </label>
                <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                  {activeOrganization.role}
                </Badge>
              </div>
              <select
                id="org-switcher"
                aria-label="Switch active organization"
                value={activeOrganization.id}
                onChange={(e) => setActiveOrganizationId(e.target.value)}
                className="w-full h-8 rounded-md border border-input bg-background px-2 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {organizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name} ({org.role})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-foreground">No Organization</p>
              <Link
                href="/settings/organizations"
                className="text-[11px] text-primary hover:underline block"
              >
                Create your first organization →
              </Link>
            </div>
          )
        ) : (
          <div className="flex items-center justify-between">
            <div className="truncate">
              <p className="text-xs font-medium text-foreground truncate">
                Platform Preview
              </p>
              <p className="text-[11px] text-muted-foreground">Guest Session</p>
            </div>
            <Badge variant="outline" className="text-[10px] px-1.5 py-0">
              FOUNDATION
            </Badge>
          </div>
        )}
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto">
        <div className="space-y-1">
          <p className="px-3 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
            Platform
          </p>
          {visiblePlatformItems
            .filter(
              (item) =>
                !item.requiredPermission ||
                hasPermission(item.requiredPermission),
            )
            .map((item) => {
            const Icon = item.icon;
            const isActive =
              pathname === item.href ||
              (item.href !== '/dashboard' &&
                item.href !== '/' &&
                pathname.startsWith(`${item.href}/`)) ||
              (item.href === '/dashboard' && pathname === '/');
            return (
              <Link
                key={item.title}
                href={item.href}
                className={cn(
                  'flex items-center justify-between px-3 py-2 rounded-md text-sm font-medium transition-colors group',
                  isActive
                    ? 'bg-primary/10 text-primary font-semibold'
                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                )}
              >
                <div className="flex items-center gap-3">
                  <Icon
                    className={cn(
                      'h-4 w-4 transition-colors',
                      isActive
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
        </div>

        {isAuthenticated && (
          <div className="space-y-1">
            <p className="px-3 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
              Account & Workspace
            </p>
            {settingsItems
              .filter(
                (item) =>
                  !item.requiredPermission ||
                  hasPermission(item.requiredPermission),
              )
              .map((item) => {
                const Icon = item.icon;
                const isActive = pathname === item.href;
                return (
                  <Link
                    key={item.title}
                    href={item.href}
                    className={cn(
                      'flex items-center justify-between px-3 py-2 rounded-md text-sm font-medium transition-colors group',
                      isActive
                        ? 'bg-primary/10 text-primary font-semibold'
                        : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <Icon
                        className={cn(
                          'h-4 w-4 transition-colors',
                          isActive
                            ? 'text-primary'
                            : 'text-muted-foreground group-hover:text-foreground',
                        )}
                      />
                      <span>{item.title}</span>
                    </div>
                  </Link>
                );
              })}
          </div>
        )}
      </nav>

      {/* Footer Info */}
      <div className="p-4 border-t text-xs text-muted-foreground space-y-3">
        {isAuthenticated && (
          <Button
            variant="outline"
            size="sm"
            className="w-full justify-start gap-2 text-muted-foreground hover:text-destructive"
            onClick={() => void handleLogout()}
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </Button>
        )}
        <div>
          <div className="flex items-center justify-between mb-1">
            <span>Engine Status</span>
            <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Phase 2 Active
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground/80">
            v0.2.0 Auth & Multi-Tenancy
          </p>
        </div>
      </div>
    </aside>
  );
}
