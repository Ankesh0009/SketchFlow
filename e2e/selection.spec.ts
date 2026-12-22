import { expect, test } from '@playwright/test';
import {
  clickShape,
  dragOnCanvas,
  drawRectangle,
  expectSelectionCount,
  getShapeBoxes,
  openApp,
  selectTool,
  shapeCenter,
} from './helpers';

test.describe('selection and multi-selection', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
    await drawRectangle(page, { x: 340, y: 210 }, { x: 450, y: 300 });
    await drawRectangle(page, { x: 520, y: 210 }, { x: 640, y: 300 });
    await selectTool(page, 'Select');
  });

  test('selects one shape, then adds another with Shift-click', async ({ page }) => {
    await page.keyboard.press('Escape');
    await expectSelectionCount(page, 0);

    await clickShape(page, 0);
    await expectSelectionCount(page, 1);

    await clickShape(page, 1, ['Shift']);
    await expectSelectionCount(page, 2);
    await expect(page.getByRole('toolbar', { name: 'Selection actions' })).toBeVisible();
  });

  test('selects both shapes with a marquee drag', async ({ page }) => {
    await page.keyboard.press('Escape');
    await expectSelectionCount(page, 0);

    await dragOnCanvas(page, { x: 320, y: 190 }, { x: 660, y: 320 });
    await expectSelectionCount(page, 2);
  });
});

test.describe('multi-selection click and drag', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
    await drawRectangle(page, { x: 300, y: 220 }, { x: 370, y: 290 });
    await drawRectangle(page, { x: 400, y: 220 }, { x: 470, y: 290 });
    await drawRectangle(page, { x: 500, y: 220 }, { x: 570, y: 290 });
    await drawRectangle(page, { x: 600, y: 220 }, { x: 670, y: 290 });
    await selectTool(page, 'Select');
  });

  test('reduces a four-element selection on a normal click and keeps Shift-click working', async ({
    page,
  }) => {
    await page.keyboard.press('Control+a');
    await expectSelectionCount(page, 4);

    await clickShape(page, 1);
    await expectSelectionCount(page, 1);

    await clickShape(page, 2);
    await expectSelectionCount(page, 1);

    await page.keyboard.press('Control+a');
    await expectSelectionCount(page, 4);
    await clickShape(page, 0, ['Shift']);
    await expectSelectionCount(page, 3);
    await clickShape(page, 0, ['Shift']);
    await expectSelectionCount(page, 4);

    await page.mouse.click(860, 520);
    await expectSelectionCount(page, 0);
  });

  test('drags the whole multi-selection instead of collapsing it', async ({ page }) => {
    await page.keyboard.press('Control+a');
    await expectSelectionCount(page, 4);
    const before = await getShapeBoxes(page);
    const start = await shapeCenter(page, 1);
    await dragOnCanvas(page, start, { x: start.x + 70, y: start.y + 40 });
    await expectSelectionCount(page, 4);
    const after = await getShapeBoxes(page);
    for (let i = 0; i < 4; i += 1) {
      expect(after[i].x - before[i].x).toBeGreaterThan(30);
      expect(after[i].y - before[i].y).toBeGreaterThan(15);
    }
  });

  test('keeps locked mixed selection rules and reduces selection after group rotation', async ({
    page,
  }) => {
    await clickShape(page, 0);
    await page.getByRole('button', { name: 'Lock selected' }).click();
    await page.keyboard.press('Control+a');
    await expectSelectionCount(page, 4);

    await clickShape(page, 0);
    await expectSelectionCount(page, 1);

    await page.keyboard.press('Control+a');
    await page.getByRole('button', { name: 'Edit rotation angle' }).click();
    await page.getByLabel('Angle in degrees').fill('45');
    await page.getByLabel('Angle in degrees').press('Enter');
    await clickShape(page, 2);
    await expectSelectionCount(page, 1);
  });
});

test.describe('touch multi-selection', () => {
  test.use({ hasTouch: true });

  test('tap reduces a multi-selection on touch devices', async ({ page }) => {
    await openApp(page);
    await drawRectangle(page, { x: 320, y: 230 }, { x: 400, y: 300 });
    await drawRectangle(page, { x: 460, y: 230 }, { x: 540, y: 300 });
    await selectTool(page, 'Select');
    await page.keyboard.press('Control+a');
    await expectSelectionCount(page, 2);
    const center = await shapeCenter(page, 0);
    await page.touchscreen.tap(center.x, center.y);
    await expectSelectionCount(page, 1);
  });
});
