import { expect, test } from '@playwright/test';
import {
  clickShape,
  drawRectangle,
  shapeCenter,
  expectSelectionCount,
  expectShapeCount,
  openApp,
  selectTool,
} from './helpers';

test.describe('context menu actions', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
    await drawRectangle(page, { x: 380, y: 230 }, { x: 510, y: 340 });
    await selectTool(page, 'Select');
    await clickShape(page, 0);
  });

  test('duplicates and deletes from the canvas context menu', async ({ page }) => {
    const center = await shapeCenter(page, 0);
    await page.mouse.click(center.x, center.y, { button: 'right' });
    const menu = page.getByRole('menu', { name: 'Canvas actions' });
    await expect(menu).toBeVisible();

    await menu.getByRole('menuitem', { name: /Duplicate/ }).click();
    await expectShapeCount(page, 2);
    await expectSelectionCount(page, 1);

    await clickShape(page, 0);
    await page.mouse.click(center.x, center.y, { button: 'right' });
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitem', { name: /Delete/ }).click();
    await expectShapeCount(page, 1);
  });
});
