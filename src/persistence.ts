import type Dexie from 'dexie';
import type { Table } from 'dexie';
import { nanoid } from 'nanoid';
import { syncZIndexCounter } from './elements';
import { sanitizeElementMap } from './serializer';
import { DEFAULT_VIEWPORT, MAX_SCALE, MIN_SCALE, useBoard } from './store';
import type { ElementMap, Viewport } from './types';

const LEGACY_STORAGE_KEY = 'sketchly:board:v1';
const BOARD_ROW_ID = 'default';
const SAVE_DELAY_MS = 400;
const SAVE_RETRY_MS = 800;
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

type SketchflowDB = Dexie & {
  boards: Table<SavedBoardRecord, string>;
  snapshots: Table<BoardSnapshot, string>;
};

interface SavedBoard {
  elements: ElementMap;
  viewport: Viewport;
}

let dbPromise: Promise<SketchflowDB> | null = null;
let hydrationComplete = true;
let hydrateGeneration = 0;
let saveRetryTimer: ReturnType<typeof setTimeout> | undefined;
let saveRetryUsed = false;
let forceSaveError = false;

function openDb(): Promise<SketchflowDB> {
  return import('dexie').then(({ default: Dexie }) => {
    const db = new Dexie('sketchly-db') as typeof Dexie.prototype & SketchflowDB;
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

function getDb(): Promise<SketchflowDB> {
  if (!dbPromise) {
    dbPromise = openDb()
      .then(async (db) => {
        if (!db.isOpen()) await db.open();
        return db;
      })
      .catch((error: unknown) => {
        dbPromise = null;
        throw error;
      });
  }
  return dbPromise;
}

function resetDbHandle(): void {
  const pending = dbPromise;
  dbPromise = null;
  if (!pending) return;
  void pending
    .then((db) => {
      db.close();
    })
    .catch(() => {
      // Ignore close failures after a storage error.
    });
}

export function sanitizeViewport(value: unknown): Viewport {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ...DEFAULT_VIEWPORT };
  }
  const viewport = value as Record<string, unknown>;
  const x =
    typeof viewport.x === 'number' && Number.isFinite(viewport.x) ? viewport.x : DEFAULT_VIEWPORT.x;
  const y =
    typeof viewport.y === 'number' && Number.isFinite(viewport.y) ? viewport.y : DEFAULT_VIEWPORT.y;
  const rawScale =
    typeof viewport.scale === 'number' && Number.isFinite(viewport.scale)
      ? viewport.scale
      : DEFAULT_VIEWPORT.scale;
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, rawScale));
  return { x, y, scale };
}

function sanitizeSavedBoard(elements: unknown, viewport: unknown): SavedBoard | null {
  const recovered = sanitizeElementMap(elements, { recover: true });
  if (!recovered.ok) return null;
  const originalCount =
    elements && typeof elements === 'object' && !Array.isArray(elements)
      ? Object.keys(elements as Record<string, unknown>).length
      : 0;
  if (originalCount > 0 && Object.keys(recovered.elements).length === 0) {
    return null;
  }
  return { elements: recovered.elements, viewport: sanitizeViewport(viewport) };
}

function visibleElementCount(elements: ElementMap): number {
  return Object.values(elements).filter((el) => !el.isDeleted).length;
}

function readLegacyLocalStorage(): SavedBoard | null {
  try {
    const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as unknown;
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    const record = data as Record<string, unknown>;
    return sanitizeSavedBoard(record.elements, record.viewport);
  } catch {
    return null;
  }
}

function clearLegacyLocalStorage(): void {
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // Ignore storage errors after a successful migration write.
  }
}

async function writeBoardRecord(board: SavedBoard): Promise<void> {
  const db = await getDb();
  await db.boards.put({
    id: BOARD_ROW_ID,
    elements: board.elements,
    viewport: board.viewport,
    updatedAt: Date.now(),
  });
}

async function loadFromIndexedDb(): Promise<SavedBoard | null> {
  try {
    const db = await getDb();
    const row = await db.boards.get(BOARD_ROW_ID);
    if (row) {
      const sanitized = sanitizeSavedBoard(row.elements, row.viewport);
      if (sanitized) return sanitized;
    }
    // One-time migration from legacy localStorage after validation.
    const legacy = readLegacyLocalStorage();
    if (legacy) {
      await writeBoardRecord(legacy);
      clearLegacyLocalStorage();
      return legacy;
    }
    return null;
  } catch {
    resetDbHandle();
    return readLegacyLocalStorage();
  }
}

function applySavedBoard(board: SavedBoard): void {
  syncZIndexCounter(board.elements);
  useBoard.getState().loadBoard(board.elements, board.viewport);
}

function boardChangedSince(elements: ElementMap, viewport: Viewport): boolean {
  const state = useBoard.getState();
  return state.elements !== elements || state.viewport !== viewport;
}

/**
 * Load the saved board into the store. Hydrates validated legacy localStorage
 * if present, then asynchronously from IndexedDB (Dexie).
 */
