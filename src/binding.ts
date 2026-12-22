import { linearWorldEndpoints, normalizePoints } from './geometry';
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

function rotateAround(px: number, py: number, cx: number, cy: number, angle: number): Point {
  if (!angle) return { x: px, y: py };
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = px - cx;
  const dy = py - cy;
  return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
}

/** Map a world point into the shape's unrotated local space (origin at top-left). */
function toLocalPoint(el: SketchElement, point: Point): Point {
  const cx = el.x + el.width / 2;
  const cy = el.y + el.height / 2;
  const unrotated = rotateAround(point.x, point.y, cx, cy, -el.angle);
  return { x: unrotated.x - el.x, y: unrotated.y - el.y };
}

function halfSize(el: SketchElement): { hw: number; hh: number; cx: number; cy: number } {
  return {
    hw: Math.max(1, el.width / 2),
    hh: Math.max(1, el.height / 2),
    cx: el.width / 2,
    cy: el.height / 2,
  };
}

function rectangleBoundaryDistance(local: Point, el: SketchElement): number {
  const dx = local.x < 0 ? -local.x : local.x > el.width ? local.x - el.width : 0;
  const dy = local.y < 0 ? -local.y : local.y > el.height ? local.y - el.height : 0;
  if (dx > 0 || dy > 0) return Math.hypot(dx, dy);
  return Math.min(local.x, el.width - local.x, local.y, el.height - local.y);
}

function ellipseBoundaryDistance(local: Point, el: SketchElement): number {
  const { hw, hh, cx, cy } = halfSize(el);
  const dx = local.x - cx;
  const dy = local.y - cy;
  const r = Math.hypot(dx / hw, dy / hh);
  if (r < 1e-9) return Math.min(hw, hh);
  const bx = cx + dx / r;
  const by = cy + dy / r;
  return Math.hypot(local.x - bx, local.y - by);
}

function diamondBoundaryDistance(local: Point, el: SketchElement): number {
  const { hw, hh, cx, cy } = halfSize(el);
  const dx = local.x - cx;
  const dy = local.y - cy;
  const r = Math.abs(dx) / hw + Math.abs(dy) / hh;
  if (r < 1e-9) return Math.min(hw, hh);
  const bx = cx + dx / r;
  const by = cy + dy / r;
  return Math.hypot(local.x - bx, local.y - by);
}

function isInsideUnrotated(local: Point, el: SketchElement): boolean {
  if (el.type === 'ellipse') {
    const { hw, hh, cx, cy } = halfSize(el);
    return ((local.x - cx) / hw) ** 2 + ((local.y - cy) / hh) ** 2 <= 1;
  }
  if (el.type === 'diamond') {
    const { hw, hh, cx, cy } = halfSize(el);
    return Math.abs(local.x - cx) / hw + Math.abs(local.y - cy) / hh <= 1;
  }
  return local.x >= 0 && local.x <= el.width && local.y >= 0 && local.y <= el.height;
}

/** Distance from a world point to the shape's actual boundary, accounting for rotation. */
export function distanceToBindBoundary(el: SketchElement, point: Point): number {
  const local = toLocalPoint(el, point);
  if (el.type === 'ellipse') return ellipseBoundaryDistance(local, el);
  if (el.type === 'diamond') return diamondBoundaryDistance(local, el);
  return rectangleBoundaryDistance(local, el);
}

export function isInsideBindable(el: SketchElement, point: Point): boolean {
  return isInsideUnrotated(toLocalPoint(el, point), el);
}

function edgeAnchorLocal(target: SketchElement, towards: Point, gap: number): Point {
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

export interface BindAnchorOptions {
  strokeWidth?: number;
  lineCap?: 'butt' | 'round' | 'square';
  arrowTip?: boolean;
  from?: Point;
}

/** Half the stroke width for round/square caps; butt caps do not extend past the endpoint. */
export function strokeCapInset(
  strokeWidth = 0,
  lineCap: 'butt' | 'round' | 'square' = 'round',
): number {
  if (lineCap === 'butt' || strokeWidth <= 0) return 0;
  return strokeWidth / 2;
}

function insetToward(boundary: Point, toward: Point, distance: number): Point {
  const dx = toward.x - boundary.x;
  const dy = toward.y - boundary.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-9 || distance <= 0) return boundary;
  const d = Math.min(distance, len);
  return { x: boundary.x + (dx / len) * d, y: boundary.y + (dy / len) * d };
}

