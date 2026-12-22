import { beforeEach, describe, expect, it } from 'vitest';
import {
  boundAnchorPoint,
  computeBoundArrowPatches,
  edgeAnchorPoint,
  findBindTarget,
  findLinearEndBindTarget,
  strokeCapInset,
} from './binding';
import { createElement } from './elements';
import { linearWorldEndpoints, rotateLinearElement } from './geometry';
import { elementsToJson, parseBoardJson } from './serializer';
import { useBoard } from './store';

beforeEach(() => {
  useBoard.setState(useBoard.getInitialState(), true);
});

describe('binding', () => {
  it('finds a bindable shape near a point and skips non-bindables', () => {
    const rect = createElement('rectangle', { x: 100, y: 100, width: 120, height: 80 });
    const text = createElement('text', { x: 100, y: 100, width: 120, height: 80 }, { text: 'hi' });
    const map = { [rect.id]: rect, [text.id]: text };

    const hit = findBindTarget(map, { x: 110, y: 140 });
    expect(hit?.element.id).toBe(rect.id);
    expect(findBindTarget(map, { x: 500, y: 500 })).toBeNull();
  });

  it('computes edge anchor points on rectangle, ellipse, and diamond', () => {
    const rect = createElement('rectangle', { x: 0, y: 0, width: 100, height: 100 });
    const anchor = edgeAnchorPoint(rect, { x: 200, y: 50 }, 0);
    expect(anchor.x).toBeCloseTo(100);
    expect(anchor.y).toBeCloseTo(50);

    const ellipse = createElement('ellipse', { x: 0, y: 0, width: 100, height: 60 });
    const eAnchor = edgeAnchorPoint(ellipse, { x: 50, y: 200 }, 0);
    expect(eAnchor.x).toBeCloseTo(50);
    expect(eAnchor.y).toBeCloseTo(60);
  });

  it('binds a nested ellipse instead of the containing rectangle', () => {
    const rect = createElement('rectangle', { x: 0, y: 0, width: 400, height: 240 });
    const ellipse = createElement('ellipse', { x: 120, y: 60, width: 160, height: 120 });
    const map = { [rect.id]: rect, [ellipse.id]: ellipse };

    const left = findBindTarget(map, { x: 120, y: 120 });
    const right = findBindTarget(map, { x: 280, y: 120 });
    expect(left?.element.id).toBe(ellipse.id);
    expect(right?.element.id).toBe(ellipse.id);
    expect(right?.anchor.x).toBeGreaterThan(270);
    expect(right?.anchor.x).toBeLessThan(290);
  });

  it('binds a nested rectangle to the inner rectangle', () => {
    const outer = createElement('rectangle', { x: 0, y: 0, width: 400, height: 240 });
    const inner = createElement('rectangle', { x: 80, y: 50, width: 120, height: 80 });
    const hit = findBindTarget({ [outer.id]: outer, [inner.id]: inner }, { x: 200, y: 90 });
    expect(hit?.element.id).toBe(inner.id);
    expect(hit?.anchor.x).toBeCloseTo(200);
  });

  it('uses actual ellipse geometry rather than the bounding box', () => {
    const rect = createElement('rectangle', { x: 0, y: 0, width: 300, height: 200 });
    const ellipse = createElement('ellipse', { x: 80, y: 40, width: 140, height: 120 });
    const map = { [rect.id]: rect, [ellipse.id]: ellipse };

    // Corner of the ellipse AABB is outside the ellipse curve and beyond the bind halo.
    const hit = findBindTarget(map, { x: 80, y: 40 }, undefined, 24);
    expect(hit?.element.id).toBe(rect.id);
  });

  it('prefers the topmost shape when overlapping candidates have the same area', () => {
    const lower = createElement('ellipse', { x: 40, y: 40, width: 120, height: 80 }, { zIndex: '0000000001' });
    const upper = createElement('ellipse', { x: 90, y: 40, width: 120, height: 80 }, { zIndex: '0000000002' });
    const hit = findBindTarget({ [lower.id]: lower, [upper.id]: upper }, { x: 150, y: 80 });
    expect(hit?.element.id).toBe(upper.id);
  });

  it('binds an overlapping rectangle or ellipse from the pointer location', () => {
    const rect = createElement('rectangle', { x: 40, y: 40, width: 140, height: 100 });
    const ellipse = createElement('ellipse', { x: 120, y: 50, width: 120, height: 80 });
    const map = { [rect.id]: rect, [ellipse.id]: ellipse };

    expect(findBindTarget(map, { x: 50, y: 90 })?.element.id).toBe(rect.id);
    expect(findBindTarget(map, { x: 230, y: 90 })?.element.id).toBe(ellipse.id);
  });

  it('does not bind a connector that only passes near a shape', () => {
    const ellipse = createElement('ellipse', { x: 120, y: 60, width: 160, height: 120 });
    expect(findBindTarget({ [ellipse.id]: ellipse }, { x: 40, y: 120 })).toBeNull();
  });

  it('binds to an internal shape near its boundary', () => {
    const rect = createElement('rectangle', { x: 0, y: 0, width: 400, height: 240 });
    const ellipse = createElement('ellipse', { x: 120, y: 60, width: 160, height: 120 });
    const hit = findBindTarget({ [rect.id]: rect, [ellipse.id]: ellipse }, { x: 292, y: 120 }, undefined, 24);
    expect(hit?.element.id).toBe(ellipse.id);
  });

  it('resolves start and end bindings independently on the same inner shape', () => {
    const rect = createElement('rectangle', { x: 0, y: 0, width: 400, height: 240 });
    const ellipse = createElement('ellipse', { x: 120, y: 60, width: 160, height: 120 });
    const map = { [rect.id]: rect, [ellipse.id]: ellipse };

    const start = findBindTarget(map, { x: 120, y: 120 });
    expect(start).not.toBeNull();
    if (!start) return;
    const end = findLinearEndBindTarget(map, { x: 280, y: 120 }, start.anchor, start.element.id);
    expect(start.element.id).toBe(ellipse.id);
    expect(end?.element.id).toBe(ellipse.id);
    expect(end?.anchor.x).toBeGreaterThan(start.anchor.x + 80);
  });

  it('does not snap a drawing connector back onto the start shape too early', () => {
    const ellipse = createElement('ellipse', { x: 120, y: 60, width: 160, height: 120 });
    const start = findBindTarget({ [ellipse.id]: ellipse }, { x: 120, y: 120 });
    expect(start).not.toBeNull();
    if (!start) return;
    const early = findLinearEndBindTarget(
      { [ellipse.id]: ellipse },
      { x: 140, y: 120 },
      start.anchor,
      ellipse.id,
    );
    expect(early).toBeNull();
  });

  it('moves bound arrow endpoints when a target shape moves', () => {
    const a = createElement('rectangle', { x: 0, y: 0, width: 100, height: 60 });
    const b = createElement('rectangle', { x: 200, y: 0, width: 100, height: 60 });
    const arrow = createElement(
      'arrow',
      { x: 100, y: 30, width: 100, height: 1 },
      {
        points: [0, 0, 100, 0],
        startBinding: { elementId: a.id, focus: 0, gap: 4 },
        endBinding: { elementId: b.id, focus: 0, gap: 4 },
      },
    );

    const patches = computeBoundArrowPatches(
      { [a.id]: a, [b.id]: b, [arrow.id]: arrow },
      { [b.id]: { x: 200, y: 120 } },
    );

    expect(patches[arrow.id]).toBeDefined();
    expect(patches[arrow.id].height).toBeGreaterThan(50);
  });

  it('keeps a line attached when a bound internal shape moves', () => {
    const rect = createElement('rectangle', { x: 0, y: 0, width: 400, height: 240 });
    const ellipse = createElement('ellipse', { x: 120, y: 60, width: 160, height: 120 });
    const line = createElement(
      'line',
      { x: 118, y: 120, width: 164, height: 1 },
      {
        points: [0, 0, 164, 0],
        startBinding: { elementId: ellipse.id, focus: 0, gap: 4 },
        endBinding: { elementId: ellipse.id, focus: 0, gap: 4 },
      },
    );

    useBoard.getState().addElements([rect, ellipse, line]);
    useBoard.getState().updateElements({ [ellipse.id]: { x: 150, y: 80 } });

    const moved = useBoard.getState().elements[line.id];
    const world = linearWorldEndpoints(moved);
    expect(moved.startBinding?.elementId).toBe(ellipse.id);
    expect(moved.endBinding?.elementId).toBe(ellipse.id);
    expect(world.x1).toBeGreaterThan(140);
    expect(world.x2).toBeLessThan(320);
    expect(world.x2).toBeGreaterThan(world.x1 + 80);
  });

  it('updates bindings after resizing and rotating a bound shape', () => {
    const target = createElement('rectangle', { x: 200, y: 40, width: 100, height: 60 });
    const line = createElement(
      'line',
      { x: 80, y: 70, width: 116, height: 1 },
      {
        points: [0, 0, 116, 0],
        endBinding: { elementId: target.id, focus: 0, gap: 4 },
      },
    );
    useBoard.getState().addElements([target, line]);

    useBoard.getState().updateElements({ [target.id]: { width: 160, height: 90 } });
    const resized = linearWorldEndpoints(useBoard.getState().elements[line.id]);
    expect(resized.x2).toBeGreaterThan(190);
    expect(resized.x2).toBeLessThan(210);

    useBoard.getState().select([target.id]);
    useBoard.getState().rotateSelected(Math.PI / 2);
    const rotated = linearWorldEndpoints(useBoard.getState().elements[line.id]);
    expect(rotated.y2).not.toBeCloseTo(resized.y2, 0);
    expect(useBoard.getState().elements[line.id].endBinding?.elementId).toBe(target.id);
  });

  it('undoes and redoes a bound internal-shape move', () => {
    const ellipse = createElement('ellipse', { x: 120, y: 60, width: 160, height: 120 });
    const line = createElement(
      'line',
      { x: 118, y: 120, width: 164, height: 1 },
      {
        points: [0, 0, 164, 0],
        startBinding: { elementId: ellipse.id, focus: 0, gap: 4 },
        endBinding: { elementId: ellipse.id, focus: 0, gap: 4 },
      },
    );
    useBoard.getState().addElements([ellipse, line]);
    const before = linearWorldEndpoints(useBoard.getState().elements[line.id]);

    useBoard.getState().updateElements({ [ellipse.id]: { x: 160 } });
    const moved = linearWorldEndpoints(useBoard.getState().elements[line.id]);
    expect(moved.x1).not.toBeCloseTo(before.x1);

    useBoard.getState().undo();
    const undone = linearWorldEndpoints(useBoard.getState().elements[line.id]);
    expect(undone.x1).toBeCloseTo(before.x1);
    expect(useBoard.getState().elements[line.id].endBinding?.elementId).toBe(ellipse.id);

    useBoard.getState().redo();
    const redone = linearWorldEndpoints(useBoard.getState().elements[line.id]);
    expect(redone.x1).toBeCloseTo(moved.x1);
  });

  it('round-trips nested bindings through JSON save and reload', () => {
    const rect = createElement('rectangle', { x: 0, y: 0, width: 400, height: 240 });
    const ellipse = createElement('ellipse', { x: 120, y: 60, width: 160, height: 120 });
    const line = createElement(
      'line',
      { x: 118, y: 120, width: 164, height: 1 },
      {
        points: [0, 0, 164, 0],
        startBinding: { elementId: ellipse.id, focus: 0, gap: 4 },
        endBinding: { elementId: ellipse.id, focus: 0, gap: 4 },
      },
    );

    const parsed = parseBoardJson(elementsToJson({ [rect.id]: rect, [ellipse.id]: ellipse, [line.id]: line }));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.elements[line.id].startBinding?.elementId).toBe(ellipse.id);
    expect(parsed.elements[line.id].endBinding?.elementId).toBe(ellipse.id);
  });

  it('preserves bindings when a line is rotated or an endpoint is dragged', () => {
    const ellipse = createElement('ellipse', { x: 200, y: 40, width: 120, height: 80 });
    const line = createElement(
      'line',
      { x: 40, y: 80, width: 156, height: 1 },
      {
        points: [0, 0, 156, 0],
        endBinding: { elementId: ellipse.id, focus: 0, gap: 4 },
      },
    );

    const rotated = { ...line, ...rotateLinearElement(line, Math.PI / 2) };
    expect(rotated.endBinding?.elementId).toBe(ellipse.id);
    expect(rotated.angle).toBe(0);

    const dragged = findBindTarget({ [ellipse.id]: ellipse, [line.id]: rotated }, { x: 260, y: 120 }, line.id);
    expect(dragged?.element.id).toBe(ellipse.id);
    expect(dragged?.anchor.y).toBeGreaterThan(110);
  });

  it('does not move a locked bound arrow when its target shape moves', () => {
    const a = createElement('rectangle', { x: 0, y: 0, width: 100, height: 60 });
    const b = createElement('rectangle', { x: 200, y: 0, width: 100, height: 60 });
    const lockedArrow = createElement(
      'arrow',
      { x: 100, y: 30, width: 100, height: 1 },
      {
        points: [0, 0, 100, 0],
        locked: true,
        startBinding: { elementId: a.id, focus: 0, gap: 4 },
        endBinding: { elementId: b.id, focus: 0, gap: 4 },
      },
    );

    const patches = computeBoundArrowPatches(
      { [a.id]: a, [b.id]: b, [lockedArrow.id]: lockedArrow },
      { [b.id]: { x: 200, y: 120 } },
    );

    expect(patches[lockedArrow.id]).toBeUndefined();
  });
});

