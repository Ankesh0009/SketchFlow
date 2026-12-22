import { expect, test } from '@playwright/test';
import {
  drawRectangle,
  expectShapeCount,
  exportBoardJson,
  importBoardJson,
  openApp,
  visibleElements,
  writeCorruptIndexedDbBoard,
  writeTempJson,
} from './helpers';

test.describe('failure and recovery', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
  });

  test('rejects invalid JSON import and keeps the current board', async ({ page }, testInfo) => {
    await drawRectangle(page, { x: 360, y: 220 }, { x: 500, y: 330 });
    await expectShapeCount(page, 1);

    const filePath = testInfo.outputPath('invalid.json');
    await writeTempJson(filePath, '{not valid json');
    await importBoardJson(page, filePath);

    await expect(page.getByRole('alert')).toHaveText('Invalid JSON file.');
    await expectShapeCount(page, 1);

    const board = await exportBoardJson(page);
    expect(visibleElements(board)).toHaveLength(1);
  });

  test('recovers from a corrupt IndexedDB board without crashing', async ({ page }) => {
    await writeCorruptIndexedDbBoard(page);
    await page.reload();
    await openApp(page);

    await expect(page.getByRole('toolbar', { name: 'Drawing tools' })).toBeVisible();
    await expectShapeCount(page, 0);

    await drawRectangle(page, { x: 380, y: 240 }, { x: 500, y: 340 });
    await expectShapeCount(page, 1);
  });
});