function lineHits(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): Point | null {
  const rX = bx - ax;
  const rY = by - ay;
  const sX = dx - cx;
  const sY = dy - cy;
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 1e-12) return null;
  const t = ((cx - ax) * sY - (cy - ay) * sX) / denom;
  const u = ((cx - ax) * rY - (cy - ay) * rX) / denom;
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
  return { x: ax + t * rX, y: ay + t * rY };
}

function connectorBoundaryLocal(target: SketchElement, from: Point, towards: Point): Point | null {
  const hits: Point[] = [];
  if (target.type === 'ellipse') {
    const { hw, hh, cx, cy } = halfSize(target);
    const x1 = (from.x - target.x - cx) / hw;
    const y1 = (from.y - target.y - cy) / hh;
    const x2 = (towards.x - target.x - cx) / hw;
    const y2 = (towards.y - target.y - cy) / hh;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const a = dx * dx + dy * dy;
    if (a < 1e-12) return null;
    const b = 2 * (x1 * dx + y1 * dy);
    const c = x1 * x1 + y1 * y1 - 1;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const root = Math.sqrt(disc);
    for (const t of [(-b - root) / (2 * a), (-b + root) / (2 * a)]) {
      hits.push({
        x: target.x + cx + (x1 + t * dx) * hw,
        y: target.y + cy + (y1 + t * dy) * hh,
      });
    }
  } else if (target.type === 'diamond') {
    const edges: [Point, Point][] = [
      [
        { x: target.x + target.width / 2, y: target.y },
        { x: target.x + target.width, y: target.y + target.height / 2 },
      ],
      [
        { x: target.x + target.width, y: target.y + target.height / 2 },
        { x: target.x + target.width / 2, y: target.y + target.height },
      ],
      [
        { x: target.x + target.width / 2, y: target.y + target.height },
        { x: target.x, y: target.y + target.height / 2 },
      ],
      [
        { x: target.x, y: target.y + target.height / 2 },
        { x: target.x + target.width / 2, y: target.y },
      ],
    ];
    for (const [p, q] of edges) {
      const hit = lineHits(from.x, from.y, towards.x, towards.y, p.x, p.y, q.x, q.y);
      if (hit) hits.push(hit);
    }
  } else {
    const edges: [Point, Point][] = [
      [
        { x: target.x, y: target.y },
        { x: target.x + target.width, y: target.y },
      ],
      [
        { x: target.x + target.width, y: target.y },
        { x: target.x + target.width, y: target.y + target.height },
      ],
      [
        { x: target.x + target.width, y: target.y + target.height },
        { x: target.x, y: target.y + target.height },
      ],
      [
        { x: target.x, y: target.y + target.height },
        { x: target.x, y: target.y },
      ],
    ];
    for (const [p, q] of edges) {
      const hit = lineHits(from.x, from.y, towards.x, towards.y, p.x, p.y, q.x, q.y);
      if (hit) hits.push(hit);
    }
  }

  if (hits.length === 0) return null;
  let best = hits[0];
  let bestDist = Math.hypot(best.x - towards.x, best.y - towards.y);
  for (const hit of hits.slice(1)) {
    const dist = Math.hypot(hit.x - towards.x, hit.y - towards.y);
    if (dist < bestDist) {
      best = hit;
      bestDist = dist;
    }
  }
  return best;
}

function connectorBoundaryPoint(target: SketchElement, from: Point, towards: Point): Point | null {
  const cx = target.x + target.width / 2;
  const cy = target.y + target.height / 2;
  const localFrom = rotateAround(from.x, from.y, cx, cy, -target.angle);
  const localTowards = rotateAround(towards.x, towards.y, cx, cy, -target.angle);
  const localHit = connectorBoundaryLocal(target, localFrom, localTowards);
  if (!localHit) return null;
  return rotateAround(localHit.x, localHit.y, cx, cy, target.angle);
}