function rotatePoint(
  px: number,
  py: number,
  cx: number,
  cy: number,
  angle: number,
): { x: number; y: number } {
  if (!angle) return { x: px, y: py };
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = px - cx;
  const dy = py - cy;
  return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
}

function ellipseBoundaryError(el: ReturnType<typeof createElement>, point: { x: number; y: number }): number {
  const cx = el.x + el.width / 2;
  const cy = el.y + el.height / 2;
  const local = rotatePoint(point.x, point.y, cx, cy, -el.angle);
  const nx = (local.x - cx) / (el.width / 2);
  const ny = (local.y - cy) / (el.height / 2);
  return Math.abs(nx * nx + ny * ny - 1);
}

function rectBoundaryDistance(el: ReturnType<typeof createElement>, point: { x: number; y: number }): number {
  const cx = el.x + el.width / 2;
  const cy = el.y + el.height / 2;
  const local = rotatePoint(point.x, point.y, cx, cy, -el.angle);
  const dx = local.x < el.x ? el.x - local.x : local.x > el.x + el.width ? local.x - (el.x + el.width) : 0;
  const dy = local.y < el.y ? el.y - local.y : local.y > el.y + el.height ? local.y - (el.y + el.height) : 0;
  if (dx > 0 || dy > 0) return Math.hypot(dx, dy);
  return Math.min(local.x - el.x, el.x + el.width - local.x, local.y - el.y, el.y + el.height - local.y);
}

