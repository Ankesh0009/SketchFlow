import { expect, test } from '@playwright/test';
import {
  drawRectangle,
  expectSelectionCount,
  expectShapeCount,
  liveStatus,
  openApp,
} from './helpers';

test.describe('keyboard shortcuts', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
  });

  test('switches tools and opens the shortcuts dialog', async ({ page }) => {
    await page.keyboard.press('r');
    await expect(page.getByRole('button', { name: 'Rectangle' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(liveStatus(page)).toContainText('Tool: rectangle.');

    await page.keyboard.press('v');
    await expect(page.getByRole('button', { name: 'Select', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await page.keyboard.press('?');
    await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toHaveCount(0);
  });

  test('selects all, deletes, undoes, and redoes with shortcuts', async ({ page }) => {
    await drawRectangle(page, { x: 360, y: 220 }, { x: 470, y: 310 });
    await drawRectangle(page, { x: 520, y: 220 }, { x: 640, y: 310 });
    await expectShapeCount(page, 2);

    await page.keyboard.press('Control+a');
    await expectSelectionCount(page, 2);

    await page.keyboard.press('Delete');
    await expectShapeCount(page, 0);
    await expect(page.getByRole('status').filter({ hasText: '2 items deleted' })).toBeVisible();

    await page.keyboard.press('Control+z');
    await expectShapeCount(page, 2);

    await page.keyboard.press('Control+Shift+z');
    await expectShapeCount(page, 0);
  });
});
