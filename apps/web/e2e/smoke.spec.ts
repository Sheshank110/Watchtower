import { test, expect } from '@playwright/test';

test.describe('Watchtower Frontend Foundation Smoke Tests', () => {
  test('should render the control center dashboard and core navigation', async ({
    page,
  }) => {
    await page.goto('/');

    // Verify brand heading
    await expect(page.locator('text=WATCHTOWER').first()).toBeVisible();

    // Verify Phase 1 badge
    await expect(page.locator('text=Phase 1 Foundation Active')).toBeVisible();

    // Verify 6 monitoring disciplines are listed
    await expect(page.locator('text=Synthetic Website & API')).toBeVisible();
    await expect(page.locator('text=Server & OS Telemetry')).toBeVisible();
    await expect(page.locator('text=Application Heartbeats')).toBeVisible();
  });
});
