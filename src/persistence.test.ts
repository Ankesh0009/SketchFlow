import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from './elements';
import {
  forceNextSaveErrorForTests,
  hydrateBoard,
  listSnapshots,
  resetPersistenceForTests,
  sanitizeViewport,
  saveBoardNow,
  saveSnapshot,
  startAutosave,
} from './persistence';
import { DEFAULT_VIEWPORT, MAX_SCALE, MIN_SCALE, useBoard } from './store';
import type { ElementMap, Viewport } from './types';

const LEGACY_STORAGE_KEY = 'sketchly:board:v1';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      const value = map.get(key);
      return value === undefined ? null : value;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

async function openTestDb() {
  const db = new Dexie('sketchly-db') as Dexie & {
    boards: Dexie.Table<
      { id: string; elements: unknown; viewport: unknown; updatedAt: number },
      string
    >;
    snapshots: Dexie.Table<Record<string, unknown>, string>;
  };
  db.version(1).stores({ boards: 'id, updatedAt' });
  db.version(2).stores({ boards: 'id, updatedAt', snapshots: 'id, createdAt' });
  return db;
}

async function readSavedBoard(): Promise<{ elements: ElementMap; viewport: Viewport } | null> {
  const db = await openTestDb();
  try {
    const row = await db.boards.get('default');
    if (!row) return null;
    return { elements: row.elements as ElementMap, viewport: row.viewport as Viewport };
  } finally {
    db.close();
  }
}

async function writeSavedBoard(elements: unknown, viewport: unknown): Promise<void> {
  const db = await openTestDb();
  try {
    await db.boards.put({
      id: 'default',
      elements,
      viewport,
      updatedAt: Date.now(),
    });
  } finally {
    db.close();
  }
}

