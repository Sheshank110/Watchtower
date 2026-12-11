'use client';

import * as React from 'react';
import { AdminShell } from '@/components/admin/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { apiRequestWithMeta } from '@/lib/api-client';

interface AdminPaymentItem {
  id: string;
  organizationName: string;
  provider: string;
  providerOrderId: string | null;
  amountCents: number;
  currency: string;
  status: string;
  createdAt: string;
}

export default function AdminPaymentsPage() {
  const [payments, setPayments] = React.useState<AdminPaymentItem[]>([]);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    void apiRequestWithMeta<AdminPaymentItem[]>('/admin/payments?page=1&limit=50')
      .then((res) => setPayments(res.data))
      .finally(() => setLoading(false));
  }, []);

  return (
    <AdminShell
      title="Platform Payments Ledger"
      description="Verified payment transactions across Stripe, Razorpay, and Sandbox gateways."
    >
      {loading ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <Card>
          <CardContent className="pt-4 space-y-2 text-xs">
            {payments.length === 0 ? (
              <p className="text-muted-foreground">No payments processed yet.</p>
            ) : (
              payments.map((p) => (
                <div key={p.id} className="border-b pb-2 flex items-center justify-between">
                  <div>
                    <span className="font-semibold">{p.organizationName}</span> •{' '}
                    ${(p.amountCents / 100).toFixed(2)} {p.currency} ({p.provider})
                  </div>
                  <Badge variant={p.status === 'SUCCEEDED' ? 'outline' : 'destructive'}>
                    {p.status}
                  </Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}
    </AdminShell>
  );
}
