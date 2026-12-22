import { describe, expect, it } from 'vitest';
import { createElement } from './elements';
import { getRoughDrawable, roughDrawableToSvg } from './roughCache';

describe('roughDrawableToSvg', () => {
  it('converts a sketchy rectangle drawable into SVG paths', () => {
    const rect = createElement(
      'rectangle',
      { x: 0, y: 0, width: 80, height: 40 },
      { roughness: 1, seed: 7 },
    );
    const drawable = getRoughDrawable(rect);
    expect(drawable).not.toBeNull();
    if (!drawable) return;

    const svg = roughDrawableToSvg(drawable, {
      stroke: '#1e1e1e',
      fill: 'none',
      strokeWidth: 2,
      opacity: '1.00',
      dashAttr: '',
    });

    expect(svg).toContain('<path');
    expect(svg).toContain('d="M ');
    expect(svg).toContain('stroke="#1e1e1e"');
  });
});
