import { expect, test } from '@playwright/test';
import {
  drawRectangle,
  expectSelectionCount,
  expectShapeCount,
  openApp,
  selectTool,
  dragOnCanvas,
} from './helpers';

test.describe('canvas drawing and shape creation', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
  });

  test('creates a rectangle and selects it', async ({ page }) => {
    await drawRectangle(page, { x: 360, y: 220 }, { x: 500, y: 330 });

    await expectShapeCount(page, 1);
    await expectSelectionCount(page, 1);
    await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled();
  });

  test('creates an ellipse and a freehand stroke', async ({ page }) => {
    await selectTool(page, 'Ellipse');
    await dragOnCanvas(page, { x: 380, y: 240 }, { x: 500, y: 340 });
    await expectShapeCount(page, 1);

    await selectTool(page, 'Pen');
    await dragOnCanvas(page, { x: 560, y: 250 }, { x: 680, y: 320 });
    await expectShapeCount(page, 2);
  });
});
