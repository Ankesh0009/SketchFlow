import { expect, type Page } from '@playwright/test';
import fs from 'node:fs/promises';

export interface ShapeBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  className?: string;
}

export interface BoardElement {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  points?: number[];
  locked?: boolean;
  isDeleted?: boolean;
  startBinding?: { elementId: string; focus: number; gap: number } | null;
  endBinding?: { elementId: string; focus: number; gap: number } | null;
  strokeWidth?: number;
}

export interface BoardFile {
  type: string;
  version: number;
  elements: Record<string, BoardElement>;
}

interface KonvaNodeLike {
  id: () => string;
  name: () => string;
  getClassName: () => string;
  getClientRect: () => { x: number; y: number; width: number; height: number };
  findOne: (selector: string) => KonvaNodeLike | undefined;
}

interface KonvaStageLike {
  find: (selector: string | ((node: KonvaNodeLike) => boolean)) => KonvaNodeLike[];
  findOne: (selector: string) => KonvaNodeLike | undefined;
}

interface KonvaGlobal {
  stages: KonvaStageLike[];
}

export async function openApp(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('toolbar', { name: 'Drawing tools' })).toBeVisible();
  await expect(page.locator('.canvas-host')).toBeVisible();
  await expect(page.locator('canvas').first()).toBeVisible();
  await expect(page.locator('.save-pill')).toHaveText(/Saved|Off/);
}

export function liveStatus(page: Page) {
  return page.locator('.sr-only[aria-live="polite"]');
}

export async function expectSelectionCount(page: Page, count: number): Promise<void> {
  const text = count === 0 ? 'No selection.' : `${count} selected.`;
  await expect(liveStatus(page)).toContainText(text);
}

export async function selectTool(page: Page, label: string): Promise<void> {
  await page.getByRole('button', { name: label, exact: true }).click();
  await expect(page.getByRole('button', { name: label, exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
}

export async function dragOnCanvas(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
}

export async function drawRectangle(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
): Promise<void> {
  await selectTool(page, 'Rectangle');
  await dragOnCanvas(page, from, to);
  await expect(page.getByRole('toolbar', { name: 'Selection actions' })).toBeVisible();
}

export async function getShapeBoxes(page: Page): Promise<ShapeBox[]> {
  return page.evaluate(() => {
    const konva = (window as unknown as { Konva?: KonvaGlobal }).Konva;
    const stage = konva?.stages[0];
    if (!stage) return [];
    return stage
      .find((node) => Boolean(node.id()))
      .map((node) => {
        const rect = node.getClientRect();
        return {
          id: node.id(),
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
          className: node.getClassName(),
        };
      });
  });
}

export async function expectShapeCount(page: Page, count: number): Promise<void> {
  await expect.poll(async () => (await getShapeBoxes(page)).length).toBe(count);
}

export async function shapeCenter(page: Page, index = 0): Promise<{ x: number; y: number }> {
  const boxes = await getShapeBoxes(page);
  const box = boxes[index];
  if (!box) {
    throw new Error(`No shape at index ${index}`);
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

export async function clickShape(page: Page, index = 0, modifiers: string[] = []): Promise<void> {
  const center = await shapeCenter(page, index);
  await page.keyboard.up('Shift');
  for (const modifier of modifiers) {
    await page.keyboard.down(modifier);
  }
  await page.mouse.click(center.x, center.y);
  for (const modifier of modifiers) {
    await page.keyboard.up(modifier);
  }
}

export async function transformerAnchor(
  page: Page,
  name: string,
): Promise<{ x: number; y: number }> {
  const point = await page.evaluate((anchorName) => {
    const konva = (window as unknown as { Konva?: KonvaGlobal }).Konva;
    const stage = konva?.stages[0];
    const transformer = stage?.findOne('Transformer');
    const anchor = transformer?.findOne(`.${anchorName}`);
    if (!anchor) return null;
    const rect = anchor.getClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  }, name);
  if (!point) {
    throw new Error(`Transformer anchor "${name}" was not found`);
  }
  return point;
}

export async function waitForSaved(page: Page): Promise<void> {
  await expect(page.locator('.save-pill')).toHaveText('Saved');
}

export async function saveNow(page: Page): Promise<void> {
  await page.locator('.save-pill').click();
  await page.getByRole('menuitem', { name: 'Save now' }).click();
  await waitForSaved(page);
}

export async function exportBoardJson(page: Page): Promise<BoardFile> {
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export and import menu' }).click();
  await page.getByRole('menuitem', { name: 'Export JSON' }).click();
  const download = await downloadPromise;
  const filePath = await download.path();
  if (!filePath) {
    throw new Error('JSON export did not produce a file');
  }
  return JSON.parse(await fs.readFile(filePath, 'utf8')) as BoardFile;
}

export function visibleElements(board: BoardFile): BoardElement[] {
  return Object.values(board.elements).filter((el) => !el.isDeleted);
}

export async function importBoardJson(page: Page, filePath: string): Promise<void> {
  await page.getByLabel('Import JSON file').setInputFiles(filePath);
}

export async function writeTempJson(filePath: string, contents: string | BoardFile): Promise<void> {
  const text = typeof contents === 'string' ? contents : JSON.stringify(contents, null, 2);
  await fs.writeFile(filePath, text, 'utf8');
}

export async function readIndexedDbBoard(page: Page): Promise<BoardFile | null> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('sketchly-db');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
    });
    try {
      if (![...db.objectStoreNames].includes('boards')) return null;
      const row = await new Promise<unknown>((resolve, reject) => {
        const tx = db.transaction('boards', 'readonly');
        const request = tx.objectStore('boards').get('default');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('Failed to read board'));
      });
      if (!row || typeof row !== 'object') return null;
      const record = row as { elements?: Record<string, BoardElement> };
      if (!record.elements) return null;
      return { type: 'sketchly', version: 1, elements: record.elements };
    } finally {
      db.close();
    }
  });
}

export async function writeCorruptIndexedDbBoard(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('sketchly-db');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('boards', 'readwrite');
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Failed to write corrupt board'));
        tx.objectStore('boards').put({
          id: 'default',
          elements: ['not-a-map'],
          viewport: { x: Number.NaN, y: 0, scale: 99 },
          updatedAt: Date.now(),
        });
      });
    } finally {
      db.close();
    }
  });
}
