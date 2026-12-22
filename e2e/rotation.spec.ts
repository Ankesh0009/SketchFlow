import { expect, test } from '@playwright/test';
import {
  dragOnCanvas,
  drawRectangle,
  exportBoardJson,
  openApp,
  saveNow,
  selectTool,
  visibleElements,
} from './helpers';

test.describe('rotation toolbar', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
  });

  test('shows Reset instead of +90 and restores rectangle, ellipse, and line angles', async ({
    page,
  }) => {
    await drawRectangle(page, { x: 360, y: 220 }, { x: 500, y: 320 });
    await expect(page.getByRole('button', { name: 'Rotate 90 degrees' })).toHaveCount(0);
    await expect(page.getByRole('toolbar', { name: 'Rotation controls' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reset rotation' })).toBeVisible();

    await page.getByRole('button', { name: 'Edit rotation angle' }).click();
    await page.getByLabel('Angle in degrees').fill('40');
    await page.getByLabel('Angle in degrees').press('Enter');
    await expect(page.getByRole('button', { name: 'Edit rotation angle' })).toContainText('40°');
    await page.getByRole('button', { name: 'Reset rotation' }).click();
    await expect(page.getByRole('button', { name: 'Edit rotation angle' })).toContainText('0°');

    await selectTool(page, 'Ellipse');
    await dragOnCanvas(page, { x: 540, y: 230 }, { x: 680, y: 330 });
    await page.getByRole('button', { name: 'Edit rotation angle' }).click();
    await page.getByLabel('Angle in degrees').fill('25');
    await page.getByLabel('Angle in degrees').press('Enter');
    await page.getByRole('button', { name: 'Reset rotation' }).click();
    await expect(page.getByRole('button', { name: 'Edit rotation angle' })).toContainText('0°');

    await selectTool(page, 'Line');
    await dragOnCanvas(page, { x: 360, y: 380 }, { x: 520, y: 460 });
    await expect(page.getByRole('button', { name: 'Edit rotation angle' })).not.toContainText('0°');
    await page.getByRole('button', { name: 'Reset rotation' }).click();
    await expect(page.getByRole('button', { name: 'Edit rotation angle' })).toContainText('0°');

    const board = await exportBoardJson(page);
    const elements = visibleElements(board);
    expect(elements.find((el) => el.type === 'rectangle')?.angle).toBe(0);
    expect(elements.find((el) => el.type === 'ellipse')?.angle).toBe(0);
    const line = elements.find((el) => el.type === 'line');
    expect(line?.angle).toBe(0);
    expect(line?.points?.[1]).toBe(line?.points?.[3]);

    await page.keyboard.press('Control+z');
    await expect(page.getByRole('button', { name: 'Edit rotation angle' })).not.toContainText('0°');
  });

  test('keeps rectangle and line geometry accurate at 180°, 360°, negatives, and overflow', async ({
    page,
  }) => {
    await drawRectangle(page, { x: 360, y: 220 }, { x: 520, y: 320 });

    async function setAngle(value: string) {
      await page.getByRole('button', { name: 'Edit rotation angle' }).click();
      await page.getByLabel('Angle in degrees').fill(value);
      await page.getByLabel('Angle in degrees').press('Enter');
    }

    for (const [input, shown] of [
      ['0', '0°'],
      ['90', '90°'],
      ['180', '180°'],
      ['270', '270°'],
      ['360', '0°'],
      ['450', '90°'],
      ['-90', '270°'],
    ] as const) {
      await setAngle(input);
      await expect(page.getByRole('button', { name: 'Edit rotation angle' })).toContainText(shown);
    }

    await setAngle('180');
    await page.getByRole('button', { name: 'Reset rotation' }).click();
    await expect(page.getByRole('button', { name: 'Edit rotation angle' })).toContainText('0°');
    let board = await exportBoardJson(page);
    expect(visibleElements(board).find((el) => el.type === 'rectangle')?.angle).toBe(0);

    await setAngle('360');
    board = await exportBoardJson(page);
    expect(visibleElements(board).find((el) => el.type === 'rectangle')?.angle).toBe(0);

    await selectTool(page, 'Line');
    await dragOnCanvas(page, { x: 360, y: 400 }, { x: 520, y: 400 });
    await setAngle('180');
    await expect(page.getByRole('button', { name: 'Edit rotation angle' })).toContainText('180°');
    board = await exportBoardJson(page);
    const line180 = visibleElements(board).find((el) => el.type === 'line');
    expect(line180?.points?.[1]).toBe(line180?.points?.[3]);
    expect((line180?.x ?? 0) + (line180?.points?.[0] ?? 0)).toBeGreaterThan(
      (line180?.x ?? 0) + (line180?.points?.[2] ?? 0),
    );

    await setAngle('360');
    await expect(page.getByRole('button', { name: 'Edit rotation angle' })).toContainText('0°');
    board = await exportBoardJson(page);
    const line360 = visibleElements(board).find((el) => el.type === 'line');
    expect(line360?.angle).toBe(0);
    expect(line360?.points?.[1]).toBe(line360?.points?.[3]);
    expect((line360?.x ?? 0) + (line360?.points?.[0] ?? 0)).toBeLessThan(
      (line360?.x ?? 0) + (line360?.points?.[2] ?? 0),
    );

    await setAngle('-90');
    await expect(page.getByRole('button', { name: 'Edit rotation angle' })).toContainText('270°');
    await page.getByRole('button', { name: 'Reset rotation' }).click();
    await expect(page.getByRole('button', { name: 'Edit rotation angle' })).toContainText('0°');

    await page.keyboard.press('Control+z');
    await expect(page.getByRole('button', { name: 'Edit rotation angle' })).toContainText('270°');
    await page.keyboard.press('Control+y');
    await expect(page.getByRole('button', { name: 'Edit rotation angle' })).toContainText('0°');

    await saveNow(page);
    await page.reload();
    await expect(page.getByRole('toolbar', { name: 'Drawing tools' })).toBeVisible();
    board = await exportBoardJson(page);
    const reloaded = visibleElements(board).find((el) => el.type === 'line');
    expect(reloaded?.angle).toBe(0);
    expect(reloaded?.points?.[1]).toBe(reloaded?.points?.[3]);
  });
});
