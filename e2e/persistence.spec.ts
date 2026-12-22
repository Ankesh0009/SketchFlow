import { expect, test } from '@playwright/test';
import {
  drawRectangle,
  expectShapeCount,
  openApp,
  readIndexedDbBoard,
  saveNow,
  visibleElements,
} from './helpers';

test.describe('IndexedDB persistence after page reload', () => {
  test('restores a saved rectangle after reload', async ({ page }) => {
    await openApp(page);
    await drawRectangle(page, { x: 360, y: 220 }, { x: 500, y: 330 });
    await saveNow(page);

    await expect
      .poll(async () => {
        const saved = await readIndexedDbBoard(page);
        return saved ? visibleElements(saved).length : 0;
      })
      .toBe(1);

    await page.reload();
    await openApp(page);
    await expectShapeCount(page, 1);

    const restored = await readIndexedDbBoard(page);
    expect(restored).not.toBeNull();
    if (!restored) return;
    expect(visibleElements(restored).map((el) => el.type)).toEqual(['rectangle']);
  });
});
