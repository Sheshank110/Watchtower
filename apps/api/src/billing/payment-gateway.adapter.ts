import * as crypto from 'node:crypto';
import { BillingInterval, PaymentProvider, SubscriptionTier } from '@watchtower/shared';

export interface CheckoutSessionInitInput {
  organizationId: string;
  tier: SubscriptionTier;
  billingInterval: BillingInterval;
  amountCents: number;
  currency: string;
  provider: PaymentProvider;
  successUrl: string;
  cancelUrl: string;
}

export interface CheckoutSessionResult {
  provider: PaymentProvider;
  providerOrderId: string;
  checkoutUrl: string;
  mode: 'sandbox' | 'test';
}

export interface VerifiedPaymentWebhookEvent {
  provider: PaymentProvider;
  externalEventId: string;
  eventType: 'payment.succeeded' | 'payment.failed' | 'subscription.canceled';
  providerOrderId: string;
  providerPaymentId: string;
  organizationId?: string;
  tier?: SubscriptionTier;
  billingInterval?: BillingInterval;
  failureReason?: string;
}

/**
 * Payment gateway abstraction supporting Stripe-style HMAC webhooks,
 * Razorpay-style HMAC webhooks, and Watchtower Sandbox test checkout flows.
 * Never handles or stores raw credit card numbers or CVV values.
 */
export function createProviderCheckoutSession(
  input: CheckoutSessionInitInput,
): CheckoutSessionResult {
  const randomOrderSuffix = crypto.randomBytes(8).toString('hex');
  const prefix =
    input.provider === PaymentProvider.STRIPE
      ? 'cs_test_'
      : input.provider === PaymentProvider.RAZORPAY
        ? 'order_test_'
        : 'wt_sbx_';

  const providerOrderId = `${prefix}${randomOrderSuffix}`;
  const checkoutUrl = `${input.successUrl}${input.successUrl.includes('?') ? '&' : '?'}session_id=${encodeURIComponent(providerOrderId)}&provider=${input.provider}`;

  return {
    provider: input.provider,
    providerOrderId,
    checkoutUrl,
    mode: input.provider === PaymentProvider.SANDBOX ? 'sandbox' : 'test',
  };
}

export function signStripeStyleWebhook(
  rawBody: string,
  secret: string,
  timestampSec = Math.floor(Date.now() / 1000),
): string {
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`${timestampSec}.${rawBody}`, 'utf8')
    .digest('hex');
  return `t=${timestampSec},v1=${sig}`;
}

export function verifyStripeStyleWebhook(
  rawBody: string,
  header: string | undefined,
  secret: string,
): boolean {
  if (!header) return false;
  const parts = header.split(',').map((p) => p.trim());
  let ts: string | undefined;
  let v1: string | undefined;
  for (const p of parts) {
    if (p.startsWith('t=')) ts = p.slice(2);
    if (p.startsWith('v1=')) v1 = p.slice(3);
  }
  if (!ts || !v1) return false;
  const parsedTs = Number(ts);
  if (!Number.isFinite(parsedTs)) return false;
  if (Math.abs(Math.floor(Date.now() / 1000) - parsedTs) > 300) return false;

  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${parsedTs}.${rawBody}`, 'utf8')
    .digest('hex');
  const a = Buffer.from(v1, 'hex');
  const b = Buffer.from(expected, 'hex');
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function signRazorpayStyleWebhook(rawBody: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
}

export function verifyRazorpayStyleWebhook(
  rawBody: string,
  header: string | undefined,
  secret: string,
): boolean {
  if (!header) return false;
  const expected = signRazorpayStyleWebhook(rawBody, secret);
  const a = Buffer.from(header.trim(), 'hex');
  const b = Buffer.from(expected, 'hex');
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}
