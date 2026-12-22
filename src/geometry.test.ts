import { describe, expect, it } from 'vitest';
import { createElement } from './elements';
import {
  bakeLinearAngle,
  boxFromPoints,
  cullToViewport,
  distanceToSegment,
  elementsInBox,
  hitTestElement,
  linearAngleRadians,
  linearWorldEndpoints,
  normalizeDegrees,
  normalizePoints,
  normalizeRadians,
  rotateAround,
  rotateLinearElement,
  setLinearAngle,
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

  it('derives line angle from endpoint geometry, including reverse direction', () => {
    const diagonal = createElement(
      'line',
      { x: 0, y: 0, width: 100, height: 100 },
      { points: [0, 0, 100, 100] },
    );
    expect((linearAngleRadians(diagonal) * 180) / Math.PI).toBeCloseTo(45);

    const reverse = createElement(
      'line',
      { x: 0, y: 0, width: 80, height: 1 },
      { points: [80, 0, 0, 0] },
    );
    expect((linearAngleRadians(reverse) * 180) / Math.PI).toBeCloseTo(180);
  });

  it('rotates line endpoints around the centre and keeps handles on the stroke', () => {
    const line = createElement(
      'line',
      { x: 10, y: 20, width: 100, height: 40 },
      { points: [0, 0, 100, 40] },
    );
    const before = linearWorldEndpoints(line);
    const rotated = { ...line, ...rotateLinearElement(line, Math.PI / 2) };
    const after = linearWorldEndpoints(rotated);

    expect(rotated.angle).toBe(0);
    expect((after.x1 + after.x2) / 2).toBeCloseTo((before.x1 + before.x2) / 2);
    expect((after.y1 + after.y2) / 2).toBeCloseTo((before.y1 + before.y2) / 2);
    expect((linearAngleRadians(rotated) * 180) / Math.PI).toBeCloseTo(
      (linearAngleRadians(line) * 180) / Math.PI + 90,
    );
  });

  it('sets an absolute line angle by updating endpoints', () => {
    const line = createElement(
      'arrow',
      { x: 0, y: 0, width: 50, height: 1 },
      { points: [0, 0, 50, 0] },
    );
    const next = { ...line, ...setLinearAngle(line, Math.PI / 6) };
    expect((linearAngleRadians(next) * 180) / Math.PI).toBeCloseTo(30);
    expect(next.angle).toBe(0);
  });

  it('bakes a stored line angle into endpoints', () => {
    const line = createElement(
      'line',
      { x: 0, y: 0, width: 100, height: 1 },
      { points: [0, 0, 100, 0], angle: Math.PI / 2 },
    );
    const baked = bakeLinearAngle(line);
    expect(baked).not.toBeNull();
    if (!baked) return;
    const next = { ...line, ...baked };
    expect(next.angle).toBe(0);
    expect((linearAngleRadians(next) * 180) / Math.PI).toBeCloseTo(90);
  });

  it('normalizes display angles without changing the stored convention', () => {
    expect(normalizeDegrees(0)).toBe(0);
    expect(normalizeDegrees(Math.PI)).toBe(180);
    expect(normalizeDegrees(Math.PI * 2)).toBe(0);
    expect(normalizeDegrees((450 * Math.PI) / 180)).toBe(90);
    expect(normalizeDegrees((-90 * Math.PI) / 180)).toBe(270);
    expect(normalizeRadians(Math.PI * 2)).toBe(0);
    expect(normalizeRadians((450 * Math.PI) / 180)).toBeCloseTo(Math.PI / 2);
    expect(normalizeRadians((-90 * Math.PI) / 180)).toBeCloseTo((3 * Math.PI) / 2);
  });

  it('rotates points exactly at 180° and 360°', () => {
    expect(rotateAround(10, 4, 0, 0, Math.PI)).toEqual({ x: -10, y: -4 });
    expect(rotateAround(10, 4, 0, 0, Math.PI * 2)).toEqual({ x: 10, y: 4 });
    expect(rotateAround(10, 4, 0, 0, -Math.PI / 2)).toEqual({ x: 4, y: -10 });
  });

  it('sets line headings at 180°, 360°, negatives, and overflow without endpoint drift', () => {
    const line = createElement(
      'line',
      { x: 400, y: 300, width: 160, height: 1 },
      { points: [0, 0, 160, 0] },
    );
    const original = linearWorldEndpoints(line);

    const at180 = { ...line, ...setLinearAngle(line, Math.PI) };
    expect(linearWorldEndpoints(at180)).toEqual({ x1: 560, y1: 300, x2: 400, y2: 300 });
    expect(normalizeDegrees(linearAngleRadians(at180))).toBe(180);

    const at360 = { ...at180, ...setLinearAngle(at180, Math.PI * 2) };
    expect(linearWorldEndpoints(at360)).toEqual(original);
    expect(normalizeDegrees(linearAngleRadians(at360))).toBe(0);

    const at450 = { ...line, ...setLinearAngle(line, (450 * Math.PI) / 180) };
    expect(linearWorldEndpoints(at450).x1).toBeCloseTo(480);
    expect(linearWorldEndpoints(at450).y1).toBeCloseTo(220);
    expect(linearWorldEndpoints(at450).x2).toBeCloseTo(480);
    expect(linearWorldEndpoints(at450).y2).toBeCloseTo(380);
    expect(normalizeDegrees(linearAngleRadians(at450))).toBe(90);

    const atNeg90 = { ...line, ...setLinearAngle(line, (-90 * Math.PI) / 180) };
    expect(normalizeDegrees(linearAngleRadians(atNeg90))).toBe(270);
    expect(linearWorldEndpoints(atNeg90).y1).toBeCloseTo(380);
    expect(linearWorldEndpoints(atNeg90).y2).toBeCloseTo(220);

    let repeated = line;
    for (let i = 0; i < 8; i += 1) {
      repeated = { ...repeated, ...rotateLinearElement(repeated, Math.PI) };
    }
    expect(linearWorldEndpoints(repeated)).toEqual(original);
  });
});

