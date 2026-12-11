'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { PlatformRole } from '@watchtower/shared';
import { useAuth } from '@/contexts/auth-context';
import { cn } from '@/lib/utils';
import { Badge } from '../ui/badge';
import { Card, CardContent } from '../ui/card';

const ADMIN_TABS = [
  { label: 'Overview', href: '/admin' },
  { label: 'Organizations', href: '/admin/organizations' },
  { label: 'Users', href: '/admin/users' },
  { label: 'Subscriptions', href: '/admin/subscriptions' },
  { label: 'Payments', href: '/admin/payments' },
  { label: 'Monitoring', href: '/admin/monitoring' },
  { label: 'Platform Health', href: '/admin/platform-health' },
  { label: 'Audit Logs', href: '/admin/audit-logs' },
];

export function AdminShell({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const { user } = useAuth();
  const isAdmin =
    Boolean(user?.platformRole) && user?.platformRole !== PlatformRole.USER;

  if (!isAdmin) {
    return (
      <Card className="max-w-xl mx-auto mt-10 border-destructive/40">
        <CardContent className="py-10 text-center space-y-3">
          <ShieldAlert className="h-10 w-10 text-destructive mx-auto" />
          <h1 className="text-lg font-bold">Platform Administrator Access Required</h1>
          <p className="text-sm text-muted-foreground">
            Customer organization owners do not automatically inherit platform administration permissions.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <div className="space-y-2">
        <div className="flex items-center gap-2.5 flex-wrap">
          <ShieldCheck className="h-6 w-6 text-primary" />
          <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
          <Badge variant="outline" className="font-mono text-xs">
            {user?.platformRole}
          </Badge>
        </div>
        <p className="text-sm text-muted-foreground">{description}</p>
        <div className="flex gap-1.5 flex-wrap pt-2 border-b pb-3">
          {ADMIN_TABS.map((tab) => (
            <Link
              key={tab.href}
              href={tab.href}
              className={cn(
                'px-3 py-1.5 rounded-md text-xs font-medium transition-colors',
                pathname === tab.href
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted/60 text-muted-foreground hover:text-foreground',
              )}
            >
              {tab.label}
            </Link>
          ))}
        </div>
      </div>
      {children}
    </div>
  );
}