describe('connector boundary precision', () => {
  it('places horizontal ellipse anchors on the geometric boundary', () => {
    const ellipse = createElement('ellipse', { x: 400, y: 220, width: 400, height: 280 });
    const cy = ellipse.y + ellipse.height / 2;
    const left = edgeAnchorPoint(ellipse, { x: 400, y: cy }, 0);
    const right = edgeAnchorPoint(ellipse, { x: 800, y: cy }, 0);
    expect(left.x).toBeCloseTo(400);
    expect(left.y).toBeCloseTo(cy);
    expect(right.x).toBeCloseTo(800);
    expect(right.y).toBeCloseTo(cy);
    expect(ellipseBoundaryError(ellipse, left)).toBeLessThan(1e-9);
    expect(ellipseBoundaryError(ellipse, right)).toBeLessThan(1e-9);
  });

  it('places vertical and diagonal ellipse anchors on the geometric boundary', () => {
    const ellipse = createElement('ellipse', { x: 100, y: 80, width: 200, height: 120 });
    const cx = ellipse.x + ellipse.width / 2;
    const top = edgeAnchorPoint(ellipse, { x: cx, y: 0 }, 0);
    const diagonal = edgeAnchorPoint(ellipse, { x: 400, y: 300 }, 0);
    expect(top.x).toBeCloseTo(cx);
    expect(top.y).toBeCloseTo(80);
    expect(ellipseBoundaryError(ellipse, top)).toBeLessThan(1e-9);
    expect(ellipseBoundaryError(ellipse, diagonal)).toBeLessThan(1e-9);
  });

  it('intersects a rotated ellipse on its true boundary', () => {
    const ellipse = createElement(
      'ellipse',
      { x: 120, y: 80, width: 180, height: 90 },
      { angle: Math.PI / 5 },
    );
    const cx = ellipse.x + ellipse.width / 2;
    const cy = ellipse.y + ellipse.height / 2;
    const towards = rotatePoint(cx + 240, cy, cx, cy, ellipse.angle);
    const anchor = edgeAnchorPoint(ellipse, towards, 0);
    expect(ellipseBoundaryError(ellipse, anchor)).toBeLessThan(1e-8);

    const from = rotatePoint(cx - 240, cy + 40, cx, cy, ellipse.angle);
    const connector = boundAnchorPoint(ellipse, towards, { from });
    expect(ellipseBoundaryError(ellipse, connector)).toBeLessThan(1e-8);
  });

  it('insets round caps by half the stroke width and keeps arrow tips on the boundary', () => {
    const ellipse = createElement('ellipse', { x: 0, y: 0, width: 200, height: 100 });
    const towards = { x: 300, y: 50 };
    const boundary = edgeAnchorPoint(ellipse, towards, 0);
    expect(strokeCapInset(2, 'round')).toBe(1);
    expect(strokeCapInset(6, 'round')).toBe(3);
    expect(strokeCapInset(4, 'butt')).toBe(0);

    for (const strokeWidth of [2, 4, 6]) {
      const inset = boundAnchorPoint(ellipse, towards, {
        from: { x: -40, y: 50 },
        strokeWidth,
      });
      expect(Math.hypot(inset.x - boundary.x, inset.y - boundary.y)).toBeCloseTo(strokeWidth / 2);
      expect(inset.x).toBeLessThan(boundary.x);
      const tip = boundAnchorPoint(ellipse, towards, {
        from: { x: -40, y: 50 },
        strokeWidth,
        arrowTip: true,
      });
      expect(tip.x).toBeCloseTo(boundary.x);
      expect(tip.y).toBeCloseTo(boundary.y);
    }
  });

  it('places rectangle anchors on the geometric boundary', () => {
    const rect = createElement('rectangle', { x: 40, y: 20, width: 160, height: 80 });
    const right = edgeAnchorPoint(rect, { x: 260, y: 60 }, 0);
    const diagonal = edgeAnchorPoint(rect, { x: 260, y: 140 }, 0);
    expect(right.x).toBeCloseTo(200);
    expect(right.y).toBeCloseTo(60);
    expect(rectBoundaryDistance(rect, right)).toBeLessThan(1e-9);
    expect(rectBoundaryDistance(rect, diagonal)).toBeLessThan(1e-9);

    const hit = findBindTarget({ [rect.id]: rect }, { x: 200, y: 60 }, undefined, 24, {
      from: { x: 10, y: 60 },
      strokeWidth: 2,
    });
    expect(hit?.anchor.x).toBeCloseTo(199);
  });

  it('binds both endpoints of a horizontal connector to the same ellipse', () => {
    const ellipse = createElement('ellipse', { x: 400, y: 220, width: 400, height: 280 });
    const map = { [ellipse.id]: ellipse };
    const cy = ellipse.y + ellipse.height / 2;
    const start = findBindTarget(map, { x: 400, y: cy }, undefined, 24, { strokeWidth: 2 });
    expect(start).not.toBeNull();
    if (!start) return;
    const end = findLinearEndBindTarget(map, { x: 800, y: cy }, start.anchor, ellipse.id, 24, {
      from: start.anchor,
      strokeWidth: 2,
    });
    expect(end?.element.id).toBe(ellipse.id);
    expect(start.anchor.x).toBeCloseTo(401);
    expect(end?.anchor.x).toBeCloseTo(799);
    expect(start.binding.gap).toBe(0);
    expect(end?.binding.gap).toBe(0);
  });

  it('keeps bound ellipse endpoints precise after move and resize', () => {
    const ellipse = createElement('ellipse', { x: 120, y: 60, width: 160, height: 120 });
    const line = createElement(
      'line',
      { x: 118, y: 120, width: 164, height: 1 },
      {
        points: [0, 0, 164, 0],
        strokeWidth: 2,
        startBinding: { elementId: ellipse.id, focus: 0, gap: 4 },
        endBinding: { elementId: ellipse.id, focus: 0, gap: 4 },
      },
    );
    useBoard.getState().addElements([ellipse, line]);

    useBoard.getState().updateElements({ [ellipse.id]: { x: 160 } });
    const moved = linearWorldEndpoints(useBoard.getState().elements[line.id]);
    const movedEllipse = useBoard.getState().elements[ellipse.id];
    expect(moved.x1).toBeCloseTo(movedEllipse.x + 1);
    expect(moved.x2).toBeCloseTo(movedEllipse.x + movedEllipse.width - 1);

    useBoard.getState().updateElements({ [ellipse.id]: { width: 220 } });
    const resized = linearWorldEndpoints(useBoard.getState().elements[line.id]);
    const resizedEllipse = useBoard.getState().elements[ellipse.id];
    expect(resized.x1).toBeCloseTo(resizedEllipse.x + 1);
    expect(resized.x2).toBeCloseTo(resizedEllipse.x + resizedEllipse.width - 1);
  });

  it('preserves bindings through line rotation and endpoint dragging', () => {
    const ellipse = createElement('ellipse', { x: 200, y: 40, width: 120, height: 80 });
    const line = createElement(
      'line',
      { x: 40, y: 80, width: 156, height: 1 },
      {
        points: [0, 0, 156, 0],
        strokeWidth: 2,
        endBinding: { elementId: ellipse.id, focus: 0, gap: 4 },
      },
    );

    const rotated = { ...line, ...rotateLinearElement(line, Math.PI / 2) };
    expect(rotated.endBinding?.elementId).toBe(ellipse.id);
    expect(rotated.angle).toBe(0);

    const dragged = findBindTarget(
      { [ellipse.id]: ellipse, [line.id]: rotated },
      { x: 260, y: 120 },
      line.id,
      24,
      { from: { x: 40, y: 80 }, strokeWidth: 2 },
    );
    expect(dragged?.element.id).toBe(ellipse.id);
    expect(dragged?.anchor.y).toBeGreaterThan(110);
    const expected = boundAnchorPoint(ellipse, { x: 260, y: 120 }, {
      from: { x: 40, y: 80 },
      strokeWidth: 2,
    });
    expect(dragged?.anchor.x).toBeCloseTo(expected.x);
    expect(dragged?.anchor.y).toBeCloseTo(expected.y);
  });

  it('undoes and redoes a precise bound ellipse move', () => {
    const ellipse = createElement('ellipse', { x: 120, y: 60, width: 160, height: 120 });
    const line = createElement(
      'line',
      { x: 121, y: 120, width: 158, height: 1 },
      {
        points: [0, 0, 158, 0],
        strokeWidth: 2,
        startBinding: { elementId: ellipse.id, focus: 0, gap: 0 },
        endBinding: { elementId: ellipse.id, focus: 0, gap: 0 },
      },
    );
    useBoard.getState().addElements([ellipse, line]);
    const before = linearWorldEndpoints(useBoard.getState().elements[line.id]);

    useBoard.getState().updateElements({ [ellipse.id]: { x: 180 } });
    const moved = linearWorldEndpoints(useBoard.getState().elements[line.id]);
    expect(moved.x1).toBeCloseTo(181);
    expect(moved.x2).toBeCloseTo(339);

    useBoard.getState().undo();
    const undone = linearWorldEndpoints(useBoard.getState().elements[line.id]);
    expect(undone.x1).toBeCloseTo(before.x1);
    expect(undone.x2).toBeCloseTo(before.x2);

    useBoard.getState().redo();
    const redone = linearWorldEndpoints(useBoard.getState().elements[line.id]);
    expect(redone.x1).toBeCloseTo(moved.x1);
    expect(redone.x2).toBeCloseTo(moved.x2);
  });

  it('corrects overhanging bound endpoints when JSON is reloaded', () => {
    const ellipse = createElement('ellipse', { x: 400, y: 220, width: 400, height: 280 });
    const line = createElement(
      'line',
      { x: 398, y: 360, width: 404, height: 1 },
      {
        points: [0, 0, 404, 0],
        strokeWidth: 2,
        startBinding: { elementId: ellipse.id, focus: 0, gap: 4 },
        endBinding: { elementId: ellipse.id, focus: 0, gap: 4 },
      },
    );

    const parsed = parseBoardJson(elementsToJson({ [ellipse.id]: ellipse, [line.id]: line }));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const restored = linearWorldEndpoints(parsed.elements[line.id]);
    expect(parsed.elements[line.id].startBinding?.elementId).toBe(ellipse.id);
    expect(parsed.elements[line.id].endBinding?.elementId).toBe(ellipse.id);
    expect(restored.x1).toBeCloseTo(401);
    expect(restored.x2).toBeCloseTo(799);
    expect(restored.y1).toBeCloseTo(360);
    expect(restored.y2).toBeCloseTo(360);
  });

  it('updates bound endpoints when the connector stroke width changes', () => {
    const ellipse = createElement('ellipse', { x: 0, y: 0, width: 200, height: 80 });
    const line = createElement(
      'line',
      { x: 1, y: 40, width: 198, height: 1 },
      {
        points: [0, 0, 198, 0],
        strokeWidth: 2,
        startBinding: { elementId: ellipse.id, focus: 0, gap: 0 },
        endBinding: { elementId: ellipse.id, focus: 0, gap: 0 },
      },
    );
    useBoard.getState().addElements([ellipse, line]);
    useBoard.getState().select([line.id]);
    useBoard.getState().applyStyle({ strokeWidth: 6 });
    const world = linearWorldEndpoints(useBoard.getState().elements[line.id]);
    expect(world.x1).toBeCloseTo(3);
    expect(world.x2).toBeCloseTo(197);
  });
});
