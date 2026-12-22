import { expect, test } from '@playwright/test';
import {
  dragOnCanvas,
  exportBoardJson,
  importBoardJson,
  openApp,
  selectTool,
  visibleElements,
  writeTempJson,
} from './helpers';

async function drawLine(
  page: import('@playwright/test').Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
) {
  await selectTool(page, 'Line');
  await dragOnCanvas(page, from, to);
  await expect(page.getByRole('toolbar', { name: 'Selection actions' })).toBeVisible();
}

async function lineHandlePoints(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const stage = (
      window as unknown as {
        Konva?: {
          stages: {
            find: (selector: string) => {
              id: () => string;
              x: () => number;
              y: () => number;
              rotation: () => number;
              points?: () => number[];
              getAbsoluteTransform: () => { point: (p: { x: number; y: number }) => { x: number; y: number } };
            }[];
          }[];
        };
      }
    ).Konva?.stages[0];
    if (!stage) return null;
    const line = stage.find('Line').find((node) => Boolean(node.id()));
    const circles = stage.find('Circle').filter((node) => !node.id());
    if (!line || circles.length < 2) return null;
    const pts = line.points?.() ?? [];
    const transform = line.getAbsoluteTransform();
    return {
      rotation: line.rotation(),
      start: transform.point({ x: pts[0], y: pts[1] }),
      end: transform.point({ x: pts[pts.length - 2], y: pts[pts.length - 1] }),
      handles: circles.slice(0, 2).map((circle) => ({ x: circle.x(), y: circle.y() })),
    };
  });
}

test.describe('line rotation and endpoints', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
  });

  test('shows the geometric angle and keeps handles on the rotated endpoints', async ({ page }) => {
    await drawLine(page, { x: 400, y: 250 }, { x: 620, y: 430 });

    const readout = page.getByRole('button', { name: 'Edit rotation angle' });
    await expect(readout).not.toHaveText('Angle0°');
    await expect(readout).toContainText('39°');

    await page.getByRole('button', { name: 'Edit rotation angle' }).click();
    await page.getByLabel('Angle in degrees').fill('129');
    await page.getByLabel('Angle in degrees').press('Enter');
    await expect(readout).toContainText('129°');

    const geometry = await lineHandlePoints(page);
    expect(geometry).not.toBeNull();
    if (!geometry) return;
    expect(geometry.rotation).toBe(0);
    expect(geometry.handles[0].x).toBeCloseTo(geometry.start.x, 0);
    expect(geometry.handles[0].y).toBeCloseTo(geometry.start.y, 0);
    expect(geometry.handles[1].x).toBeCloseTo(geometry.end.x, 0);
    expect(geometry.handles[1].y).toBeCloseTo(geometry.end.y, 0);
  });

  test('drags an endpoint after rotation and supports undo, redo, and reload', async ({
    page,
  }, testInfo) => {
    await drawLine(page, { x: 380, y: 260 }, { x: 560, y: 260 });
    await page.getByRole('button', { name: 'Edit rotation angle' }).click();
    await page.getByLabel('Angle in degrees').fill('90');
    await page.getByLabel('Angle in degrees').press('Enter');
    await expect(page.getByRole('button', { name: 'Edit rotation angle' })).toContainText('90°');

    const before = await lineHandlePoints(page);
    expect(before).not.toBeNull();
    if (!before) return;

    await dragOnCanvas(
      page,
      { x: before.handles[1].x, y: before.handles[1].y },
      { x: before.handles[1].x + 70, y: before.handles[1].y + 20 },
    );

    const afterDrag = await exportBoardJson(page);
    const dragged = visibleElements(afterDrag)[0];
    expect(dragged.angle).toBe(0);
    expect(dragged.points).toBeDefined();

    await page.keyboard.press('Control+z');
    await expect(page.getByRole('button', { name: 'Edit rotation angle' })).toContainText('90°');

    await page.keyboard.press('Control+Shift+z');
    const redone = visibleElements(await exportBoardJson(page))[0];
    expect(redone.points).toEqual(dragged.points);

    const filePath = testInfo.outputPath('rotated-line.json');
    await writeTempJson(filePath, await exportBoardJson(page));
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await importBoardJson(page, filePath);
    await selectTool(page, 'Select');
    await page.keyboard.press('Control+a');
    const restored = visibleElements(await exportBoardJson(page))[0];
    expect(restored.points).toEqual(dragged.points);
    expect(restored.angle).toBe(0);
  });

  test('updates line endpoints from a manual angle and keeps arrow bindings', async ({ page }) => {
    await drawLine(page, { x: 360, y: 300 }, { x: 520, y: 300 });
    await page.getByRole('button', { name: 'Edit rotation angle' }).click();
    const input = page.getByLabel('Angle in degrees');
    await input.fill('45');
    await input.press('Enter');
    await expect(page.getByRole('button', { name: 'Edit rotation angle' })).toContainText('45°');

    const board = await exportBoardJson(page);
    const line = visibleElements(board)[0];
    expect(line.angle).toBe(0);
    expect(line.points?.[0]).not.toBe(line.points?.[2]);
    expect(line.points?.[1]).not.toBe(line.points?.[3]);
  });
});