/**
 * Compute the point on the target shape's boundary facing `towards`.
 * Handles rectangles/sticky/frames, ellipses, and diamonds, including rotation.
 * `gap` defaults to 0 so the returned point lies on the geometric boundary.
 */
export function edgeAnchorPoint(target: SketchElement, towards: Point, gap = 0): Point {
  const cx = target.x + target.width / 2;
  const cy = target.y + target.height / 2;
  const localTowards = rotateAround(towards.x, towards.y, cx, cy, -target.angle);
  const localAnchor = edgeAnchorLocal(target, localTowards, gap);
  return rotateAround(localAnchor.x, localAnchor.y, cx, cy, target.angle);
}

/**
 * Bound endpoint on the target boundary, optionally inset so a round/square
 * stroke cap ends on that boundary instead of protruding past it.
 */
export function boundAnchorPoint(
  target: SketchElement,
  towards: Point,
  options: BindAnchorOptions = {},
): Point {
  const boundary =
    (options.from ? connectorBoundaryPoint(target, options.from, towards) : null) ??
    edgeAnchorPoint(target, towards, 0);
  if (options.arrowTip) return boundary;
  const inset = strokeCapInset(options.strokeWidth ?? 0, options.lineCap ?? 'round');
  if (inset <= 0) return boundary;
  return insetToward(boundary, options.from ?? elementCenter(target), inset);
}

function isBindCandidate(el: SketchElement, point: Point, threshold: number): boolean {
  return isInsideBindable(el, point) || distanceToBindBoundary(el, point) <= threshold;
}

function betterBindCandidate(
  challenger: { el: SketchElement; dist: number },
  current: { el: SketchElement; dist: number } | null,
): boolean {
  if (!current) return true;
  const challengerArea = challenger.el.width * challenger.el.height;
  const currentArea = current.el.width * current.el.height;
  if (challengerArea !== currentArea) return challengerArea < currentArea;
  if (challenger.el.zIndex !== current.el.zIndex) return challenger.el.zIndex > current.el.zIndex;
  return challenger.dist < current.dist;
}

/**
 * Find the bindable shape under the pointer.
 * Candidates must contain the point or lie within `threshold` of the actual boundary.
 * Nested overlaps keep the existing smaller-area preference so an inner shape wins
 * over a containing parent. Equal-area overlaps prefer the topmost shape.
 */
export function findBindTarget(
  elements: ElementMap,
  point: Point,
  excludeId?: string,
  threshold = 24,
  anchorOptions: BindAnchorOptions = {},
): { element: SketchElement; binding: ElementBinding; anchor: Point } | null {
  let best: { el: SketchElement; dist: number } | null = null;

  for (const el of Object.values(elements)) {
    if (!isBindable(el) || el.id === excludeId) continue;
    if (!isBindCandidate(el, point, threshold)) continue;
    const dist = distanceToBindBoundary(el, point);
    if (betterBindCandidate({ el, dist }, best)) {
      best = { el, dist };
    }
  }

  if (!best) return null;
  const anchor = boundAnchorPoint(best.el, point, anchorOptions);
  return {
    element: best.el,
    binding: { elementId: best.el.id, focus: 0, gap: 0 },
    anchor,
  };
}

/**
 * Resolve the end binding while a line/arrow is being drawn.
 * The start shape stays eligible, but the end only snaps to it once the pointer
 * is near a far boundary. A containing parent is not used as a fallback.
 */
export function findLinearEndBindTarget(
  elements: ElementMap,
  point: Point,
  startPoint: Point,
  startElementId?: string,
  threshold = 24,
  anchorOptions: BindAnchorOptions = {},
): { element: SketchElement; binding: ElementBinding; anchor: Point } | null {
  const hit = findBindTarget(elements, point, undefined, threshold, {
    ...anchorOptions,
    from: anchorOptions.from ?? startPoint,
  });
  if (!hit) return null;
  if (startElementId && hit.element.id === startElementId) {
    const boundaryDist = distanceToBindBoundary(hit.element, point);
    const anchorDist = Math.hypot(hit.anchor.x - startPoint.x, hit.anchor.y - startPoint.y);
    if (boundaryDist > threshold || anchorDist < Math.max(threshold, 8)) return null;
  }
  return hit;
}

