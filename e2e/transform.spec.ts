import { expect, test } from '@playwright/test';
import {
  clickShape,
  dragOnCanvas,
  drawRectangle,
  exportBoardJson,
  getShapeBoxes,
  openApp,
  selectTool,
  transformerAnchor,
  visibleElements,
} from './helpers';

test.describe('drag, resize and rotation', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
    await drawRectangle(page, { x: 380, y: 230 }, { x: 500, y: 330 });
    await selectTool(page, 'Select');
  });

  test('drags a selected rectangle', async ({ page }) => {
    const before = (await getShapeBoxes(page))[0];
    await clickShape(page, 0);
    await dragOnCanvas(
      page,
      { x: before.x + before.width / 2, y: before.y + before.height / 2 },
      { x: before.x + before.width / 2 + 80, y: before.y + before.height / 2 + 40 },
    );

    await expect
      .poll(async () => {
        const after = (await getShapeBoxes(page))[0];
        return after.x - before.x;
      })
      .toBeGreaterThan(40);
  });

  test('resizes a selected rectangle from the transformer', async ({ page }) => {
    const before = (await getShapeBoxes(page))[0];
    await clickShape(page, 0);
    const handle = await transformerAnchor(page, 'bottom-right');
    await dragOnCanvas(page, handle, { x: handle.x + 50, y: handle.y + 40 });

    await expect
      .poll(async () => {
        const after = (await getShapeBoxes(page))[0];
        return after.width - before.width;
      })
      .toBeGreaterThan(20);
  });

  test('resets a rotated rectangle back to 0 degrees', async ({ page }) => {
    await clickShape(page, 0);
    await page.getByRole('button', { name: 'Edit rotation angle' }).click();
    await page.getByLabel('Angle in degrees').fill('90');
    await page.getByLabel('Angle in degrees').press('Enter');
    await expect(page.getByRole('button', { name: 'Edit rotation angle' })).toContainText('90°');

    await page.getByRole('button', { name: 'Reset rotation' }).click();
    await expect(page.getByRole('button', { name: 'Edit rotation angle' })).toContainText('0°');

    const board = await exportBoardJson(page);
    const [shape] = visibleElements(board);
    expect(shape).toBeDefined();
    expect(shape.angle).toBe(0);
  });
});