export function hydrateBoard(): Promise<void> {
  hydrationComplete = false;
  const generation = ++hydrateGeneration;

  const legacy = readLegacyLocalStorage();
  if (legacy) {
    applySavedBoard(legacy);
  }

  const afterLegacyElements = useBoard.getState().elements;
  const afterLegacyViewport = useBoard.getState().viewport;

  return loadFromIndexedDb().then((saved) => {
    if (generation !== hydrateGeneration) return;
    const userEdited = boardChangedSince(afterLegacyElements, afterLegacyViewport);
    if (saved && !userEdited) {
      applySavedBoard(saved);
    }
    hydrationComplete = true;
    if (userEdited && useBoard.getState().autosaveEnabled) {
      void saveBoardNow();
    }
  });
}

function scheduleSaveRetry(): void {
  if (saveRetryUsed) return;
  saveRetryUsed = true;
  clearTimeout(saveRetryTimer);
  saveRetryTimer = setTimeout(() => {
    if (useBoard.getState().saveStatus === 'error') {
      void saveBoardNow();
    }
  }, SAVE_RETRY_MS);
}

/** Manually flush the current board to IndexedDB. */
export async function saveBoardNow(): Promise<void> {
  const { elements, viewport, setSaveStatus } = useBoard.getState();
  setSaveStatus('saving');
  try {
    const sanitized = sanitizeSavedBoard(elements, viewport);
    if (!sanitized) {
      throw new Error('Current board could not be sanitized for save.');
    }
    if (forceSaveError) {
      forceSaveError = false;
      throw new Error('Forced save failure');
    }
    await writeBoardRecord(sanitized);
    saveRetryUsed = false;
    clearTimeout(saveRetryTimer);
    setSaveStatus('saved');
  } catch {
    resetDbHandle();
    setSaveStatus('error');
    scheduleSaveRetry();
  }
}

/** Save elements and viewport after a quiet period when autosave is enabled. */
export function startAutosave(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const unsubscribe = useBoard.subscribe((state, previous) => {
    if (!hydrationComplete) return;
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

function sanitizeSnapshot(row: unknown): BoardSnapshot | null {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
  const record = row as Record<string, unknown>;
  if (typeof record.id !== 'string' || !record.id.trim()) return null;
  const board = sanitizeSavedBoard(record.elements, record.viewport);
  if (!board) return null;
  const name =
    typeof record.name === 'string' && record.name.trim()
      ? record.name.trim().slice(0, 80)
      : 'Untitled snapshot';
  const createdAt =
    typeof record.createdAt === 'number' && Number.isFinite(record.createdAt)
      ? record.createdAt
      : 0;
  return {
    id: record.id,
    name,
    elementCount: visibleElementCount(board.elements),
    elements: board.elements,
    viewport: board.viewport,
    createdAt,
  };
}

/** Save a named snapshot into the existing IndexedDB database (capped at 25). */
export async function saveSnapshot(
  name: string,
  elements: ElementMap,
  viewport: Viewport,
): Promise<BoardSnapshot> {
  const board = sanitizeSavedBoard(elements, viewport);
  if (!board) {
    throw new Error('Snapshot elements could not be sanitized.');
  }
  const record: BoardSnapshot = {
    id: nanoid(10),
    name: name.trim().slice(0, 80) || 'Untitled snapshot',
    elementCount: visibleElementCount(board.elements),
    elements: board.elements,
    viewport: board.viewport,
    createdAt: Date.now(),
  };

  try {
    const db = await getDb();
    await db.snapshots.put(record);

    const all = await db.snapshots.orderBy('createdAt').reverse().toArray();
    if (all.length > MAX_SNAPSHOTS) {
      const staleIds = all.slice(MAX_SNAPSHOTS).map((s) => s.id);
      await db.snapshots.bulkDelete(staleIds);
    }
    return record;
  } catch (error) {
    resetDbHandle();
    throw error;
  }
}

export async function listSnapshots(): Promise<BoardSnapshot[]> {
  try {
    const db = await getDb();
    const rows = await db.snapshots.orderBy('createdAt').reverse().toArray();
    const snapshots: BoardSnapshot[] = [];
    for (const row of rows) {
      const sanitized = sanitizeSnapshot(row);
      if (sanitized) snapshots.push(sanitized);
    }
    return snapshots;
  } catch {
    resetDbHandle();
    return [];
  }
}

export async function deleteSnapshot(id: string): Promise<void> {
  try {
    const db = await getDb();
    await db.snapshots.delete(id);
  } catch {
    resetDbHandle();
    // Ignore storage errors.
  }
}

/** Test-only: make the next board save fail so retry/recovery can be asserted. */
export function forceNextSaveErrorForTests(): void {
  forceSaveError = true;
}

/** Test-only: close Dexie and delete the fake IndexedDB database. */
export async function resetPersistenceForTests(): Promise<void> {
  hydrationComplete = true;
  hydrateGeneration += 1;
  saveRetryUsed = false;
  forceSaveError = false;
  clearTimeout(saveRetryTimer);
  saveRetryTimer = undefined;
  if (dbPromise) {
    try {
      const db = await dbPromise;
      db.close();
    } catch {
      // Ignore close failures from a half-open test database.
    }
    dbPromise = null;
  }
  const { default: Dexie } = await import('dexie');
  await Dexie.delete('sketchly-db');
}
