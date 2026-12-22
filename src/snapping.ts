import type { Geometry } from './types';

export interface SnapGuide {
  orientation: 'vertical' | 'horizontal';
  position: number;
  start: number;
  end: number;
}

export interface SnapResult {
  dx: number;
  dy: number;
  guides: SnapGuide[];
}

/**
 * Compute snapping offsets and visual alignment guides for a dragged box
 * against other visible boxes. Threshold is in canvas coordinates.
 */
export function computeSnap(
  moving: Geometry,
  targets: Geometry[],
  threshold = 6,
): SnapResult {
  let bestDx = 0;
  let minDistX = threshold + 1;
  let guideX: SnapGuide | null = null;

  let bestDy = 0;
  let minDistY = threshold + 1;
  let guideY: SnapGuide | null = null;

  const movingXs = [moving.x, moving.x + moving.width / 2, moving.x + moving.width];
  const movingYs = [moving.y, moving.y + moving.height / 2, moving.y + moving.height];

  for (const t of targets) {
    const targetXs = [t.x, t.x + t.width / 2, t.x + t.width];
    const targetYs = [t.y, t.y + t.height / 2, t.y + t.height];

    for (const mx of movingXs) {
      for (const tx of targetXs) {
        const dist = Math.abs(tx - mx);
        if (dist < minDistX) {
          minDistX = dist;
          bestDx = tx - mx;
          guideX = {
            orientation: 'vertical',
            position: tx,
            start: Math.min(moving.y, t.y) - 16,
            end: Math.max(moving.y + moving.height, t.y + t.height) + 16,
          };
        }
      }
    }

    for (const my of movingYs) {
      for (const ty of targetYs) {
        const dist = Math.abs(ty - my);
        if (dist < minDistY) {
          minDistY = dist;
          bestDy = ty - my;
          guideY = {
            orientation: 'horizontal',
            position: ty,
            start: Math.min(moving.x, t.x) - 16,
            end: Math.max(moving.x + moving.width, t.x + t.width) + 16,
          };
        }
      }
    }
  }

  const guides: SnapGuide[] = [];
  if (guideX) guides.push(guideX);
  if (guideY) guides.push(guideY);
  return {
    dx: guideX ? bestDx : 0,
    dy: guideY ? bestDy : 0,
    guides,
  };
}

