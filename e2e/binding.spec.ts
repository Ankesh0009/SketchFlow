import { expect, test } from '@playwright/test';
import {
  dragOnCanvas,
  exportBoardJson,
  getShapeBoxes,
  importBoardJson,
  openApp,
  selectTool,
  visibleElements,
  writeTempJson,
} from './helpers';

function worldEndpoints(line: {
  x: number;
  y: number;
  points?: number[];
}): { x1: number; y1: number; x2: number; y2: number } {
  const pts = line.points ?? [0, 0, 0, 0];
  return {
    x1: line.x + pts[0],
    y1: line.y + pts[1],
    x2: line.x + pts[pts.length - 2],
    y2: line.y + pts[pts.length - 1],
  };
}

test.describe('nested connector binding', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
  });

  test('binds a line across an ellipse nested inside a rectangle', async ({ page }, testInfo) => {
    await selectTool(page, 'Rectangle');
    await dragOnCanvas(page, { x: 300, y: 180 }, { x: 900, y: 560 });
    await selectTool(page, 'Ellipse');
    await dragOnCanvas(page, { x: 480, y: 280 }, { x: 720, y: 460 });

    const boxes = await getShapeBoxes(page);
    const ellipse = boxes.find((box) => box.className === 'Ellipse');
    expect(ellipse).toBeDefined();
    if (!ellipse) return;

    await selectTool(page, 'Line');
    await dragOnCanvas(
      page,
      { x: ellipse.x + 2, y: ellipse.y + ellipse.height / 2 },
      { x: ellipse.x + ellipse.width - 2, y: ellipse.y + ellipse.height / 2 },
    );

    const board = await exportBoardJson(page);
    const elements = visibleElements(board);
    const line = elements.find((el) => el.type === 'line');
    const ellipseEl = elements.find((el) => el.type === 'ellipse');
    const rectEl = elements.find((el) => el.type === 'rectangle');
    expect(line).toBeDefined();
    expect(ellipseEl).toBeDefined();
    expect(rectEl).toBeDefined();
    if (!line || !ellipseEl || !rectEl) return;

    expect(line.startBinding?.elementId).toBe(ellipseEl.id);
    expect(line.endBinding?.elementId).toBe(ellipseEl.id);

    const ends = worldEndpoints(line);
    const inset = (line.strokeWidth ?? 2) / 2;
    expect(ends.x1).toBeGreaterThan(ellipseEl.x - 1);
    expect(ends.x1).toBeLessThan(ellipseEl.x + inset + 2);
    expect(ends.x2).toBeGreaterThan(ellipseEl.x + ellipseEl.width - inset - 2);
    expect(ends.x2).toBeLessThan(ellipseEl.x + ellipseEl.width + 1);
    expect(ends.x2).toBeLessThan(rectEl.x + rectEl.width - 40);

    const filePath = testInfo.outputPath('nested-binding.json');
    await writeTempJson(filePath, board);
    await page.keyboard.press('Escape');
    await selectTool(page, 'Select');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await importBoardJson(page, filePath);
    const restored = visibleElements(await exportBoardJson(page)).find((el) => el.type === 'line');
    expect(restored?.startBinding?.elementId).toBe(ellipseEl.id);
    expect(restored?.endBinding?.elementId).toBe(ellipseEl.id);
  });
});

test.describe('connector boundary overhang', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
  });

  test('keeps a bound horizontal ellipse connector and its handles on the boundary', async ({
    page,
  }) => {
    await selectTool(page, 'Ellipse');
    await dragOnCanvas(page, { x: 400, y: 220 }, { x: 800, y: 500 });

    const boxes = await getShapeBoxes(page);
    const ellipseBox = boxes.find((box) => box.className === 'Ellipse');
    expect(ellipseBox).toBeDefined();
    if (!ellipseBox) return;

    const midY = ellipseBox.y + ellipseBox.height / 2;
    await selectTool(page, 'Line');
    await dragOnCanvas(
      page,
      { x: ellipseBox.x, y: midY },
      { x: ellipseBox.x + ellipseBox.width, y: midY },
    );

    const handles = await page.evaluate(() => {
      const stage = (
        window as unknown as {
          Konva?: {
            stages: {
              find: (selector: string) => { id: () => string; x: () => number; y: () => number }[];
            }[];
          };
        }
      ).Konva?.stages[0];
      if (!stage) return [];
      return stage
        .find('Circle')
        .filter((node) => !node.id())
        .slice(0, 2)
        .map((circle) => ({ x: circle.x(), y: circle.y() }));
    });

    const board = await exportBoardJson(page);
    const line = visibleElements(board).find((el) => el.type === 'line');
    const ellipse = visibleElements(board).find((el) => el.type === 'ellipse');
    expect(line).toBeDefined();
    expect(ellipse).toBeDefined();
    if (!line || !ellipse) return;

    expect(line.startBinding?.elementId).toBe(ellipse.id);
    expect(line.endBinding?.elementId).toBe(ellipse.id);

    const ends = worldEndpoints(line);
    const inset = (line.strokeWidth ?? 2) / 2;
    expect(ends.x1).toBeGreaterThanOrEqual(ellipse.x - 0.5);
    expect(ends.x1).toBeLessThanOrEqual(ellipse.x + inset + 0.75);
    expect(ends.x2).toBeGreaterThanOrEqual(ellipse.x + ellipse.width - inset - 0.75);
    expect(ends.x2).toBeLessThanOrEqual(ellipse.x + ellipse.width + 0.5);
    expect(Math.abs(ends.y1 - (ellipse.y + ellipse.height / 2))).toBeLessThan(2);
    expect(Math.abs(ends.y2 - (ellipse.y + ellipse.height / 2))).toBeLessThan(2);

    expect(handles).toHaveLength(2);
    const handleXs = handles.map((handle) => handle.x).sort((a, b) => a - b);
    const endXs = [ends.x1, ends.x2].sort((a, b) => a - b);
    expect(handleXs[0]).toBeCloseTo(endXs[0], 0);
    expect(handleXs[1]).toBeCloseTo(endXs[1], 0);
    expect(handleXs[0]).toBeGreaterThanOrEqual(ellipse.x - 0.5);
    expect(handleXs[1]).toBeLessThanOrEqual(ellipse.x + ellipse.width + 0.5);
  });
});
