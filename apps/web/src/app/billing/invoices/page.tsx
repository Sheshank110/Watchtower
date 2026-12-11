'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft, Download, FileText, RefreshCw } from 'lucide-react';
import { InvoiceDto, PaymentDto } from '@watchtower/shared';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

export default function InvoicesPage() {
  const { activeOrganization } = useAuth();
  const [invoices, setInvoices] = React.useState<InvoiceDto[]>([]);
  const [payments, setPayments] = React.useState<PaymentDto[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const loadData = React.useCallback(async () => {
    if (!activeOrganization) return;
    setIsLoading(true);
    setError(null);
    try {
      const [inv, pay] = await Promise.all([
        apiRequest<InvoiceDto[]>(`/organizations/${activeOrganization.id}/invoices`, {
          organizationId: activeOrganization.id,
        }),
        apiRequest<PaymentDto[]>(`/organizations/${activeOrganization.id}/payments`, {
          organizationId: activeOrganization.id,
        }),
      ]);
      setInvoices(inv);
      setPayments(pay);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load invoices');
    } finally {
      setIsLoading(false);
    }
  }, [activeOrganization]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleDownload = async (invoiceId: string, invoiceNumber: string) => {
    if (!activeOrganization) return;
    const res = await fetch(
      `${API_BASE_URL}/organizations/${activeOrganization.id}/invoices/${invoiceId}/download`,
      {
        credentials: 'include',
        headers: { 'X-Organization-Id': activeOrganization.id },
      },
    );
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${invoiceNumber}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (isLoading) return <Skeleton className="h-48 w-full" />;

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-1">
          <Link href="/billing" className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Billing Portal
          </Link>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <FileText className="h-6 w-6 text-primary" /> Invoices &amp; Payment History
          </h1>
        </div>
        <Button variant="outline" size="sm" onClick={() => void loadData()}>
          <RefreshCw className="h-4 w-4 mr-1.5" /> Refresh
        </Button>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Verified Invoices ({invoices.length})</CardTitle>
            <CardDescription>Issued strictly upon verified payment confirmation.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            {invoices.length === 0 ? (
              <p className="text-muted-foreground">No invoices generated yet.</p>
            ) : (
              invoices.map((inv) => (
                <div key={inv.id} className="border rounded p-3 flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold">{inv.invoiceNumber}</span>
                      <Badge variant={inv.status === 'PAID' ? 'outline' : 'secondary'}>
                        {inv.status}
                      </Badge>
                    </div>
                    <p className="text-muted-foreground mt-1">
                      Total: ${(inv.totalCents / 100).toFixed(2)} {inv.currency} (Tax {inv.taxRatePercent}%)
                    </p>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => void handleDownload(inv.id, inv.invoiceNumber)}>
                    <Download className="h-3.5 w-3.5 mr-1" /> PDF
                  </Button>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Payment Transactions ({payments.length})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {payments.length === 0 ? (
              <p className="text-muted-foreground">No payment attempts recorded yet.</p>
            ) : (
              payments.map((p) => (
                <div key={p.id} className="border rounded p-3 flex items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold">
                      ${(p.amountCents / 100).toFixed(2)} {p.currency} • {p.provider}
                    </p>
                    <p className="font-mono text-muted-foreground mt-0.5">
                      Order: {p.providerOrderId || 'N/A'}
                    </p>
                  </div>
                  <Badge variant={p.status === 'SUCCEEDED' ? 'outline' : 'destructive'}>
                    {p.status}
                  </Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
