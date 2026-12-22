import type { ElementMap, Geometry, SketchElement, Viewport } from './types';

export function boxFromPoints(x1: number, y1: number, x2: number, y2: number): Geometry {
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
  };
}

/** Axis-aligned bounding box in canvas coordinates, accounting for rotation. */
export function elementBounds(el: SketchElement): Geometry {
  if (!el.angle) {
    return { x: el.x, y: el.y, width: el.width, height: el.height };
  }
  const cx = el.x + el.width / 2;
  const cy = el.y + el.height / 2;
  const cos = Math.abs(Math.cos(el.angle));
  const sin = Math.abs(Math.sin(el.angle));
  const width = el.width * cos + el.height * sin;
  const height = el.width * sin + el.height * cos;
  return { x: cx - width / 2, y: cy - height / 2, width, height };
}

export function boxesIntersect(a: Geometry, b: Geometry): boolean {
  return (
    a.x <= b.x + b.width &&
    a.x + a.width >= b.x &&
    a.y <= b.y + b.height &&
    a.y + a.height >= b.y
  );
}

/** Returns IDs of all non-deleted elements intersecting the marquee box. */
export function elementsInBox(elements: ElementMap, box: Geometry): string[] {
  const hits: string[] = [];
  for (const el of Object.values(elements)) {
    if (el.isDeleted) continue;
    if (boxesIntersect(elementBounds(el), box)) hits.push(el.id);
  }
  return hits;
}

/**
 * Filter a sorted element list to those overlapping the visible viewport.
 * Keeps pan/zoom smooth even with 1,000+ elements.
 */
export function cullToViewport(
  elements: SketchElement[],
  viewport: Viewport,
  stageWidth: number,
  stageHeight: number,
  padding = 120,
): SketchElement[] {
  const viewBox: Geometry = {
    x: -viewport.x / viewport.scale - padding,
    y: -viewport.y / viewport.scale - padding,
    width: stageWidth / viewport.scale + padding * 2,
    height: stageHeight / viewport.scale + padding * 2,
  };
  return elements.filter((el) => boxesIntersect(elementBounds(el), viewBox));
}

/**
 * Normalize a flat points array so its bounding box starts at (0, 0).
 * Returns the world offset (minX, minY), dimensions, and shifted points.
 */
export function normalizePoints(points: number[]): {
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  points: number[];
} {
  if (points.length < 2) {
    return { offsetX: 0, offsetY: 0, width: 1, height: 1, points: [0, 0] };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    const px = points[i];
    const py = points[i + 1];
    if (px < minX) minX = px;
    if (py < minY) minY = py;
    if (px > maxX) maxX = px;
    if (py > maxY) maxY = py;
  }
  const shifted = new Array<number>(points.length);
  for (let i = 0; i < points.length; i += 2) {
    shifted[i] = points[i] - minX;
    shifted[i + 1] = points[i + 1] - minY;
  }
  return {
    offsetX: minX,
    offsetY: minY,
    width: Math.max(maxX - minX, 1),
    height: Math.max(maxY - minY, 1),
    points: shifted,
  };
}

/** Distance from point (px, py) to line segment (x1, y1)-(x2, y2). */
export function distanceToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/** Hit-test an element against a canvas point (used by eraser). */
export function hitTestElement(el: SketchElement, px: number, py: number, tolerance = 12): boolean {
  if (el.isDeleted) return false;
  if (el.type === 'line' || el.type === 'arrow' || el.type === 'freedraw') {
    const pts = el.points;
    if (!pts || pts.length < 4) return false;
    const hitTol = Math.max(tolerance, el.strokeWidth / 2 + 6);
    for (let i = 0; i < pts.length - 2; i += 2) {
      if (
        distanceToSegment(
          px,
          py,
          el.x + pts[i],
          el.y + pts[i + 1],
          el.x + pts[i + 2],
          el.y + pts[i + 3],
        ) <= hitTol
      ) {
        return true;
      }
    }
    return false;
  }

  // Transform point into element's local unrotated space.
  const cx = el.x + el.width / 2;
  const cy = el.y + el.height / 2;
  const cos = Math.cos(-el.angle);
  const sin = Math.sin(-el.angle);
  const lx = (px - cx) * cos - (py - cy) * sin + el.width / 2;
  const ly = (px - cx) * sin + (py - cy) * cos + el.height / 2;

  return (
    lx >= -tolerance &&
    lx <= el.width + tolerance &&
    ly >= -tolerance &&
    ly <= el.height + tolerance
  );
}

let measureCtx: CanvasRenderingContext2D | null | undefined;

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (measureCtx !== undefined) return measureCtx;
  if (typeof document === 'undefined') {
    measureCtx = null;
    return null;
  }
  const canvas = document.createElement('canvas');
  measureCtx = canvas.getContext('2d');
  return measureCtx;
}

/**
 * Measure text box size accurately using Canvas 2D measureText in browsers
 * (with a safe fallback in Node/Vitest). Fits tightly to content with minimal padding.
 */
export function estimateTextSize(
  text: string,
  fontSize: number,
  fontBold = false,
  fontItalic = false,
  fontFamilyCss = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
): { width: number; height: number } {
  const lines = text.split('\n');
  const lineHeight = fontSize * 1.25;
  const ctx = getMeasureContext();

  if (ctx) {
    const style = fontItalic ? 'italic ' : '';
    const weight = fontBold ? '700 ' : '400 ';
    ctx.font = `${style}${weight}${fontSize}px ${fontFamilyCss}`;
    let maxWidth = 0;
    for (const line of lines) {
      const m = ctx.measureText(line || ' ');
      if (m.width > maxWidth) maxWidth = m.width;
    }
    const italicPad = fontItalic ? Math.ceil(fontSize * 0.16) : 0;
    return {
      width: Math.max(Math.ceil(fontSize * 0.4), Math.ceil(maxWidth) + 4 + italicPad),
      height: Math.max(Math.ceil(lineHeight), Math.ceil(lines.length * lineHeight)),
    };
  }

  const maxLen = Math.max(1, ...lines.map((l) => l.length));
  const charRatio = fontBold ? 0.56 : 0.48;
  return {
    width: Math.max(Math.ceil(fontSize * 0.5), Math.ceil(maxLen * fontSize * charRatio) + 4),
    height: Math.max(Math.ceil(lineHeight), Math.ceil(lines.length * lineHeight)),
  };
}

