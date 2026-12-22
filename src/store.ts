import { nanoid } from 'nanoid';
import { create } from 'zustand';
import { computeBoundArrowPatches } from './binding';
import {
  DEFAULT_STYLE,
  FONT_FAMILY_CSS,
  cloneElementsWithOffset,
  nextMinZIndex,
  nextZIndex,
  syncZIndexCounter,
} from './elements';
import {
  estimateTextSize,
  isLinearElement,
  resetElementOrientation,
  normalizeRadians,
  rotateLinearElement,
} from './geometry';
import type {
  ElementMap,
  ElementStyle,
  EraserSettings,
  LaserSettings,
  SaveStatus,
  SketchElement,
  ThemeMode,
  Tool,
  Viewport,
} from './types';

export const DEFAULT_ERASER_SETTINGS: EraserSettings = {
  size: 16,
  confirmBeforeErase: true,
  autoSelectAfterErase: true,
};

const ERASER_SETTINGS_KEY = 'sketchly:eraser:v1';

function loadEraserSettings(): EraserSettings {
  try {
    const raw = localStorage.getItem(ERASER_SETTINGS_KEY);
    if (!raw) return DEFAULT_ERASER_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<EraserSettings>;
    return {
      size: typeof parsed.size === 'number' ? parsed.size : DEFAULT_ERASER_SETTINGS.size,
      confirmBeforeErase:
        typeof parsed.confirmBeforeErase === 'boolean'
          ? parsed.confirmBeforeErase
          : DEFAULT_ERASER_SETTINGS.confirmBeforeErase,
      autoSelectAfterErase:
        typeof parsed.autoSelectAfterErase === 'boolean'
          ? parsed.autoSelectAfterErase
          : DEFAULT_ERASER_SETTINGS.autoSelectAfterErase,
    };
  } catch {
    return DEFAULT_ERASER_SETTINGS;
  }
}

export const DEFAULT_LASER_SETTINGS: LaserSettings = {
  color: '#fa5252',
  size: 7,
  fadeMs: 650,
  glow: true,
};

const LASER_SETTINGS_KEY = 'sketchly:laser:v1';

function loadLaserSettings(): LaserSettings {
  try {
    const raw = localStorage.getItem(LASER_SETTINGS_KEY);
    if (!raw) return DEFAULT_LASER_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<LaserSettings>;
    return {
      color: typeof parsed.color === 'string' ? parsed.color : DEFAULT_LASER_SETTINGS.color,
      size: typeof parsed.size === 'number' ? parsed.size : DEFAULT_LASER_SETTINGS.size,
      fadeMs: typeof parsed.fadeMs === 'number' ? parsed.fadeMs : DEFAULT_LASER_SETTINGS.fadeMs,
      glow: typeof parsed.glow === 'boolean' ? parsed.glow : DEFAULT_LASER_SETTINGS.glow,
    };
  } catch {
    return DEFAULT_LASER_SETTINGS;
  }
}

export const MAX_HISTORY = 100;
export const MIN_SCALE = 0.1;
export const MAX_SCALE = 8;

export const DEFAULT_VIEWPORT: Viewport = { x: 0, y: 0, scale: 1 };

const THEME_KEY = 'sketchly:theme:v1';

function detectInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
  } catch {
    // Ignore storage errors.
  }
  return 'light';
}

interface Point {
  x: number;
  y: number;
}

export interface UndoToast {
  message: string;
  id: number;
}

const AUTOSAVE_KEY = 'sketchly:autosave:v1';

function loadAutosaveEnabled(): boolean {
  try {
    return localStorage.getItem(AUTOSAVE_KEY) !== '0';
  } catch {
    return true;
  }
}

interface BoardState {
  elements: ElementMap;
  selectedIds: string[];
  tool: Tool;
  toolLocked: boolean;
  toast: UndoToast | null;
  viewport: Viewport;
  defaultStyle: ElementStyle;
  clipboard: SketchElement[];
  saveStatus: SaveStatus;
  autosaveEnabled: boolean;
  theme: ThemeMode;
  laserSettings: LaserSettings;
  eraserSettings: EraserSettings;
  shortcutsOpen: boolean;
  /** Undo stack. Snapshots share unchanged elements, so this stays cheap. */
  past: ElementMap[];
  future: ElementMap[];