function linearGeometryMoved(patch: Partial<SketchElement> | undefined): boolean {
  if (!patch) return false;
  return (
    'x' in patch ||
    'y' in patch ||
    'width' in patch ||
    'height' in patch ||
    'points' in patch ||
    'angle' in patch
  );
}

/** Recompute one bound line/arrow against the current target shapes. */
export function recomputeBoundLinear(
  el: SketchElement,
  elements: ElementMap,
): Partial<SketchElement> | null {
  if (el.isDeleted || (el.type !== 'arrow' && el.type !== 'line')) return null;
  const startId = el.startBinding?.elementId;
  const endId = el.endBinding?.elementId;
  if (!startId && !endId) return null;

  const pts = el.points ?? [0, 0, el.width, el.height];
  if (pts.length < 4) return null;

  const world = linearWorldEndpoints(el);
  let x1 = world.x1;
  let y1 = world.y1;
  let x2 = world.x2;
  let y2 = world.y2;

  const startTarget = startId ? elements[startId] : undefined;
  const endTarget = endId ? elements[endId] : undefined;
  const sameTarget = Boolean(startTarget && endTarget && startTarget.id === endTarget.id);

  const origX1 = x1;
  const origY1 = y1;
  const origX2 = x2;
  const origY2 = y2;

  if (startTarget && !startTarget.isDeleted) {
    const towards = sameTarget
      ? { x: origX1, y: origY1 }
      : endTarget && !endTarget.isDeleted
        ? elementCenter(endTarget)
        : { x: origX2, y: origY2 };
    const p = boundAnchorPoint(startTarget, towards, {
      from: { x: origX2, y: origY2 },
      strokeWidth: el.strokeWidth,
      arrowTip: false,
    });
    x1 = p.x;
    y1 = p.y;
  }

  if (endTarget && !endTarget.isDeleted) {
    const towards = sameTarget
      ? { x: origX2, y: origY2 }
      : startTarget && !startTarget.isDeleted
        ? elementCenter(startTarget)
        : { x: origX1, y: origY1 };
    const p = boundAnchorPoint(endTarget, towards, {
      from: { x: origX1, y: origY1 },
      strokeWidth: el.strokeWidth,
      arrowTip: el.type === 'arrow',
    });
    x2 = p.x;
    y2 = p.y;
  }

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

/**
 * Given a set of moved/resized element IDs and their proposed patches,
 * compute follow-up patches for any bound arrows or lines so they stay attached.
 */
export function computeBoundArrowPatches(
  elements: ElementMap,
  movedPatches: Record<string, Partial<SketchElement>>,
  options: { updateLocked?: boolean } = {},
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
    if (el.isDeleted || (el.type !== 'arrow' && el.type !== 'line')) continue;
    if (el.locked && !options.updateLocked) continue;
    const startId = el.startBinding?.elementId;
    const endId = el.endBinding?.elementId;
    const startMoved = Boolean(startId && movedIds.has(startId));
    const endMoved = Boolean(endId && movedIds.has(endId));
    const selfPatch = movedPatches[el.id];
    const strokeChanged = Boolean(selfPatch && 'strokeWidth' in selfPatch);
    // Skip if the connector itself was dragged along as part of a multi-selection.
    if (movedIds.has(el.id) && linearGeometryMoved(selfPatch)) continue;
    if (!startMoved && !endMoved && !strokeChanged) continue;

    const patch = recomputeBoundLinear(el, projected);
    if (patch) arrowPatches[el.id] = patch;
  }

  return arrowPatches;
}

/** Recompute bound line/arrow endpoints after import or style changes. */
export function refreshBoundLinearEndpoints(elements: ElementMap): ElementMap {
  const moved: Record<string, Partial<SketchElement>> = {};
  for (const el of Object.values(elements)) {
    if (isBindable(el)) moved[el.id] = {};
  }
  const patches = computeBoundArrowPatches(elements, moved, { updateLocked: true });
  if (Object.keys(patches).length === 0) return elements;
  const next = { ...elements };
  for (const [id, patch] of Object.entries(patches)) {
    const el = next[id];
    if (el) next[id] = { ...el, ...patch };
  }
  return next;
}
