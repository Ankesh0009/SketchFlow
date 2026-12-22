import { normalizePoints } from './geometry';
import type { ElementBinding, ElementMap, ElementType, SketchElement } from './types';

const BINDABLE_TYPES = new Set<ElementType>(['rectangle', 'ellipse', 'diamond', 'sticky', 'frame']);

export interface Point {
  x: number;
  y: number;
}

export function isBindable(el: SketchElement): boolean {
  return !el.isDeleted && BINDABLE_TYPES.has(el.type);
}

export function elementCenter(el: SketchElement): Point {
  return { x: el.x + el.width / 2, y: el.y + el.height / 2 };
}

/**
 * Compute the point on the target shape's boundary facing `towards`.
 * Handles rectangles/sticky/frames, ellipses, and diamonds.
 */
export function edgeAnchorPoint(target: SketchElement, towards: Point, gap = 4): Point {
  const cx = target.x + target.width / 2;
  const cy = target.y + target.height / 2;
  const dx = towards.x - cx;
  const dy = towards.y - cy;

  if (dx === 0 && dy === 0) {
    return { x: cx, y: target.y - gap };
  }

  const hw = Math.max(1, target.width / 2);
  const hh = Math.max(1, target.height / 2);

  if (target.type === 'ellipse') {
    const scale = 1 / Math.hypot(dx / hw, dy / hh);
    const len = Math.hypot(dx, dy);
    const gx = (dx / len) * gap;
    const gy = (dy / len) * gap;
    return { x: cx + dx * scale + gx, y: cy + dy * scale + gy };
  }

  if (target.type === 'diamond') {
    const scale = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
    const len = Math.hypot(dx, dy);
    const gx = (dx / len) * gap;
    const gy = (dy / len) * gap;
    return { x: cx + dx * scale + gx, y: cy + dy * scale + gy };
  }

  // Rectangle, sticky, frame: ray-box intersection.
  const tx = dx === 0 ? Infinity : hw / Math.abs(dx);
  const ty = dy === 0 ? Infinity : hh / Math.abs(dy);
  const t = Math.min(tx, ty);
  const len = Math.hypot(dx, dy);
  const gx = (dx / len) * gap;
  const gy = (dy / len) * gap;
  return { x: cx + dx * t + gx, y: cy + dy * t + gy };
}

/** Find the closest bindable shape within `threshold` canvas units of `point`. */
export function findBindTarget(
  elements: ElementMap,
  point: Point,
  excludeId?: string,
  threshold = 24,
): { element: SketchElement; binding: ElementBinding; anchor: Point } | null {
  let best: { el: SketchElement; dist: number } | null = null;

  for (const el of Object.values(elements)) {
    if (!isBindable(el) || el.id === excludeId) continue;
    const inside =
      point.x >= el.x - threshold &&
      point.x <= el.x + el.width + threshold &&
      point.y >= el.y - threshold &&
      point.y <= el.y + el.height + threshold;
    if (!inside) continue;

    // Prefer smaller shapes when nested (e.g., shape inside a frame).
    const area = el.width * el.height;
    if (!best || area < best.el.width * best.el.height) {
      best = { el, dist: 0 };
    }
  }

  if (!best) return null;
  const anchor = edgeAnchorPoint(best.el, point, 2);
  return {
    element: best.el,
    binding: { elementId: best.el.id, focus: 0, gap: 4 },
    anchor,
  };
}

/**
 * Given a set of moved/resized element IDs and their proposed patches,
 * compute follow-up patches for any bound arrows or lines so they stay attached.
 */
export function computeBoundArrowPatches(
  elements: ElementMap,
  movedPatches: Record<string, Partial<SketchElement>>,
): Record<string, Partial<SketchElement>> {
  const movedIds = new Set(Object.keys(movedPatches));
  if (movedIds.size === 0) return {};

  // Build projected view of elements after movedPatches apply.
  const projected: ElementMap = { ...elements };
  for (const [id, patch] of Object.entries(movedPatches)) {
    const base = elements[id];
    if (base) projected[id] = { ...base, ...patch };
  }

  const arrowPatches: Record<string, Partial<SketchElement>> = {};

  for (const el of Object.values(projected)) {
    if (el.isDeleted || el.locked || (el.type !== 'arrow' && el.type !== 'line')) continue;
    const startId = el.startBinding?.elementId;
    const endId = el.endBinding?.elementId;
    const startMoved = Boolean(startId && movedIds.has(startId));
    const endMoved = Boolean(endId && movedIds.has(endId));
    if (!startMoved && !endMoved) continue;
    // Skip if arrow itself was dragged along as part of a multi-selection.
    if (movedIds.has(el.id)) continue;

    const pts = el.points ?? [0, 0, el.width, el.height];
    if (pts.length < 4) continue;

    let x1 = el.x + pts[0];
    let y1 = el.y + pts[1];
    let x2 = el.x + pts[pts.length - 2];
    let y2 = el.y + pts[pts.length - 1];

    const startTarget = startId ? projected[startId] : undefined;
    const endTarget = endId ? projected[endId] : undefined;

    if (startTarget && !startTarget.isDeleted) {
      const towards = endTarget && !endTarget.isDeleted ? elementCenter(endTarget) : { x: x2, y: y2 };
      const p = edgeAnchorPoint(startTarget, towards, el.startBinding?.gap ?? 4);
      x1 = p.x;
      y1 = p.y;
    }

    if (endTarget && !endTarget.isDeleted) {
      const towards = startTarget && !startTarget.isDeleted ? elementCenter(startTarget) : { x: x1, y: y1 };
      const p = edgeAnchorPoint(endTarget, towards, el.endBinding?.gap ?? 4);
      x2 = p.x;
      y2 = p.y;
    }

    const norm = normalizePoints([x1, y1, x2, y2]);
    arrowPatches[el.id] = {
      x: norm.offsetX,
      y: norm.offsetY,
      width: norm.width,
      height: norm.height,
      points: norm.points,
    };
  }

  return arrowPatches;
}

