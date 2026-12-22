import { expect, test } from '@playwright/test';
import { drawRectangle, expectShapeCount, openApp } from './helpers';

test.describe('undo and redo', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
  });

  test('undoes and redoes shape creation from the status bar', async ({ page }) => {
    await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Redo' })).toBeDisabled();

    await drawRectangle(page, { x: 370, y: 220 }, { x: 500, y: 330 });
    await expectShapeCount(page, 1);
    await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled();

    await page.getByRole('button', { name: 'Undo' }).click();
    await expectShapeCount(page, 0);
    await expect(page.getByRole('button', { name: 'Redo' })).toBeEnabled();

    await page.getByRole('button', { name: 'Redo' }).click();
    await expectShapeCount(page, 1);
  });
});
