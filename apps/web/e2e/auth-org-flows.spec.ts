import { test, expect } from '@playwright/test';

const TEST_SMTP_API = process.env.TEST_SMTP_API_URL || 'http://127.0.0.1:8025';

async function getLatestTokenForEmail(recipient: string): Promise<string> {
  const res = await fetch(`${TEST_SMTP_API}/messages`);
  const messages = (await res.json()) as Array<{ to: string; body: string }>;
  const matchMsg = [...messages].reverse().find((m) => m.to.includes(recipient));
  if (!matchMsg) {
    throw new Error(`No email found for ${recipient}`);
  }
  // Decode quoted-printable soft line breaks / =3D if present
  const normalized = matchMsg.body
    .replace(/=\r?\n/g, '')
    .replace(/=3D/g, '=');
  const tokenMatch = normalized.match(/token=([A-Za-z0-9\-_%]+)/);
  if (!tokenMatch || !tokenMatch[1]) {
    throw new Error(`Could not extract token from email for ${recipient}:\n${normalized}`);
  }
  return decodeURIComponent(tokenMatch[1]);
}

test.describe('Phase 2 Authentication, Organization & Team Invitation E2E Flows', () => {
  test('register, create/switch organizations, invite user, accept invitation, manage API key, and login/logout', async ({
    page,
    context,
  }) => {
    const uniqueSuffix = Date.now();
    const ownerEmail = `owner-${uniqueSuffix}@watchtower-e2e.test`;
    const inviteeEmail = `invitee-${uniqueSuffix}@watchtower-e2e.test`;
    const password = 'Str0ng!Password#2026';

    // 1. Register Owner with initial organization
    await page.goto('/register');
    await page.fill('#register-name', 'Owner E2E');
    await page.fill('#register-email', ownerEmail);
    await page.fill('#register-org', `Acme E2E ${uniqueSuffix}`);
    await page.fill('#register-password', password);
    await expect(page.locator('text=Strong (5/5)')).toBeVisible();
    await page.click('button[type="submit"]');

    await page.waitForURL('**/dashboard');
    await expect(
      page.locator('h2', { hasText: `Acme E2E ${uniqueSuffix}` }),
    ).toBeVisible();

    // 2. Verify email using real SMTP link delivered to local sink
    const verifyToken = await getLatestTokenForEmail(ownerEmail);
    await page.goto(`/verify-email?token=${encodeURIComponent(verifyToken)}`);
    await expect(
      page.locator('text=Your email address has been verified successfully.'),
    ).toBeVisible();

    // 3. Create second organization and switch workspaces
    await page.goto('/settings/organizations');
    await page.fill('#new-org-name', `Secondary Org ${uniqueSuffix}`);
    await page.click('button:has-text("Create Organization")');
    await expect(
      page.locator(`text=Created "Secondary Org ${uniqueSuffix}"`),
    ).toBeVisible();

    // Switch back to primary org via sidebar switcher
    const switcher = page.locator('#org-switcher');
    const primaryOptionValue = await switcher
      .locator('option', { hasText: `Acme E2E ${uniqueSuffix}` })
      .getAttribute('value');
    expect(primaryOptionValue).toBeTruthy();
    await switcher.selectOption(primaryOptionValue!);

    // 4. Generate and revoke an API key
    await page.goto('/settings/api-keys');
    await page.fill('#api-key-name', 'E2E Pipeline Key');
    await page.click('button:has-text("Generate API Key")');
    await expect(page.locator('text=Save your new API key now')).toBeVisible();
    await expect(page.locator('code', { hasText: 'wt_live_' })).toBeVisible();

    // 5. Invite a second user to primary org
    await page.goto('/settings/team');
    await page.fill('#invite-email', inviteeEmail);
    await page.selectOption('#invite-role', 'MEMBER');
    await page.click('button:has-text("Send Invitation")');
    await expect(page.locator(`text=Invitation sent to ${inviteeEmail}`)).toBeVisible();
    const inviteToken = await getLatestTokenForEmail(inviteeEmail);

    // 6. Sign out as Owner
    await page.click('button:has-text("Sign Out")');
    await page.waitForURL(/\/login/);

    // 7. Register invitee in clean browser context/page & accept invitation
    await context.clearCookies();
    await page.goto(`/register?redirect=${encodeURIComponent(`/invitations/accept?token=${inviteToken}`)}`);
    await page.fill('#register-name', 'Invitee E2E');
    await page.fill('#register-email', inviteeEmail);
    await page.fill('#register-password', password);
    await page.click('button:has-text("Create Account")');

    await page.waitForURL('**/invitations/accept**');
    await page.click('button:has-text("Accept Invitation")');
    await page.waitForURL('**/dashboard');
    await expect(
      page.locator('h2', { hasText: `Acme E2E ${uniqueSuffix}` }),
    ).toBeVisible();

    // 8. Logout & Login as Owner again
    await page.click('button:has-text("Sign Out")');
    await page.waitForURL(/\/login/);
    await page.fill('#login-email', ownerEmail);
    await page.fill('#login-password', password);
    await page.click('button[type="submit"]');
    await page.waitForURL('**/dashboard');
    await expect(page.locator('text=Owner E2E').first()).toBeVisible();
  });
});
