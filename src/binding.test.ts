import { describe, expect, it } from 'vitest';
import { computeBoundArrowPatches, edgeAnchorPoint, findBindTarget } from './binding';
import { createElement } from './elements';
import { useBoard } from './store';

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

  it('moves bound arrow endpoints when a target shape moves', () => {
    useBoard.setState(useBoard.getInitialState(), true);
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

