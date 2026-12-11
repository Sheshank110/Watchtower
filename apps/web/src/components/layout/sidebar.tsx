'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  AlertTriangle,
  AppWindow,
  BarChart3,
  Bell,
  Building2,
  Cpu,
  CreditCard,
  FileText,
  Globe,
  HeartPulse,
  KeyRound,
  LogOut,
  Network,
  Plug,
  Radio,
  Receipt,
  ScrollText,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  User,
  Users,
} from 'lucide-react';
import { Permissions, PermissionCode, PlatformRole } from '@watchtower/shared';
import { useAuth } from '@/contexts/auth-context';
import { cn } from '@/lib/utils';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';

interface NavItem {
  title: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  requiredPermission?: PermissionCode;
}

const monitoringItems: NavItem[] = [
  { title: 'Overview', href: '/dashboard', icon: Activity },
  { title: 'Websites & APIs', href: '/monitors', icon: Globe },
  { title: 'Servers & Agents', href: '/agents', icon: Server },
  { title: 'Applications', href: '/applications', icon: AppWindow },
  { title: 'Network & SNMP', href: '/network-devices', icon: Network },
  { title: 'IoT & Equipment', href: '/iot-devices', icon: Cpu },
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
];

const operationsItems: NavItem[] = [
  {
    title: 'Incident Center',
    href: '/incidents',
    icon: AlertTriangle,
    requiredPermission: Permissions.INCIDENT_READ,
  },
  { title: 'Alert Policies', href: '/alerts', icon: Bell },
  { title: 'Notifications', href: '/notifications', icon: Radio },
  { title: 'Analytics & Reports', href: '/reports', icon: BarChart3 },
  { title: 'Integrations', href: '/integrations', icon: Plug },
];

const accountItems: NavItem[] = [
  {
    title: 'Subscription',
    href: '/billing/subscription',
    icon: CreditCard,
    requiredPermission: Permissions.ORG_READ,
  },
  {
    title: 'Billing Portal',
    href: '/billing',
    icon: Receipt,
    requiredPermission: Permissions.BILLING_READ,
  },
  {
    title: 'Invoices',
    href: '/billing/invoices',
    icon: FileText,
    requiredPermission: Permissions.BILLING_READ,
  },
  { title: 'Organization', href: '/settings/organizations', icon: Building2 },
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
  { title: 'Profile', href: '/settings/profile', icon: User },
  { title: 'Security & Sessions', href: '/settings/security', icon: Shield },
];

const adminItems: NavItem[] = [
  { title: 'Admin Overview', href: '/admin', icon: ShieldCheck },
  { title: 'Organizations', href: '/admin/organizations', icon: Building2 },
  { title: 'Users', href: '/admin/users', icon: Users },
  { title: 'Subscriptions', href: '/admin/subscriptions', icon: CreditCard },
  { title: 'Payments', href: '/admin/payments', icon: Receipt },
  { title: 'Global Monitoring', href: '/admin/monitoring', icon: Activity },
  { title: 'Platform Health', href: '/admin/platform-health', icon: HeartPulse },
  { title: 'Admin Audit Logs', href: '/admin/audit-logs', icon: ScrollText },
];

const guestItems: NavItem[] = [{ title: 'Overview', href: '/', icon: Activity }];

export function AppSidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const {
    user,
    isAuthenticated,
    organizations,
    activeOrganization,
    setActiveOrganizationId,
    hasPermission,
    logout,
  } = useAuth();

  const isPlatformAdmin =
    Boolean(user?.platformRole) && user?.platformRole !== PlatformRole.USER;

  const handleLogout = async () => {
    await logout();
    router.push('/login');
  };

  const renderGroup = (title: string, items: NavItem[]) => {
    const visible = items.filter(
      (item) =>
        !item.requiredPermission || hasPermission(item.requiredPermission),
    );
    if (visible.length === 0) return null;

    return (
      <div className="space-y-1">
        <p className="px-3 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
          {title}
        </p>
        {visible.map((item) => {
          const Icon = item.icon;
          const isExact = pathname === item.href;
          const isChild =
            item.href !== '/dashboard' &&
            item.href !== '/admin' &&
            item.href !== '/billing' &&
            item.href !== '/' &&
            pathname.startsWith(`${item.href}/`);
          const isActive =
            isExact || isChild || (item.href === '/dashboard' && pathname === '/');

          return (
            <Link
              key={item.title}
              href={item.href}
              className={cn(
                'flex items-center gap-3 px-3 py-1.5 rounded-md text-sm font-medium transition-colors group',
                isActive
                  ? 'bg-primary/10 text-primary font-semibold'
                  : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
              )}
            >
              <Icon
                className={cn(
                  'h-4 w-4 transition-colors shrink-0',
                  isActive
                    ? 'text-primary'
                    : 'text-muted-foreground group-hover:text-foreground',
                )}
              />
              <span className="truncate">{item.title}</span>
            </Link>
          );
        })}
      </div>
    );
  };

  return (
    <aside className="w-64 border-r bg-card flex flex-col shrink-0 min-h-screen">
      <div className="h-16 px-6 border-b flex items-center gap-3">
        <Link href={isAuthenticated ? '/dashboard' : '/'} className="flex items-center gap-3">
          <div className="h-8 w-8 rounded-lg bg-primary flex items-center justify-center text-primary-foreground shadow-sm">
            <Radio className="h-5 w-5" />
          </div>
          <div>
            <span className="font-bold tracking-tight text-base text-foreground block">
              WATCHTOWER
            </span>
            <span className="text-[10px] text-muted-foreground uppercase font-semibold tracking-wider block">
              Infrastructure SaaS
            </span>
          </div>
        </Link>
      </div>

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
                className="w-full h-8 rounded-md border border-input bg-background px-2 text-xs font-medium text-foreground"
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
                Create workspace →
              </Link>
            </div>
          )
        ) : (
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-foreground">Guest Session</p>
            <Badge variant="outline" className="text-[10px] px-1.5 py-0">
              SAAS
            </Badge>
          </div>
        )}
      </div>

      <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto">
        {isAuthenticated ? (
          <>
            {renderGroup('Monitoring', monitoringItems)}
            {renderGroup('Operations', operationsItems)}
            {renderGroup('Account & Billing', accountItems)}
            {isPlatformAdmin && renderGroup('Platform Admin', adminItems)}
          </>
        ) : (
          renderGroup('Platform', guestItems)
        )}
      </nav>

      {isAuthenticated && (
        <div className="p-3 border-t">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void handleLogout()}
            className="w-full justify-start text-muted-foreground hover:text-destructive"
          >
            <LogOut className="h-4 w-4 mr-2" />
            Sign Out
          </Button>
        </div>
      )}
    </aside>
  );
}
