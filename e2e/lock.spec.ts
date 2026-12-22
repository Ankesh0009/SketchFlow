import { expect, test } from '@playwright/test';
import {
  clickShape,
  dragOnCanvas,
  drawRectangle,
  exportBoardJson,
  getShapeBoxes,
  openApp,
  selectTool,
  visibleElements,
} from './helpers';

test.describe('locked and unlocked element behaviour', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
    await drawRectangle(page, { x: 380, y: 230 }, { x: 510, y: 340 });
    await selectTool(page, 'Select');
    await clickShape(page, 0);
  });

  test('locks a shape so drag and delete leave it in place', async ({ page }) => {
    await page.getByRole('button', { name: 'Lock selected' }).click();
    await expect(page.getByRole('button', { name: 'Unlock selected' })).toBeVisible();
    await expect(page.getByRole('toolbar', { name: 'Rotation controls' })).toHaveCount(0);
    await expect(
      page.getByRole('toolbar', { name: 'Selection actions' }).getByRole('button', {
        name: 'Delete selected',
      }),
    ).toBeDisabled();

    const before = (await getShapeBoxes(page))[0];
    await dragOnCanvas(
      page,
      { x: before.x + before.width / 2, y: before.y + before.height / 2 },
      { x: before.x + before.width / 2 + 90, y: before.y + before.height / 2 + 50 },
    );

    const after = (await getShapeBoxes(page))[0];
    expect(Math.abs(after.x - before.x)).toBeLessThan(2);
    expect(Math.abs(after.y - before.y)).toBeLessThan(2);

    await page.keyboard.press('Delete');
    const lockedBoard = await exportBoardJson(page);
    const [locked] = visibleElements(lockedBoard);
    expect(locked.locked).toBe(true);
  });

  test('unlocks a shape so it can be moved again', async ({ page }) => {
    await page.getByRole('button', { name: 'Lock selected' }).click();
    await page.getByRole('button', { name: 'Unlock selected' }).click();
    await expect(page.getByRole('button', { name: 'Lock selected' })).toBeVisible();
    await expect(page.getByRole('toolbar', { name: 'Rotation controls' })).toBeVisible();

    const before = (await getShapeBoxes(page))[0];
    await dragOnCanvas(
      page,
      { x: before.x + before.width / 2, y: before.y + before.height / 2 },
      { x: before.x + before.width / 2 + 70, y: before.y + before.height / 2 },
    );

    await expect
      .poll(async () => {
        const after = (await getShapeBoxes(page))[0];
        return after.x - before.x;
      })
      .toBeGreaterThan(30);
  });
});
