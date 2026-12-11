import { test, expect } from '@playwright/test';

const TEST_SMTP_API = process.env.TEST_SMTP_API_URL || 'http://127.0.0.1:8025';

async function getLatestTokenForEmail(recipient: string): Promise<string> {
  const res = await fetch(`${TEST_SMTP_API}/messages`);
  const messages = (await res.json()) as Array<{ to: string; body: string }>;
  const matchMsg = [...messages].reverse().find((m) => m.to.includes(recipient));
  if (!matchMsg) {
    throw new Error(`No email found for ${recipient}`);
  }
  const normalized = matchMsg.body.replace(/=\r?\n/g, '').replace(/=3D/g, '=');
  const tokenMatch = normalized.match(/token=([A-Za-z0-9\-_%]+)/);
  if (!tokenMatch || !tokenMatch[1]) {
    throw new Error(`Could not extract token from email for ${recipient}`);
  }
  return decodeURIComponent(tokenMatch[1]);
}

test.describe('Phase 6 Complete SaaS Product Workflows', () => {
  test('dashboard overview, notifications config, incident center, sandbox subscription checkout, and billing portal', async ({
    page,
  }) => {
    const uniqueSuffix = Date.now();
    const ownerEmail = `p6-e2e-${uniqueSuffix}@watchtower-e2e.test`;
    const password = 'Str0ng!Password#2026';

    // 1. Register & verify account
    await page.goto('/register');
    await page.fill('#register-name', 'SaaS Operator');
    await page.fill('#register-email', ownerEmail);
    await page.fill('#register-org', `SaaS Ops ${uniqueSuffix}`);
    await page.fill('#register-password', password);
    await page.click('button[type="submit"]');
    await page.waitForURL('**/dashboard');

    const verifyToken = await getLatestTokenForEmail(ownerEmail);
    await page.goto(`/verify-email?token=${encodeURIComponent(verifyToken)}`);
    await page.goto('/dashboard');
    await expect(page.locator('text=Synthetic Monitors')).toBeVisible();
    await expect(page.locator('text=Plan Quota')).toBeVisible();

    // 2. Incident Center navigation
    await page.goto('/incidents');
    await expect(page.locator('h1', { hasText: 'Central Incident Center' })).toBeVisible();

    // 3. Notifications settings & Email channel configuration
    await page.goto('/notifications');
    await expect(
      page.locator('h1', { hasText: 'Notifications & Delivery Channels' }),
    ).toBeVisible();
    await page.click('button:has-text("Add Channel")');
    await page.fill('#nc-name', 'SRE Email Alerts');
    await page.fill('#nc-emails', ownerEmail);
    await page.click('button:has-text("Save Channel")');
    await expect(page.locator('text=SRE Email Alerts')).toBeVisible();

    // 4. Subscription Sandbox Checkout -> Billing Portal & Invoices
    await page.goto('/billing/subscription');
    await expect(page.locator('text=Plans & Usage Allowances')).toBeVisible();
    await page.click('button:has-text("Select PRO")');
    await expect(page.locator('text=Subscription updated to PRO')).toBeVisible();

    await page.goto('/billing');
    await expect(page.locator('text=Billing & Tax Portal')).toBeVisible();
    await page.goto('/billing/invoices');
    await expect(page.locator('text=Invoices & Payment History')).toBeVisible();
  });
});