  setTool: (tool: Tool) => void;
  toggleToolLock: () => void;
  showToast: (message: string) => void;
  dismissToast: () => void;
  select: (ids: string[]) => void;
  toggleSelect: (id: string) => void;
  setDefaultStyle: (patch: Partial<ElementStyle>) => void;
  /** Updates default style AND applies the patch to all selected elements in one undo step. */
  applyStyle: (patch: Partial<ElementStyle>) => void;
  setSaveStatus: (status: SaveStatus) => void;
  setAutosaveEnabled: (enabled: boolean) => void;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setLaserSettings: (patch: Partial<LaserSettings>) => void;
  setEraserSettings: (patch: Partial<EraserSettings>) => void;
  setShortcutsOpen: (open: boolean) => void;

  setViewport: (viewport: Viewport) => void;
  /** Zoom around a screen-space point so it stays under the cursor. */
  zoomBy: (factor: number, center: Point) => void;
  resetZoom: (center: Point) => void;

  addElement: (element: SketchElement) => void;
  addElements: (elements: SketchElement[]) => void;
  /** One call = one undo step. Also updates any arrows bound to moved shapes. */
  updateElements: (patches: Record<string, Partial<SketchElement>>) => void;
  deleteSelected: () => void;
  deleteElementsByIds: (ids: string[]) => void;
  duplicateSelected: () => void;
  copySelected: () => void;
  pasteClipboard: () => void;
  nudgeSelected: (dx: number, dy: number) => void;
  rotateSelected: (deltaRadians: number) => void;
  resetSelectedRotation: () => void;
  toggleLockSelected: () => void;
  bringToFront: () => void;
  sendToBack: () => void;
  groupSelected: () => void;
  ungroupSelected: () => void;

  undo: () => void;
  redo: () => void;

