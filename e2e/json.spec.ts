import { expect, test } from '@playwright/test';
import fs from 'node:fs/promises';
import {
  drawRectangle,
  expectShapeCount,
  exportBoardJson,
  importBoardJson,
  openApp,
  visibleElements,
  writeTempJson,
} from './helpers';

test.describe('JSON import and export', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
  });

  test('exports the board and imports it back', async ({ page }, testInfo) => {
    await drawRectangle(page, { x: 360, y: 220 }, { x: 500, y: 330 });
    const exported = await exportBoardJson(page);
    expect(exported.type).toBe('sketchly');
    expect(visibleElements(exported)).toHaveLength(1);
    expect(visibleElements(exported)[0].type).toBe('rectangle');

    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await expectShapeCount(page, 0);

    const filePath = testInfo.outputPath('roundtrip.json');
    await writeTempJson(filePath, exported);
    await importBoardJson(page, filePath);
    await expectShapeCount(page, 1);
  });

  test('exports SVG for a freehand stroke as a filled outline', async ({ page }) => {
    await page.keyboard.press('p');
    await page.mouse.move(380, 240);
    await page.mouse.down();
    await page.mouse.move(460, 300, { steps: 8 });
    await page.mouse.up();
    await expectShapeCount(page, 1);

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export and import menu' }).click();
    await page.getByRole('menuitem', { name: 'Export SVG' }).click();
    const download = await downloadPromise;
    const filePath = await download.path();
    expect(filePath).toBeTruthy();
    if (!filePath) return;
    const svg = await fs.readFile(filePath, 'utf8');
    expect(svg).toContain('<svg');
    expect(svg).toContain(' Z');
    expect(svg).toContain('fill="#1e1e1e"');
  });

  test('exports SVG for a sketchy rectangle as rough.js paths', async ({ page }) => {
    await drawRectangle(page, { x: 360, y: 220 }, { x: 500, y: 330 });
    await page.getByRole('button', { name: 'Hand-drawn sketch style' }).click();

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export and import menu' }).click();
    await page.getByRole('checkbox', { name: 'Include background' }).uncheck();
    await page.getByRole('menuitem', { name: 'Export SVG' }).click();
    const download = await downloadPromise;
    const filePath = await download.path();
    expect(filePath).toBeTruthy();
    if (!filePath) return;
    const svg = await fs.readFile(filePath, 'utf8');
    expect(svg).toContain('<svg');
    expect(svg).toContain('<g transform=');
    expect(svg).toContain('<path');
    expect(svg).not.toMatch(/<rect x="/);
  });
});
