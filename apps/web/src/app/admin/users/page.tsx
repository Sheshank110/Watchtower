'use client';

import * as React from 'react';
import { AdminShell } from '@/components/admin/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiClientError, apiRequestWithMeta } from '@/lib/api-client';

interface AdminUserItem {
  id: string;
  email: string;
  fullName: string;
  platformRole: string;
  isEmailVerified: boolean;
  isActive: boolean;
  organizationCount: number;
  createdAt: string;
}

export default function AdminUsersPage() {
  const [users, setUsers] = React.useState<AdminUserItem[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    void apiRequestWithMeta<AdminUserItem[]>('/admin/users?page=1&limit=50')
      .then((res) => setUsers(res.data))
      .catch((err) =>
        setError(err instanceof ApiClientError ? err.message : 'Failed to load users'),
      )
      .finally(() => setIsLoading(false));
  }, []);

  return (
    <AdminShell
      title="Platform Users"
      description="Registered platform identities and platform-level role separation (secrets redacted)."
    >
      {error && (
        <div className="rounded border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </div>
      )}
      {isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <Card>
          <CardContent className="pt-4 space-y-2 text-xs">
            {users.map((u) => (
              <div key={u.id} className="border-b pb-2 flex items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-sm">{u.fullName}</span>{' '}
                  <span className="text-muted-foreground">({u.email})</span>
                  <p className="text-muted-foreground">
                    Organizations: {u.organizationCount} • Verified: {u.isEmailVerified ? 'Yes' : 'No'}
                  </p>
                </div>
                <Badge variant={u.platformRole === 'USER' ? 'outline' : 'default'}>
                  {u.platformRole}
                </Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </AdminShell>
  );
}
