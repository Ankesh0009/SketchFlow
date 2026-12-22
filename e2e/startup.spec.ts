import { expect, test } from '@playwright/test';
import { liveStatus, openApp } from './helpers';

test.describe('application startup', () => {
  test('loads the Sketchflow canvas and chrome', async ({ page }) => {
    await openApp(page);

    await expect(page).toHaveTitle('Sketchflow');
    await expect(page.getByRole('img', { name: 'Sketchflow' })).toBeVisible();
    await expect(page.getByRole('toolbar', { name: 'Drawing tools' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Rectangle' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Export and import menu' })).toBeVisible();
    await expect(liveStatus(page)).toHaveText('Tool: select. No selection.');
    await expect(page.getByText('Draw your canvas.')).toBeVisible();
  });
});
