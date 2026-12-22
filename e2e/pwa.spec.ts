import { expect, test } from '@playwright/test';

async function waitForServiceWorker(page: import('@playwright/test').Page) {
  await page.waitForFunction(async () => {
    const registration = await navigator.serviceWorker.ready;
    return Boolean(registration.active);
  });
  if (!(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)))) {
    await page.reload();
    await expect(page.getByRole('toolbar', { name: 'Drawing tools' })).toBeVisible();
  }
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
}

async function cachedAssetUrls(page: import('@playwright/test').Page) {
  return page.evaluate(async () => {
    const keys = await caches.keys();
    const urls: string[] = [];
    for (const key of keys) {
      const cache = await caches.open(key);
      const requests = await cache.keys();
      urls.push(...requests.map((request) => new URL(request.url).pathname));
    }
    return urls;
  });
}

test.describe('PWA reliability', () => {
  test.describe.configure({ mode: 'serial' });

  test('loads, reloads after install, and serves the app offline', async ({ page, context }) => {
    await page.goto('/');
    await expect(page.getByRole('toolbar', { name: 'Drawing tools' })).toBeVisible();
    await waitForServiceWorker(page);

    await page.reload();
    await expect(page.getByRole('toolbar', { name: 'Drawing tools' })).toBeVisible();
    await waitForServiceWorker(page);

    const cached = await cachedAssetUrls(page);
    expect(cached).toContain('/index.html');
    expect(cached.some((url) => url.startsWith('/assets/'))).toBe(true);

    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('toolbar', { name: 'Drawing tools' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Rectangle' })).toBeVisible();

    await page.goto('/');
    await expect(page.getByRole('region', { name: 'Drawing canvas' })).toBeVisible();
    await context.setOffline(false);
  });

  test('updates the service worker and drops outdated caches', async ({ page }) => {
    await page.goto('/');
    await waitForServiceWorker(page);

    await page.evaluate(async () => {
      await caches.open('sketchflow-cache-v1');
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((registration) => registration.unregister()));
    });

    await page.reload();
    await waitForServiceWorker(page);
    await expect(page.getByRole('toolbar', { name: 'Drawing tools' })).toBeVisible();

    const cacheNames = await page.evaluate(() => caches.keys());
    expect(cacheNames).toContain('sketchflow-cache-v2');
    expect(cacheNames).not.toContain('sketchflow-cache-v1');
  });

  test('handles a missing cached asset without breaking later online recovery', async ({
    page,
    context,
  }) => {
    await page.goto('/');
    await waitForServiceWorker(page);

    const assetPath = await page.evaluate(async () => {
      const cache = await caches.open('sketchflow-cache-v2');
      const match = (await cache.keys())
        .map((request) => new URL(request.url).pathname)
        .find((pathname) => pathname.startsWith('/assets/') && pathname.endsWith('.js'));
      if (!match) throw new Error('No hashed JS asset was cached');
      await cache.delete(match);
      return match;
    });

    await context.setOffline(true);
    const offlineStatus = await page.evaluate(async (pathname) => {
      const response = await fetch(pathname);
      return response.status;
    }, assetPath);
    expect(offlineStatus).toBe(503);

    await context.setOffline(false);
    const onlineStatus = await page.evaluate(async (pathname) => {
      const response = await fetch(pathname);
      return response.status;
    }, assetPath);
    expect(onlineStatus).toBe(200);

    const restored = await cachedAssetUrls(page);
    expect(restored).toContain(assetPath);
  });
});
