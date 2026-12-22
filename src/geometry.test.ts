import { describe, expect, it } from 'vitest';
import { createElement } from './elements';
import {
  boxFromPoints,
  cullToViewport,
  distanceToSegment,
  elementsInBox,
  hitTestElement,
  normalizePoints,
} from './geometry';

describe('geometry', () => {
  it('normalizes box from reversed drag points', () => {
    expect(boxFromPoints(100, 80, 20, 10)).toEqual({ x: 20, y: 10, width: 80, height: 70 });
  });

  it('selects elements intersecting the marquee box', () => {
    const inside = createElement('rectangle', { x: 10, y: 10, width: 40, height: 40 });
    const edge = createElement('ellipse', { x: 80, y: 80, width: 40, height: 40 });
    const outside = createElement('diamond', { x: 500, y: 500, width: 40, height: 40 });
    const map = { [inside.id]: inside, [edge.id]: edge, [outside.id]: outside };

    const hits = elementsInBox(map, { x: 0, y: 0, width: 100, height: 100 });
    expect(hits).toContain(inside.id);
    expect(hits).toContain(edge.id);
    expect(hits).not.toContain(outside.id);
  });

  it('culls elements far outside the viewport', () => {
    const visible = createElement('rectangle', { x: 50, y: 50, width: 80, height: 80 });
    const far = createElement('rectangle', { x: 5000, y: 5000, width: 80, height: 80 });
    const culled = cullToViewport([visible, far], { x: 0, y: 0, scale: 1 }, 800, 600);
    expect(culled.map((e) => e.id)).toEqual([visible.id]);
  });

  it('normalizes points relative to their top-left corner', () => {
    const result = normalizePoints([100, 50, 160, 110]);
    expect(result).toEqual({
      offsetX: 100,
      offsetY: 50,
      width: 60,
      height: 60,
      points: [0, 0, 60, 60],
    });
  });

  it('measures distance to segment accurately', () => {
    expect(distanceToSegment(5, 3, 0, 0, 10, 0)).toBeCloseTo(3);
    expect(distanceToSegment(-4, 0, 0, 0, 10, 0)).toBeCloseTo(4);
  });

  it('hit-tests linear and rectangular elements', () => {
    const arrow = createElement('arrow', { x: 0, y: 0, width: 100, height: 0 }, { points: [0, 0, 100, 0] });
    expect(hitTestElement(arrow, 50, 4, 10)).toBe(true);
    expect(hitTestElement(arrow, 50, 40, 10)).toBe(false);

    const rect = createElement('rectangle', { x: 10, y: 10, width: 80, height: 60 });
    expect(hitTestElement(rect, 40, 30, 6)).toBe(true);
    expect(hitTestElement(rect, 200, 200, 6)).toBe(false);
  });
});

