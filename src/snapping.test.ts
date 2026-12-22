import { describe, expect, it } from 'vitest';
import { computeSnap } from './snapping';

describe('snapping', () => {
  it('snaps horizontal and vertical edges within threshold and emits guides', () => {
    const moving = { x: 103, y: 52, width: 80, height: 60 };
    const target = { x: 100, y: 50, width: 80, height: 60 };

    const snap = computeSnap(moving, [target], 6);
    expect(snap.dx).toBe(-3);
    expect(snap.dy).toBe(-2);
    expect(snap.guides).toHaveLength(2);
    expect(snap.guides.some((g) => g.orientation === 'vertical')).toBe(true);
    expect(snap.guides.some((g) => g.orientation === 'horizontal')).toBe(true);
  });

  it('returns zero offset and no guides outside threshold', () => {
    const moving = { x: 200, y: 200, width: 40, height: 40 };
    const target = { x: 0, y: 0, width: 40, height: 40 };
    const snap = computeSnap(moving, [target], 6);
    expect(snap.dx).toBe(0);
    expect(snap.dy).toBe(0);
    expect(snap.guides).toHaveLength(0);
  });
});

