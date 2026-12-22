import type { Table } from 'dexie';
import { nanoid } from 'nanoid';
import { syncZIndexCounter } from './elements';
import { DEFAULT_VIEWPORT, useBoard } from './store';
import type { ElementMap, Viewport } from './types';

const LEGACY_STORAGE_KEY = 'sketchly:board:v1';
const BOARD_ROW_ID = 'default';
const SAVE_DELAY_MS = 400;
const MAX_SNAPSHOTS = 25;

interface SavedBoardRecord {
  id: string;
  elements: ElementMap;
  viewport: Viewport;
  updatedAt: number;
}

export interface BoardSnapshot {
  id: string;
  name: string;
  elementCount: number;
  elements: ElementMap;
  viewport: Viewport;
  createdAt: number;
}

interface SketchlyDB {
  boards: Table<SavedBoardRecord, string>;
  snapshots: Table<BoardSnapshot, string>;
}

let dbPromise: Promise<SketchlyDB> | null = null;

function getDb(): Promise<SketchlyDB> {
  if (!dbPromise) {
    dbPromise = import('dexie').then(({ default: Dexie }) => {
      const db = new Dexie('sketchly-db') as typeof Dexie.prototype & SketchlyDB;
      db.version(1).stores({
        boards: 'id, updatedAt',
      });
      db.version(2).stores({
        boards: 'id, updatedAt',
        snapshots: 'id, createdAt',
      });
      return db;
    });
  }
  return dbPromise;
}

function readLegacyLocalStorage(): { elements: ElementMap; viewport: Viewport } | null {
  try {
    const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as Partial<{ elements: ElementMap; viewport: Viewport }>;
    if (!data || typeof data.elements !== 'object' || data.elements === null) return null;
    return { elements: data.elements, viewport: data.viewport ?? DEFAULT_VIEWPORT };
  } catch {
    return null;
  }
}

async function loadFromIndexedDb(): Promise<{ elements: ElementMap; viewport: Viewport } | null> {
  try {
    const db = await getDb();
    const row = await db.boards.get(BOARD_ROW_ID);
    if (row && row.elements && typeof row.elements === 'object') {
      return { elements: row.elements, viewport: row.viewport ?? DEFAULT_VIEWPORT };
    }
    // One-time migration from legacy localStorage.
    const legacy = readLegacyLocalStorage();
    if (legacy) {
      await db.boards.put({
        id: BOARD_ROW_ID,
        elements: legacy.elements,
        viewport: legacy.viewport,
        updatedAt: Date.now(),
      });
      localStorage.removeItem(LEGACY_STORAGE_KEY);
      return legacy;
    }
    return null;
  } catch {
    return readLegacyLocalStorage();
  }
}

/**
 * Load the saved board into the store. Hydrates immediately from legacy
 * localStorage if present, then asynchronously from IndexedDB (Dexie).
 */
export function hydrateBoard(): void {
  const legacy = readLegacyLocalStorage();
  if (legacy) {
    syncZIndexCounter(legacy.elements);
    useBoard.getState().loadBoard(legacy.elements, legacy.viewport);
  }
  void loadFromIndexedDb().then((saved) => {
    if (!saved) return;
    // Do not overwrite edits the user already made before IndexedDB resolved.
    if (Object.keys(useBoard.getState().elements).length > 0 && !legacy) return;
    syncZIndexCounter(saved.elements);
    useBoard.getState().loadBoard(saved.elements, saved.viewport);
  });
}

/** Manually flush the current board to IndexedDB. */
export async function saveBoardNow(): Promise<void> {
  const { elements, viewport, setSaveStatus } = useBoard.getState();
  setSaveStatus('saving');
  try {
    const db = await getDb();
    await db.boards.put({
      id: BOARD_ROW_ID,
      elements,
      viewport,
      updatedAt: Date.now(),
    });
    setSaveStatus('saved');
  } catch {
    setSaveStatus('error');
  }
}

/** Save elements and viewport after a quiet period when autosave is enabled. */
export function startAutosave(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const unsubscribe = useBoard.subscribe((state, previous) => {
    if (!state.autosaveEnabled) return;
    if (state.elements === previous.elements && state.viewport === previous.viewport) return;
    clearTimeout(timer);
    useBoard.getState().setSaveStatus('saving');
    timer = setTimeout(() => {
      if (!useBoard.getState().autosaveEnabled) return;
      void saveBoardNow();
    }, SAVE_DELAY_MS);
  });

  return () => {
    clearTimeout(timer);
    unsubscribe();
  };
}

/** Save a named snapshot into the existing IndexedDB database (capped at 25). */
export async function saveSnapshot(
  name: string,
  elements: ElementMap,
  viewport: Viewport,
): Promise<BoardSnapshot> {
  const db = await getDb();
  const visibleCount = Object.values(elements).filter((el) => !el.isDeleted).length;
  const record: BoardSnapshot = {
    id: nanoid(10),
    name: name.trim().slice(0, 80) || 'Untitled snapshot',
    elementCount: visibleCount,
    elements: JSON.parse(JSON.stringify(elements)) as ElementMap,
    viewport: { ...viewport },
    createdAt: Date.now(),
  };
  await db.snapshots.put(record);

  const all = await db.snapshots.orderBy('createdAt').reverse().toArray();
  if (all.length > MAX_SNAPSHOTS) {
    const staleIds = all.slice(MAX_SNAPSHOTS).map((s) => s.id);
    await db.snapshots.bulkDelete(staleIds);
  }
  return record;
}

export async function listSnapshots(): Promise<BoardSnapshot[]> {
  try {
    const db = await getDb();
    return await db.snapshots.orderBy('createdAt').reverse().toArray();
  } catch {
    return [];
  }
}

export async function deleteSnapshot(id: string): Promise<void> {
  try {
    const db = await getDb();
    await db.snapshots.delete(id);
  } catch {
    // Ignore storage errors.
  }
}
