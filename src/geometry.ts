import type { ElementMap, Geometry, SketchElement, Viewport } from './types';

export function boxFromPoints(x1: number, y1: number, x2: number, y2: number): Geometry {
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
  };
}

export function isLinearElement(el: Pick<SketchElement, 'type'>): boolean {
  return el.type === 'line' || el.type === 'arrow';
}

const TAU = Math.PI * 2;
const CARDINAL_EPS = 1e-10;

/** Wrap an angle into [0, 2π). 360° → 0, 450° → 90°, -90° → 270°. */
export function normalizeRadians(angle: number): number {
  if (!Number.isFinite(angle) || angle === 0) return 0;
  let wrapped = angle % TAU;
  if (wrapped < 0) wrapped += TAU;
  if (wrapped === 0 || Math.abs(wrapped - TAU) < CARDINAL_EPS) return 0;
  return wrapped;
}

/** Display degrees in [0, 360). */
export function normalizeDegrees(radians: number): number {
  const rounded = Math.round((normalizeRadians(radians) * 180) / Math.PI) % 360;
  return rounded < 0 ? rounded + 360 : rounded;
}

function cardinalAngle(angle: number): 0 | 1 | 2 | 3 | null {
  const wrapped = normalizeRadians(angle);
  if (wrapped === 0) return 0;
  if (Math.abs(wrapped - Math.PI / 2) < CARDINAL_EPS) return 1;
  if (Math.abs(wrapped - Math.PI) < CARDINAL_EPS) return 2;
  if (Math.abs(wrapped - (3 * Math.PI) / 2) < CARDINAL_EPS) return 3;
  return null;
}

export function rotateAround(
  px: number,
  py: number,
  cx: number,
  cy: number,
  angle: number,
): { x: number; y: number } {
  const cardinal = cardinalAngle(angle);
  const dx = px - cx;
  const dy = py - cy;
  if (cardinal === 0) return { x: px, y: py };
  if (cardinal === 1) return { x: cx - dy, y: cy + dx };
  if (cardinal === 2) return { x: cx - dx, y: cy - dy };
  if (cardinal === 3) return { x: cx + dy, y: cy - dx };
  if (!angle) return { x: px, y: py };
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
}

export function elementCenter(el: SketchElement): { x: number; y: number } {
  return { x: el.x + el.width / 2, y: el.y + el.height / 2 };
}

/** Map a world point into the element's unrotated local space. */
export function toElementLocal(
  el: SketchElement,
  px: number,
  py: number,
): { x: number; y: number } {
  const { x: cx, y: cy } = elementCenter(el);
  const local = rotateAround(px, py, cx, cy, -el.angle);
  return { x: local.x - el.x, y: local.y - el.y };
}

export function freedrawWorldPoints(el: SketchElement): number[] {
  const pts = el.points ?? [];
  if (!normalizeRadians(el.angle) || pts.length < 2) {
    const world = new Array<number>(pts.length);
    for (let i = 0; i < pts.length; i += 2) {
      world[i] = el.x + pts[i];
      world[i + 1] = el.y + pts[i + 1];
    }
    return world;
  }
  const { x: cx, y: cy } = elementCenter(el);
  const world = new Array<number>(pts.length);
  for (let i = 0; i < pts.length; i += 2) {
    const rotated = rotateAround(el.x + pts[i], el.y + pts[i + 1], cx, cy, el.angle);
    world[i] = rotated.x;
    world[i + 1] = rotated.y;
  }
  return world;
}

/** Displayed orientation in radians. Lines and arrows use endpoint geometry. */
export function elementAngleRadians(el: SketchElement): number {
  return isLinearElement(el) ? linearAngleRadians(el) : normalizeRadians(el.angle);
}

/**
 * Restore an element to its unrotated orientation.
 * Lines and arrows become horizontal while keeping centre and length.
 * Other types keep position, size and content, and clear the stored angle.
 */
export function resetElementOrientation(
  el: SketchElement,
): Partial<SketchElement> {
  if (isLinearElement(el)) return setLinearAngle(el, 0);
  return { angle: 0 };
}

/** Rotated corner handles of a box-like element, in canvas coordinates. */
export function elementCornerHandles(el: SketchElement): { x: number; y: number }[] {
  const { x: cx, y: cy } = elementCenter(el);
  const corners = [
    { x: el.x, y: el.y },
    { x: el.x + el.width, y: el.y },
    { x: el.x + el.width, y: el.y + el.height },
    { x: el.x, y: el.y + el.height },
  ];
  if (!normalizeRadians(el.angle) || isLinearElement(el)) return corners;
  return corners.map((corner) => rotateAround(corner.x, corner.y, cx, cy, el.angle));
}

/** World-space endpoints for a line or arrow, including any stored Konva angle. */
export function linearWorldEndpoints(el: SketchElement): {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
} {
  const pts = el.points ?? [0, 0, el.width, el.height];
  let x1 = el.x + pts[0];
  let y1 = el.y + pts[1];
  let x2 = el.x + pts[pts.length - 2];
  let y2 = el.y + pts[pts.length - 1];
  if (normalizeRadians(el.angle)) {
    const cx = el.x + el.width / 2;
    const cy = el.y + el.height / 2;
    const start = rotateAround(x1, y1, cx, cy, el.angle);
    const end = rotateAround(x2, y2, cx, cy, el.angle);
    x1 = start.x;
    y1 = start.y;
    x2 = end.x;
    y2 = end.y;
  }
  return { x1, y1, x2, y2 };
}

