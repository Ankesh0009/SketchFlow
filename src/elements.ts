import { nanoid } from 'nanoid';
import type {
  ElementMap,
  ElementStyle,
  ElementType,
  FontFamily,
  Geometry,
  SketchElement,
  StrokeStyle,
} from './types';

export const FONT_FAMILY_CSS: Record<FontFamily, string> = {
  sans: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  serif: "Georgia, 'Times New Roman', Times, serif",
  mono: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
  hand: "'Segoe Print', 'Bradley Hand', 'Marker Felt', 'Comic Sans MS', cursive",
};

export const FONT_OPTIONS: { value: FontFamily; label: string }[] = [
  { value: 'sans', label: 'Sans' },
  { value: 'serif', label: 'Serif' },
  { value: 'mono', label: 'Mono' },
  { value: 'hand', label: 'Hand' },
];

export const STROKE_COLORS = [
  '#1e1e1e',
  '#e03131',
  '#2f9e44',
  '#1971c2',
  '#f08c00',
  '#7048e8',
] as const;

export const FILL_COLORS = [
  'transparent',
  '#ffc9c9',
  '#b2f2bb',
  '#a5d8ff',
  '#ffec99',
  '#d0bfff',
  '#e9ecef',
] as const;

export const STROKE_WIDTHS = [2, 4, 6] as const;
export const FONT_SIZES = [16, 22, 30] as const;

export const DEFAULT_STYLE: ElementStyle = {
  strokeColor: '#1e1e1e',
  fillColor: 'transparent',
  strokeWidth: 2,
  strokeStyle: 'solid',
  opacity: 100,
  roughness: 0,
  fontSize: 22,
  fontFamily: 'sans',
  fontBold: false,
  fontItalic: false,
  fontUnderline: false,
  textAlign: 'left',
  textAnimation: 'none',
};

export function dashForStyle(style: StrokeStyle, strokeWidth: number): number[] | undefined {
  if (style === 'dashed') return [strokeWidth * 4, strokeWidth * 2.5];
  if (style === 'dotted') return [strokeWidth, strokeWidth * 2.2];
  return undefined;
}

export function randomSeed(): number {
  return Math.floor(Math.random() * 2147483647) + 1;
}

let zCounter = 0;

export function nextZIndex(): string {
  zCounter += 1;
  return String(zCounter).padStart(10, '0');
}

export function nextMinZIndex(elements: ElementMap): string {
  let min = zCounter;
  for (const el of Object.values(elements)) {
    const n = Number.parseInt(el.zIndex, 10);
    if (Number.isFinite(n) && n < min) min = n;
  }
  const value = min - 1;
  return value < 0 ? `-${String(Math.abs(value)).padStart(10, '0')}` : String(value).padStart(10, '0');
}

/** Call after loading a saved board so new elements stack on top. */
export function syncZIndexCounter(elements: ElementMap): void {
  for (const el of Object.values(elements)) {
    const n = Number.parseInt(el.zIndex, 10);
    if (Number.isFinite(n) && n > zCounter) zCounter = n;
  }
}

export function createElement(
  type: ElementType,
  geometry: Geometry,
  overrides: Partial<SketchElement> = {},
): SketchElement {
  const isLinear = type === 'line' || type === 'arrow';
  return {
    id: nanoid(),
    type,
    ...geometry,
    angle: 0,
    ...DEFAULT_STYLE,
    seed: randomSeed(),
    zIndex: nextZIndex(),
    isDeleted: false,
    version: 1,
    updatedAt: Date.now(),
    ...(isLinear ? { startBinding: null, endBinding: null } : {}),
    ...overrides,
  };
}

/** Non-deleted elements in paint order (bottom to top). */
export function visibleElements(elements: ElementMap): SketchElement[] {
  return Object.values(elements)
    .filter((el) => !el.isDeleted)
    .sort((a, b) => (a.zIndex < b.zIndex ? -1 : a.zIndex > b.zIndex ? 1 : 0));
}

export function cloneElementsWithOffset(
  sources: SketchElement[],
  offset = 16,
): SketchElement[] {
  const now = Date.now();
  return sources.map((el) => ({
    ...el,
    id: nanoid(),
    x: el.x + offset,
    y: el.y + offset,
    points: el.points ? [...el.points] : undefined,
    pressures: el.pressures ? [...el.pressures] : undefined,
    startBinding: el.type === 'line' || el.type === 'arrow' ? null : el.startBinding,
    endBinding: el.type === 'line' || el.type === 'arrow' ? null : el.endBinding,
    seed: randomSeed(),
    zIndex: nextZIndex(),
    isDeleted: false,
    version: 1,
    updatedAt: now,
  }));
}
