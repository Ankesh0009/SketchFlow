import { describe, expect, it } from 'vitest';
import { getFreehandPath } from './freehand';

describe('getFreehandPath', () => {
  it('returns empty string for fewer than 2 coordinates', () => {
    expect(getFreehandPath([], 2)).toBe('');
  });

  it('produces a closed SVG path string from stroke points', () => {
    const path = getFreehandPath([0, 0, 10, 8, 24, 14, 40, 20], 2, [0.3, 0.5, 0.7, 0.4]);
    expect(path.startsWith('M ')).toBe(true);
    expect(path.endsWith(' Z')).toBe(true);
  });
});

