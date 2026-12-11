'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft, Check, CreditCard, RefreshCw } from 'lucide-react';
import {
  BillingInterval,
  PaymentProvider,
  Permissions,
  PlanDto,
  SubscriptionDto,
  SubscriptionTier,
} from '@watchtower/shared';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Skeleton } from '@/components/ui/skeleton';

interface SubscriptionViewResponse {
  subscription: SubscriptionDto;
  usage: {
    monitorsUsed: number;
    monitorsLimit: number;
    agentsUsed: number;
    agentsLimit: number;
    appsUsed: number;
    appsLimit: number;
    networkDevicesUsed: number;
    networkDevicesLimit: number;
  };
}

export default function SubscriptionPage() {
  const { activeOrganization, hasPermission } = useAuth();
  const canManage = hasPermission(Permissions.BILLING_MANAGE);

  const [plans, setPlans] = React.useState<PlanDto[]>([]);
  const [subView, setSubView] = React.useState<SubscriptionViewResponse | null>(null);
  const [interval, setInterval] = React.useState<BillingInterval>(BillingInterval.MONTHLY);
  const [isLoading, setIsLoading] = React.useState(true);
  const [busyTier, setBusyTier] = React.useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const loadData = React.useCallback(async () => {
    if (!activeOrganization) return;
    setIsLoading(true);
    setError(null);
    try {
      const [p, s] = await Promise.all([
        apiRequest<PlanDto[]>('/plans'),
        apiRequest<SubscriptionViewResponse>(
          `/organizations/${activeOrganization.id}/subscription`,
          { organizationId: activeOrganization.id },
        ),
      ]);
      setPlans(p);
      setSubView(s);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load plans');
    } finally {
      setIsLoading(false);
    }
  }, [activeOrganization]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCheckout = async (tier: SubscriptionTier) => {
    if (!activeOrganization) return;
    setBusyTier(tier);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(
        `/organizations/${activeOrganization.id}/subscription/checkout`,
        {
          method: 'POST',
          organizationId: activeOrganization.id,
          body: JSON.stringify({
            tier,
            billingInterval: interval,
            provider: PaymentProvider.SANDBOX,
            simulateOutcome: tier === SubscriptionTier.FREE ? undefined : 'SUCCEED',
          }),
        },
      );
      setNotice(`Subscription updated to ${tier} (${interval}) via verified sandbox test checkout.`);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Checkout failed');
    } finally {
      setBusyTier(null);
    }
  };

  const handleCancel = async () => {
    if (!activeOrganization) return;
    setCancelOpen(false);
    try {
      await apiRequest(
        `/organizations/${activeOrganization.id}/subscription/cancel`,
        {
          method: 'POST',
          organizationId: activeOrganization.id,
          body: JSON.stringify({ immediate: false }),
        },
      );
      setNotice('Subscription scheduled for cancellation at period end.');
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Cancellation failed');
    }
  };

  if (isLoading) return <Skeleton className="h-64 w-full" />;

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <Link href="/billing" className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Billing Portal
          </Link>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <CreditCard className="h-6 w-6 text-primary" /> Plans &amp; Usage Allowances
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant={interval === BillingInterval.MONTHLY ? 'default' : 'outline'}
            size="sm"
            onClick={() => setInterval(BillingInterval.MONTHLY)}
          >
            Monthly
          </Button>
          <Button
            variant={interval === BillingInterval.YEARLY ? 'default' : 'outline'}
            size="sm"
            onClick={() => setInterval(BillingInterval.YEARLY)}
          >
            Yearly
          </Button>
          <Button variant="outline" size="sm" onClick={() => void loadData()}>
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {subView && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-base">
                Current Usage — {subView.subscription.plan.name}
              </CardTitle>
              <CardDescription>
                Status: {subView.subscription.status} • Renews{' '}
                {new Date(subView.subscription.currentPeriodEnd).toLocaleDateString()}
              </CardDescription>
            </div>
            {canManage && subView.subscription.plan.tier !== SubscriptionTier.FREE && (
              <Button variant="outline" size="sm" onClick={() => setCancelOpen(true)}>
                Cancel Subscription
              </Button>
            )}
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-4 text-xs font-mono">
            <div className="border rounded p-2.5">Monitors: {subView.usage.monitorsUsed}/{subView.usage.monitorsLimit}</div>
            <div className="border rounded p-2.5">Agents: {subView.usage.agentsUsed}/{subView.usage.agentsLimit}</div>
            <div className="border rounded p-2.5">Apps: {subView.usage.appsUsed}/{subView.usage.appsLimit}</div>
            <div className="border rounded p-2.5">Network: {subView.usage.networkDevicesUsed}/{subView.usage.networkDevicesLimit}</div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {plans.map((plan) => {
          const isCurrent = subView?.subscription.plan.tier === plan.tier;
          const priceCents =
            interval === BillingInterval.YEARLY ? plan.priceYearlyCents : plan.priceMonthlyCents;

          return (
            <Card key={plan.id} className={isCurrent ? 'border-primary shadow-sm' : ''}>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="text-base">{plan.name}</CardTitle>
                  {isCurrent && <Badge>Current Plan</Badge>}
                </div>
                <CardDescription>{plan.description}</CardDescription>
                <p className="text-2xl font-bold pt-2">
                  ${(priceCents / 100).toFixed(0)}
                  <span className="text-xs font-normal text-muted-foreground">
                    /{interval === BillingInterval.YEARLY ? 'yr' : 'mo'}
                  </span>
                </p>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <ul className="space-y-1.5 text-muted-foreground">
                  <li className="flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-primary" /> {plan.maxMonitors} Monitors ({plan.minCheckIntervalSec}s min interval)</li>
                  <li className="flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-primary" /> {plan.maxAgents} Server Agents</li>
                  <li className="flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-primary" /> {plan.retentionDays}-day history retention</li>
                  <li className="flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-primary" /> SNMPv3 &amp; Reports: {plan.allowSnmp ? 'Included' : 'Plan-gated'}</li>
                </ul>
                {canManage && (
                  <Button
                    className="w-full"
                    variant={isCurrent ? 'outline' : 'default'}
                    disabled={isCurrent || busyTier !== null}
                    onClick={() => void handleCheckout(plan.tier)}
                  >
                    {isCurrent
                      ? 'Active Tier'
                      : busyTier === plan.tier
                        ? 'Processing Sandbox Checkout...'
                        : `Select ${plan.tier}`}
                  </Button>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <ConfirmDialog
        open={cancelOpen}
        title="Schedule Cancellation"
        description="Cancel subscription at the end of the current billing period? Existing customer monitoring data will not be deleted."
        confirmLabel="Confirm Cancellation"
        variant="destructive"
        onConfirm={() => void handleCancel()}
        onCancel={() => setCancelOpen(false)}
      />
    </div>
  );
}