/** Directed line angle in radians, using canvas coordinates (0 = right, positive = clockwise). */
export function linearAngleRadians(el: SketchElement): number {
  const { x1, y1, x2, y2 } = linearWorldEndpoints(el);
  return Math.atan2(y2 - y1, x2 - x1);
}

function linearPatchFromWorld(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): Pick<SketchElement, 'x' | 'y' | 'width' | 'height' | 'points' | 'angle'> {
  const norm = normalizePoints([x1, y1, x2, y2]);
  return {
    x: norm.offsetX,
    y: norm.offsetY,
    width: norm.width,
    height: norm.height,
    points: norm.points,
    angle: 0,
  };
}

/** Convert a stored line angle into endpoint geometry and clear the Konva transform. */
export function bakeLinearAngle(
  el: SketchElement,
): Pick<SketchElement, 'x' | 'y' | 'width' | 'height' | 'points' | 'angle'> | null {
  if (!isLinearElement(el) || !el.angle) return null;
  const { x1, y1, x2, y2 } = linearWorldEndpoints(el);
  return linearPatchFromWorld(x1, y1, x2, y2);
}

/** Rotate a line or arrow around its centre and store the result in its endpoints. */
export function rotateLinearElement(
  el: SketchElement,
  deltaRadians: number,
): Pick<SketchElement, 'x' | 'y' | 'width' | 'height' | 'points' | 'angle'> {
  const { x1, y1, x2, y2 } = linearWorldEndpoints(el);
  if (normalizeRadians(deltaRadians) === 0) {
    return linearPatchFromWorld(x1, y1, x2, y2);
  }
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  const start = rotateAround(x1, y1, cx, cy, deltaRadians);
  const end = rotateAround(x2, y2, cx, cy, deltaRadians);
  return linearPatchFromWorld(start.x, start.y, end.x, end.y);
}

/** Set a line or arrow to an absolute directed angle from centre, length, and heading. */
export function setLinearAngle(
  el: SketchElement,
  targetRadians: number,
): Pick<SketchElement, 'x' | 'y' | 'width' | 'height' | 'points' | 'angle'> {
  const { x1, y1, x2, y2 } = linearWorldEndpoints(el);
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  const length = Math.hypot(x2 - x1, y2 - y1);
  if (length === 0) return linearPatchFromWorld(x1, y1, x2, y2);
  const dir = rotateAround(1, 0, 0, 0, targetRadians);
  const hx = (dir.x * length) / 2;
  const hy = (dir.y * length) / 2;
  return linearPatchFromWorld(cx - hx, cy - hy, cx + hx, cy + hy);
}

function boundsFromPoints(points: number[]): Geometry {
  const box = normalizePoints(points);
  return {
    x: box.offsetX,
    y: box.offsetY,
    width: box.width,
    height: box.height,
  };
}

/** Axis-aligned bounding box in canvas coordinates, accounting for rotation. */
export function elementBounds(el: SketchElement): Geometry {
  if (isLinearElement(el)) {
    const { x1, y1, x2, y2 } = linearWorldEndpoints(el);
    const box = boxFromPoints(x1, y1, x2, y2);
    return {
      x: box.x,
      y: box.y,
      width: Math.max(box.width, 1),
      height: Math.max(box.height, 1),
    };
  }
  if (el.type === 'freedraw') {
    const world = freedrawWorldPoints(el);
    if (world.length >= 2) return boundsFromPoints(world);
  }
  if (!normalizeRadians(el.angle)) {
    return { x: el.x, y: el.y, width: el.width, height: el.height };
  }
  const { x: cx, y: cy } = elementCenter(el);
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
  if (el.type === 'line' || el.type === 'arrow') {
    const { x1, y1, x2, y2 } = linearWorldEndpoints(el);
    const hitTol = Math.max(tolerance, el.strokeWidth / 2 + 6);
    return distanceToSegment(px, py, x1, y1, x2, y2) <= hitTol;
  }

  if (el.type === 'freedraw') {
    const pts = el.points;
    if (!pts || pts.length < 4) return false;
    const hitTol = Math.max(tolerance, el.strokeWidth / 2 + 6);
    const local = toElementLocal(el, px, py);
    for (let i = 0; i < pts.length - 2; i += 2) {
      if (distanceToSegment(local.x, local.y, pts[i], pts[i + 1], pts[i + 2], pts[i + 3]) <= hitTol) {
        return true;
      }
    }
    return false;
  }

  const local = toElementLocal(el, px, py);
  if (el.type === 'ellipse') {
    const hw = Math.max(1, el.width / 2) + tolerance;
    const hh = Math.max(1, el.height / 2) + tolerance;
    const nx = (local.x - el.width / 2) / hw;
    const ny = (local.y - el.height / 2) / hh;
    return nx * nx + ny * ny <= 1;
  }
  if (el.type === 'diamond') {
    const hw = Math.max(1, el.width / 2) + tolerance;
    const hh = Math.max(1, el.height / 2) + tolerance;
    return Math.abs(local.x - el.width / 2) / hw + Math.abs(local.y - el.height / 2) / hh <= 1;
  }

  return (
    local.x >= -tolerance &&
    local.x <= el.width + tolerance &&
    local.y >= -tolerance &&
    local.y <= el.height + tolerance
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