async function writeSnapshot(row: Record<string, unknown>): Promise<void> {
  const db = await openTestDb();
  try {
    await db.snapshots.put(row);
  } finally {
    db.close();
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

beforeEach(async () => {
  Object.defineProperty(globalThis, 'localStorage', {
    value: createMemoryStorage(),
    configurable: true,
  });
  useBoard.setState(useBoard.getInitialState(), true);
  await resetPersistenceForTests();
});

afterEach(async () => {
  await resetPersistenceForTests();
  vi.unstubAllGlobals();
});

describe('viewport sanitization', () => {
  it('falls back to defaults and clamps scale', () => {
    expect(sanitizeViewport(null)).toEqual(DEFAULT_VIEWPORT);
    expect(sanitizeViewport({ x: Number.NaN, y: Infinity, scale: 99 })).toEqual({
      x: 0,
      y: 0,
      scale: MAX_SCALE,
    });
    expect(sanitizeViewport({ x: 12, y: -4, scale: 0.01 })).toEqual({
      x: 12,
      y: -4,
      scale: MIN_SCALE,
    });
  });
});

describe('snapshots', () => {
  it('preserves arrow bindings and locked status across save and restore', async () => {
    const locked = createElement(
      'rectangle',
      { x: 0, y: 0, width: 100, height: 60 },
      { locked: true },
    );
    const target = createElement('ellipse', { x: 200, y: 0, width: 100, height: 60 });
    const arrow = createElement(
      'arrow',
      { x: 100, y: 30, width: 100, height: 1 },
      {
        points: [0, 0, 100, 0],
        startBinding: { elementId: locked.id, focus: 0.25, gap: 4 },
        endBinding: { elementId: target.id, focus: -0.5, gap: 6 },
      },
    );
    const elements = { [locked.id]: locked, [target.id]: target, [arrow.id]: arrow };
    const viewport = { x: 12, y: -8, scale: 1.25 };

    const saved = await saveSnapshot('Lock and bind', elements, viewport);
    expect(saved.elements[locked.id].locked).toBe(true);
    expect(saved.elements[arrow.id].startBinding).toEqual({
      elementId: locked.id,
      focus: 0.25,
      gap: 4,
    });
    expect(saved.elements[arrow.id].endBinding).toEqual({
      elementId: target.id,
      focus: -0.5,
      gap: 6,
    });

    useBoard.getState().loadBoard({}, DEFAULT_VIEWPORT);
    const listed = await listSnapshots();
    const restored = listed.find((snap) => snap.id === saved.id);
    expect(restored).toBeDefined();
    if (!restored) return;

    useBoard.getState().importElements(restored.elements);
    useBoard.getState().setViewport(restored.viewport);

    const state = useBoard.getState();
    expect(state.elements[locked.id].locked).toBe(true);
    expect(state.elements[arrow.id].startBinding).toEqual({
      elementId: locked.id,
      focus: 0.25,
      gap: 4,
    });
    expect(state.elements[arrow.id].endBinding).toEqual({
      elementId: target.id,
      focus: -0.5,
      gap: 6,
    });
    expect(state.viewport).toEqual(viewport);
  });

  it('drops corrupt snapshots and salvages mixed snapshot elements', async () => {
    const valid = createElement('rectangle', { x: 0, y: 0, width: 40, height: 20 });
    await writeSnapshot({
      id: 'corrupt-map',
      name: 'Broken',
      elementCount: 1,
      elements: ['not-a-map'],
      viewport: DEFAULT_VIEWPORT,
      createdAt: 2,
    });
    await writeSnapshot({
      id: 'mixed',
      name: 'Mixed',
      elementCount: 2,
      elements: {
        [valid.id]: valid,
        bad: { id: 'bad', type: 'rectangle', x: Number.NaN, y: 0, width: 10, height: 10 },
      },
      viewport: { x: Number.NaN, y: 3, scale: 100 },
      createdAt: 1,
    });

    const listed = await listSnapshots();
    expect(listed.map((snap) => snap.id)).toEqual(['mixed']);
    expect(Object.keys(listed[0].elements)).toEqual([valid.id]);
    expect(listed[0].viewport).toEqual({ x: 0, y: 3, scale: MAX_SCALE });
    expect(listed[0].elementCount).toBe(1);
  });
});

describe('hydration and migration', () => {
  it('hydrates a validated IndexedDB board', async () => {
    const rect = createElement('rectangle', { x: 10, y: 20, width: 50, height: 30 });
    await writeSavedBoard({ [rect.id]: rect }, { x: 5, y: 6, scale: 1.5 });

    await hydrateBoard();

    const state = useBoard.getState();
    expect(state.elements[rect.id]?.type).toBe('rectangle');
    expect(state.viewport).toEqual({ x: 5, y: 6, scale: 1.5 });
  });

  it('recovers a corrupt IndexedDB board by dropping invalid elements', async () => {
    const rect = createElement('rectangle', { x: 1, y: 2, width: 30, height: 20 });
    await writeSavedBoard(
      {
        [rect.id]: rect,
        junk: { id: 'junk', type: 'nope', x: 0, y: 0, width: 10, height: 10 },
        badGeom: { id: 'badGeom', type: 'ellipse', x: Number.NaN, y: 0, width: 10, height: 10 },
      },
      { x: 'bad', y: 9, scale: -3 },
    );

    await hydrateBoard();

    const state = useBoard.getState();
    expect(Object.keys(state.elements)).toEqual([rect.id]);
    expect(state.viewport).toEqual({ x: 0, y: 9, scale: MIN_SCALE });
  });

  it('migrates validated legacy localStorage and keeps old boards without locked flags', async () => {
    localStorage.setItem(
      LEGACY_STORAGE_KEY,
      JSON.stringify({
        elements: {
          r1: {
            id: 'r1',
            type: 'rectangle',
            x: 10,
            y: 20,
            width: 100,
            height: 60,
            strokeColor: '#1e1e1e',
            fillColor: 'transparent',
          },
        },
        viewport: { x: 2, y: 3, scale: 1 },
      }),
    );

    await hydrateBoard();

    expect(useBoard.getState().elements.r1?.type).toBe('rectangle');
    expect(useBoard.getState().elements.r1?.locked).toBeUndefined();
    expect(localStorage.getItem(LEGACY_STORAGE_KEY)).toBeNull();
    const saved = await readSavedBoard();
    expect(saved?.elements.r1?.id).toBe('r1');
  });

  it('falls back to legacy localStorage when IndexedDB has only invalid elements', async () => {
    await writeSavedBoard(
      {
        junk: { id: 'junk', type: 'nope', x: 0, y: 0, width: 10, height: 10 },
      },
      DEFAULT_VIEWPORT,
    );
    localStorage.setItem(
      LEGACY_STORAGE_KEY,
      JSON.stringify({
        elements: {
          r1: { id: 'r1', type: 'rectangle', x: 0, y: 0, width: 12, height: 12 },
        },
        viewport: DEFAULT_VIEWPORT,
      }),
    );

    await hydrateBoard();

    expect(useBoard.getState().elements.r1?.type).toBe('rectangle');
    expect(localStorage.getItem(LEGACY_STORAGE_KEY)).toBeNull();
  });

  it('does not migrate or delete malformed legacy localStorage', async () => {
    localStorage.setItem(LEGACY_STORAGE_KEY, '{"elements":[]}');

    await hydrateBoard();

    expect(useBoard.getState().elements).toEqual({});
    expect(localStorage.getItem(LEGACY_STORAGE_KEY)).toBe('{"elements":[]}');
    expect(await readSavedBoard()).toBeNull();
  });

  it('prefers a valid IndexedDB board over leftover legacy localStorage', async () => {
    const idbRect = createElement('ellipse', { x: 0, y: 0, width: 20, height: 20 });
    await writeSavedBoard({ [idbRect.id]: idbRect }, DEFAULT_VIEWPORT);
    localStorage.setItem(
      LEGACY_STORAGE_KEY,
      JSON.stringify({
        elements: {
          legacy: { id: 'legacy', type: 'rectangle', x: 0, y: 0, width: 10, height: 10 },
        },
      }),
    );

    await hydrateBoard();

    expect(useBoard.getState().elements[idbRect.id]?.type).toBe('ellipse');
    expect(useBoard.getState().elements.legacy).toBeUndefined();
  });

  it('does not overwrite edits made before IndexedDB hydration finishes', async () => {
    const saved = createElement('rectangle', { x: 0, y: 0, width: 20, height: 20 });
    await writeSavedBoard({ [saved.id]: saved }, DEFAULT_VIEWPORT);

    const pending = hydrateBoard();
    const draft = createElement('diamond', { x: 40, y: 40, width: 20, height: 20 });
    useBoard.getState().addElement(draft);
    await pending;

    expect(useBoard.getState().elements[draft.id]?.type).toBe('diamond');
    expect(useBoard.getState().elements[saved.id]).toBeUndefined();
  });
});

describe('autosave', () => {
  it('does not persist the empty pre-hydration board', async () => {
    const rect = createElement('rectangle', { x: 0, y: 0, width: 24, height: 16 });
    await writeSavedBoard({ [rect.id]: rect }, DEFAULT_VIEWPORT);

    const stop = startAutosave();
    const pending = hydrateBoard();
    await wait(SAVE_WAIT_MS);
    await pending;
    stop();

    const saved = await readSavedBoard();
    expect(saved?.elements[rect.id]?.id).toBe(rect.id);
  });

  it('writes board changes after hydration', async () => {
    await hydrateBoard();
    const stop = startAutosave();
    const rect = createElement('rectangle', { x: 8, y: 8, width: 24, height: 16 });
    useBoard.getState().addElement(rect);
    await wait(SAVE_WAIT_MS);
    stop();

    const saved = await readSavedBoard();
    expect(saved?.elements[rect.id]?.id).toBe(rect.id);
    expect(useBoard.getState().saveStatus).toBe('saved');
  });

  it('sets error on save failure and recovers on retry', async () => {
    await hydrateBoard();
    const rect = createElement('rectangle', { x: 0, y: 0, width: 16, height: 16 });
    useBoard.getState().addElement(rect);

    forceNextSaveErrorForTests();
    await saveBoardNow();
    expect(useBoard.getState().saveStatus).toBe('error');

    await wait(RETRY_WAIT_MS);

    expect(useBoard.getState().saveStatus).toBe('saved');
    const saved = await readSavedBoard();
    expect(saved?.elements[rect.id]?.id).toBe(rect.id);
  });
});

const SAVE_WAIT_MS = 500;
const RETRY_WAIT_MS = 1000;
