'use client';

import * as React from 'react';
import Link from 'next/link';
import { CreditCard, FileText, Receipt, RefreshCw } from 'lucide-react';
import {
  InvoiceDto,
  PaymentDto,
  Permissions,
  SubscriptionDto,
} from '@watchtower/shared';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';

interface BillingOverviewResponse {
  subscription: SubscriptionDto;
  usage: {
    monitorsUsed: number;
    monitorsLimit: number;
    agentsUsed: number;
    agentsLimit: number;
    appsUsed: number;
    appsLimit: number;
  };
  billingProfile: {
    billingName: string;
    billingEmail: string;
    taxId: string | null;
    taxRatePercent: number;
    countryCode: string;
    addressLine: string | null;
  } | null;
  invoices: InvoiceDto[];
  payments: PaymentDto[];
}

export default function BillingPortalPage() {
  const { activeOrganization, hasPermission } = useAuth();
  const canManage = hasPermission(Permissions.BILLING_MANAGE);

  const [data, setData] = React.useState<BillingOverviewResponse | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [savedMsg, setSavedMsg] = React.useState<string | null>(null);

  const [billingName, setBillingName] = React.useState('');
  const [billingEmail, setBillingEmail] = React.useState('');
  const [taxId, setTaxId] = React.useState('');
  const [taxRatePercent, setTaxRatePercent] = React.useState('0');
  const [countryCode, setCountryCode] = React.useState('US');
  const [addressLine, setAddressLine] = React.useState('');

  const loadBilling = React.useCallback(async () => {
    if (!activeOrganization) return;
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiRequest<BillingOverviewResponse>(
        `/organizations/${activeOrganization.id}/billing`,
        { organizationId: activeOrganization.id },
      );
      setData(res);
      if (res.billingProfile) {
        setBillingName(res.billingProfile.billingName);
        setBillingEmail(res.billingProfile.billingEmail);
        setTaxId(res.billingProfile.taxId ?? '');
        setTaxRatePercent(String(res.billingProfile.taxRatePercent));
        setCountryCode(res.billingProfile.countryCode);
        setAddressLine(res.billingProfile.addressLine ?? '');
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load billing overview');
    } finally {
      setIsLoading(false);
    }
  }, [activeOrganization]);

  React.useEffect(() => {
    void loadBilling();
  }, [loadBilling]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrganization) return;
    setError(null);
    setSavedMsg(null);
    try {
      await apiRequest(`/organizations/${activeOrganization.id}/billing/profile`, {
        method: 'PATCH',
        organizationId: activeOrganization.id,
        body: JSON.stringify({
          billingName: billingName.trim(),
          billingEmail: billingEmail.trim(),
          taxId: taxId.trim() || null,
          taxRatePercent: Number(taxRatePercent) || 0,
          countryCode: countryCode.trim().toUpperCase(),
          addressLine: addressLine.trim() || null,
        }),
      });
      setSavedMsg('Billing & tax details updated.');
      await loadBilling();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to save billing profile');
    }
  };

  if (isLoading) return <Skeleton className="h-56 w-full" />;

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Receipt className="h-6 w-6 text-primary" /> Billing &amp; Tax Portal
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Manage subscription tier, configurable tax/VAT details, payment history, and downloadable invoices.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadBilling()}>
            <RefreshCw className="h-4 w-4 mr-1.5" /> Refresh
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href="/billing/invoices">
              <FileText className="h-4 w-4 mr-1.5" /> Invoices
            </Link>
          </Button>
          <Button size="sm" asChild>
            <Link href="/billing/subscription">
              <CreditCard className="h-4 w-4 mr-1.5" /> Manage Plan
            </Link>
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}
      {savedMsg && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
          {savedMsg}
        </div>
      )}

      {data && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Active Subscription</CardTitle>
              <CardDescription>{data.subscription.plan.name}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              <div className="flex items-center gap-2">
                <Badge>{data.subscription.plan.tier}</Badge>
                <Badge variant="outline">{data.subscription.status}</Badge>
              </div>
              <p className="text-muted-foreground">
                Renewal: {new Date(data.subscription.currentPeriodEnd).toLocaleDateString()}
              </p>
              <p className="text-muted-foreground font-mono">
                Monitors: {data.usage.monitorsUsed}/{data.usage.monitorsLimit} • Agents:{' '}
                {data.usage.agentsUsed}/{data.usage.agentsLimit}
              </p>
            </CardContent>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="text-base">Billing &amp; Configurable Tax Profile</CardTitle>
              <CardDescription>
                Applied when generating verified invoices after confirmed payment settlement.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveProfile} className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="bp-name">Legal Billing Name</Label>
                  <Input id="bp-name" required value={billingName} onChange={(e) => setBillingName(e.target.value)} disabled={!canManage} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="bp-email">Billing Email</Label>
                  <Input id="bp-email" type="email" required value={billingEmail} onChange={(e) => setBillingEmail(e.target.value)} disabled={!canManage} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="bp-taxid">Tax / VAT / GST ID</Label>
                  <Input id="bp-taxid" value={taxId} onChange={(e) => setTaxId(e.target.value)} disabled={!canManage} />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="bp-rate">Tax Rate (%)</Label>
                    <Input id="bp-rate" type="number" step="0.1" min={0} max={50} value={taxRatePercent} onChange={(e) => setTaxRatePercent(e.target.value)} disabled={!canManage} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="bp-country">Country</Label>
                    <Input id="bp-country" value={countryCode} onChange={(e) => setCountryCode(e.target.value)} disabled={!canManage} />
                  </div>
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="bp-addr">Billing Address</Label>
                  <Input id="bp-addr" value={addressLine} onChange={(e) => setAddressLine(e.target.value)} disabled={!canManage} />
                </div>
                {canManage && (
                  <div className="sm:col-span-2">
                    <Button type="submit" size="sm">Save Billing Details</Button>
                  </div>
                )}
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