  loadBoard: (elements: ElementMap, viewport: Viewport) => void;
  importElements: (elements: ElementMap) => void;
  applyTemplate: (elements: SketchElement[]) => void;
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

const pushHistory = (state: Pick<BoardState, 'past' | 'elements'>) => ({
  past: [...state.past, state.elements].slice(-MAX_HISTORY),
  future: [] as ElementMap[],
});

const pruneSelection = (ids: string[], elements: ElementMap) =>
  ids.filter((id) => elements[id] && !elements[id].isDeleted);

const initialTheme = detectInitialTheme();

export const useBoard = create<BoardState>()((set, get) => ({
  elements: {},
  selectedIds: [],
  tool: 'select',
  toolLocked: false,
  toast: null,
  viewport: DEFAULT_VIEWPORT,
  defaultStyle: {
    ...DEFAULT_STYLE,
    strokeColor: initialTheme === 'dark' ? '#f1f3f5' : DEFAULT_STYLE.strokeColor,
  },
  clipboard: [],
  saveStatus: 'saved',
  autosaveEnabled: loadAutosaveEnabled(),
  theme: initialTheme,
  laserSettings: loadLaserSettings(),
  eraserSettings: loadEraserSettings(),
  shortcutsOpen: false,
  past: [],
  future: [],

  setTool: (tool) => set({ tool }),

  toggleToolLock: () => set((s) => ({ toolLocked: !s.toolLocked })),

  showToast: (message) => set({ toast: { message, id: Date.now() } }),

  dismissToast: () => set({ toast: null }),

  select: (ids) => set({ selectedIds: ids }),

  toggleSelect: (id) =>
    set((s) => ({
      selectedIds: s.selectedIds.includes(id)
        ? s.selectedIds.filter((x) => x !== id)
        : [...s.selectedIds, id],
    })),

  setDefaultStyle: (patch) =>
    set((s) => ({ defaultStyle: { ...s.defaultStyle, ...patch } })),

  applyStyle: (patch) => {
    const { selectedIds, elements, updateElements, setDefaultStyle } = get();
    setDefaultStyle(patch);
    if (selectedIds.length === 0) return;
    const textMetricKeys =
      'fontSize' in patch || 'fontFamily' in patch || 'fontBold' in patch || 'fontItalic' in patch;
    const patches: Record<string, Partial<SketchElement>> = {};
    for (const id of selectedIds) {
      const el = elements[id];
      if (!el || el.isDeleted || el.locked) continue;
      if (textMetricKeys && el.type === 'text') {
        const nextFontSize = patch.fontSize ?? el.fontSize;
        const nextFamily = patch.fontFamily ?? el.fontFamily;
        const nextBold = patch.fontBold ?? el.fontBold;
        const nextItalic = patch.fontItalic ?? el.fontItalic;
        const measured = estimateTextSize(
          el.text ?? '',
          nextFontSize,
          nextBold,
          nextItalic,
          FONT_FAMILY_CSS[nextFamily] ?? FONT_FAMILY_CSS.sans,
        );
        patches[id] = { ...patch, width: measured.width, height: measured.height };
      } else {
        patches[id] = patch;
      }
    }
    updateElements(patches);
  },

  setSaveStatus: (saveStatus) => set({ saveStatus }),

  setAutosaveEnabled: (autosaveEnabled) => {
    try {
      localStorage.setItem(AUTOSAVE_KEY, autosaveEnabled ? '1' : '0');
    } catch {
      // Ignore storage errors.
    }
    set({ autosaveEnabled });
  },

  setTheme: (theme) => {
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Ignore storage errors.
    }
    set((s) => {
      const swapStroke =
        (theme === 'dark' && s.defaultStyle.strokeColor === '#1e1e1e') ||
        (theme === 'light' && s.defaultStyle.strokeColor === '#f1f3f5');
      return {
        theme,
        defaultStyle: swapStroke
          ? { ...s.defaultStyle, strokeColor: theme === 'dark' ? '#f1f3f5' : '#1e1e1e' }
          : s.defaultStyle,
      };
    });
  },

  toggleTheme: () => get().setTheme(get().theme === 'dark' ? 'light' : 'dark'),

  setLaserSettings: (patch) =>
    set((s) => {
      const next = { ...s.laserSettings, ...patch };
      try {
        localStorage.setItem(LASER_SETTINGS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors.
      }
      return { laserSettings: next };
    }),

  setEraserSettings: (patch) =>
    set((s) => {
      const next = { ...s.eraserSettings, ...patch };
      try {
        localStorage.setItem(ERASER_SETTINGS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors.
      }
      return { eraserSettings: next };
    }),

  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),

  setViewport: (viewport) => set({ viewport }),

  zoomBy: (factor, center) =>
    set((s) => {
      const scale = clamp(s.viewport.scale * factor, MIN_SCALE, MAX_SCALE);
      if (scale === s.viewport.scale) return s;
      const ratio = scale / s.viewport.scale;
      return {
        viewport: {
          scale,
          x: center.x - (center.x - s.viewport.x) * ratio,
          y: center.y - (center.y - s.viewport.y) * ratio,
        },
      };
    }),

  resetZoom: (center) => get().zoomBy(1 / get().viewport.scale, center),

  addElement: (element) =>
    set((s) => ({
      elements: { ...s.elements, [element.id]: element },
      ...pushHistory(s),
    })),

  addElements: (newElements) => {
    if (newElements.length === 0) return;
    set((s) => {
      const next = { ...s.elements };
      for (const el of newElements) next[el.id] = el;
      return { elements: next, ...pushHistory(s) };
    });
  },

  updateElements: (patches) =>
    set((s) => {
      const arrowPatches = computeBoundArrowPatches(s.elements, patches);
      const mergedPatches: Record<string, Partial<SketchElement>> = { ...patches };
      for (const [id, patch] of Object.entries(arrowPatches)) {
        mergedPatches[id] = { ...mergedPatches[id], ...patch };
      }
      const next = { ...s.elements };
      const now = Date.now();
      let changed = false;
      for (const [id, patch] of Object.entries(mergedPatches)) {
        const el = next[id];
        if (!el || el.isDeleted) continue;
        next[id] = { ...el, ...patch, version: el.version + 1, updatedAt: now };
        changed = true;
      }
      return changed ? { elements: next, ...pushHistory(s) } : s;
    }),

  deleteSelected: () => {
    const { selectedIds, elements, deleteElementsByIds } = get();
    const deletable = selectedIds.filter((id) => !elements[id]?.locked);
    if (deletable.length === 0) return;
    deleteElementsByIds(deletable);
  },

  deleteElementsByIds: (ids) => {
    if (ids.length === 0) return;
    const { elements } = get();
    const patches: Record<string, Partial<SketchElement>> = {};
    let count = 0;
    for (const id of ids) {
      const el = elements[id];
      if (!el || el.isDeleted || el.locked) continue;
      patches[id] = { isDeleted: true };
      count += 1;
    }
    if (count === 0) return;
    get().updateElements(patches);
    const label = count === 1 ? '1 item deleted' : `${count} items deleted`;
    set((s) => ({
      selectedIds: pruneSelection(s.selectedIds, get().elements),
      toast: { message: label, id: Date.now() },
    }));
  },

  nudgeSelected: (dx, dy) => {
    const { selectedIds, elements, updateElements } = get();
    if (selectedIds.length === 0) return;
    const patches: Record<string, Partial<SketchElement>> = {};
    for (const id of selectedIds) {
      const el = elements[id];
      if (el && !el.isDeleted && !el.locked) {
        patches[id] = { x: el.x + dx, y: el.y + dy };
      }
    }
    updateElements(patches);
  },

  rotateSelected: (deltaRadians) => {
    const { selectedIds, elements, updateElements } = get();
    if (selectedIds.length === 0) return;
    const patches: Record<string, Partial<SketchElement>> = {};
    for (const id of selectedIds) {
      const el = elements[id];
      if (el && !el.isDeleted && !el.locked) {
        patches[id] = isLinearElement(el)
          ? rotateLinearElement(el, deltaRadians)
          : { angle: normalizeRadians(el.angle + deltaRadians) };
      }
    }
    updateElements(patches);
  },

  resetSelectedRotation: () => {
    const { selectedIds, elements, updateElements } = get();
    if (selectedIds.length === 0) return;
    const patches: Record<string, Partial<SketchElement>> = {};
    for (const id of selectedIds) {
      const el = elements[id];
      if (el && !el.isDeleted && !el.locked) {
        patches[id] = resetElementOrientation(el);
      }
    }
    if (Object.keys(patches).length === 0) return;
    updateElements(patches);
  },

  toggleLockSelected: () => {
    const { selectedIds, elements, updateElements } = get();
    if (selectedIds.length === 0) return;
    const anyUnlocked = selectedIds.some((id) => elements[id] && !elements[id].locked);
    const patches: Record<string, Partial<SketchElement>> = {};
    for (const id of selectedIds) {
      const el = elements[id];
      if (el && !el.isDeleted) patches[id] = { locked: anyUnlocked };
    }
    updateElements(patches);
  },

  duplicateSelected: () => {
    const { elements, selectedIds, addElements } = get();
    const sources = selectedIds
      .map((id) => elements[id])
      .filter((el): el is SketchElement => Boolean(el && !el.isDeleted));
    if (sources.length === 0) return;
    const clones = cloneElementsWithOffset(sources, 16);
    addElements(clones);
    set({ selectedIds: clones.map((c) => c.id) });
  },

  copySelected: () => {
    const { elements, selectedIds } = get();
    const sources = selectedIds
      .map((id) => elements[id])
      .filter((el): el is SketchElement => Boolean(el && !el.isDeleted))
      .map((el) => ({
        ...el,
        points: el.points ? [...el.points] : undefined,
        pressures: el.pressures ? [...el.pressures] : undefined,
        groupIds: el.groupIds ? [...el.groupIds] : undefined,
      }));
    if (sources.length > 0) set({ clipboard: sources });
  },

  pasteClipboard: () => {
    const { clipboard, addElements } = get();
    if (clipboard.length === 0) return;
    const clones = cloneElementsWithOffset(clipboard, 16);
    addElements(clones);
    set({ selectedIds: clones.map((c) => c.id), clipboard: clones });
  },

  bringToFront: () => {
    const { selectedIds, elements, updateElements } = get();
    if (selectedIds.length === 0) return;
    const ordered = selectedIds
      .map((id) => elements[id])
      .filter((el): el is SketchElement => Boolean(el && !el.isDeleted && !el.locked))
      .sort((a, b) => (a.zIndex < b.zIndex ? -1 : a.zIndex > b.zIndex ? 1 : 0));
    if (ordered.length === 0) return;
    const patches: Record<string, Partial<SketchElement>> = {};
    for (const el of ordered) patches[el.id] = { zIndex: nextZIndex() };
    updateElements(patches);
  },

  sendToBack: () => {
    const { selectedIds, elements, updateElements } = get();
    if (selectedIds.length === 0) return;
    const ordered = selectedIds
      .map((id) => elements[id])
      .filter((el): el is SketchElement => Boolean(el && !el.isDeleted && !el.locked))
      .sort((a, b) => (a.zIndex > b.zIndex ? -1 : a.zIndex < b.zIndex ? 1 : 0));
    if (ordered.length === 0) return;
    const snapshot = { ...elements };
    const patches: Record<string, Partial<SketchElement>> = {};
    for (const el of ordered) {
      const z = nextMinZIndex(snapshot);
      patches[el.id] = { zIndex: z };
      snapshot[el.id] = { ...el, zIndex: z };
    }
    updateElements(patches);
  },

  groupSelected: () => {
    const { selectedIds, elements, updateElements } = get();
    const unlockedIds = selectedIds.filter((id) => {
      const el = elements[id];
      return Boolean(el && !el.isDeleted && !el.locked);
    });
    if (unlockedIds.length < 2) return;
    const groupId = `g_${nanoid(8)}`;
    const patches: Record<string, Partial<SketchElement>> = {};
    for (const id of unlockedIds) {
      const el = elements[id];
      if (!el || el.isDeleted || el.locked) continue;
      const existing = el.groupIds ?? [];
      patches[id] = { groupIds: [groupId, ...existing] };
    }
    updateElements(patches);
  },

  ungroupSelected: () => {
    const { selectedIds, elements, updateElements } = get();
    const patches: Record<string, Partial<SketchElement>> = {};
    for (const id of selectedIds) {
      const el = elements[id];
      if (!el || el.isDeleted || el.locked || !el.groupIds || el.groupIds.length === 0) continue;
      patches[id] = { groupIds: el.groupIds.slice(1) };
    }
    if (Object.keys(patches).length > 0) updateElements(patches);
  },

  undo: () =>
    set((s) => {
      const previous = s.past.at(-1);
      if (!previous) return s;
      return {
        elements: previous,
        past: s.past.slice(0, -1),
        future: [...s.future, s.elements],
        selectedIds: pruneSelection(s.selectedIds, previous),
      };
    }),

  redo: () =>
    set((s) => {
      const next = s.future.at(-1);
      if (!next) return s;
      return {
        elements: next,
        past: [...s.past, s.elements],
        future: s.future.slice(0, -1),
        selectedIds: pruneSelection(s.selectedIds, next),
      };
    }),

  loadBoard: (elements, viewport) =>
    set({ elements, viewport, selectedIds: [], past: [], future: [] }),

  importElements: (incoming) => {
    syncZIndexCounter(incoming);
    set((s) => ({
      elements: incoming,
      selectedIds: [],
      ...pushHistory(s),
    }));
  },

  applyTemplate: (templateElements) => {
    if (templateElements.length === 0) return;
    set((s) => {
      const next: ElementMap = { ...s.elements };
      for (const el of templateElements) next[el.id] = el;
      return {
        elements: next,
        selectedIds: templateElements.map((el) => el.id),
        tool: 'select',
        ...pushHistory(s),
      };
    });
  },
}));
