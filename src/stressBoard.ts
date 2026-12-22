import { createElement } from './elements';
import type { ElementMap, SketchElement } from './types';

const PALETTE = ['#1971c2', '#2f9e44', '#e03131', '#f08c00', '#7048e8', '#1e1e1e'];
const FILLS = ['transparent', '#a5d8ff', '#b2f2bb', '#ffc9c9', '#ffec99', '#d0bfff'];

/**
 * Deterministic generator for ?stress=1000 benchmarking in dev mode.
 * Tree-shaken out of production builds via import.meta.env.DEV guard in main.tsx.
 */
export function buildStressBoard(count: number): ElementMap {
  const safeCount = Math.max(10, Math.min(5000, Math.floor(count)));
  const cols = Math.ceil(Math.sqrt(safeCount * 1.4));
  const cellW = 140;
  const cellH = 110;
  const elements: ElementMap = {};

  for (let i = 0; i < safeCount; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = 80 + col * cellW + ((i * 17) % 24);
    const y = 80 + row * cellH + ((i * 13) % 18);
    const strokeColor = PALETTE[i % PALETTE.length];
    const fillColor = FILLS[i % FILLS.length];
    const mod = i % 7;
    let el: SketchElement;

    if (mod === 0) {
      el = createElement('rectangle', { x, y, width: 96, height: 60 }, { strokeColor, fillColor, roughness: 0 });
    } else if (mod === 1) {
      el = createElement('ellipse', { x, y, width: 90, height: 60 }, { strokeColor, fillColor, roughness: 0 });
    } else if (mod === 2) {
      el = createElement('diamond', { x, y, width: 88, height: 64 }, { strokeColor, fillColor, roughness: 0 });
    } else if (mod === 3) {
      el = createElement(
        'arrow',
        { x, y: y + 18, width: 96, height: 24 },
        { strokeColor, points: [0, 0, 96, 24], roughness: 0 },
      );
    } else if (mod === 4) {
      el = createElement(
        'freedraw',
        { x, y, width: 84, height: 48 },
        {
          strokeColor,
          points: [0, 24, 18, 6, 36, 40, 56, 12, 84, 30],
        },
      );
    } else if (mod === 5) {
      el = createElement(
        'sticky',
        { x, y, width: 108, height: 74 },
        { fillColor: '#ffec99', text: `Note ${i + 1}`, fontSize: 14 },
      );
    } else {
      el = createElement(
        'text',
        { x, y: y + 16, width: 88, height: 22 },
        { text: `Label ${i + 1}`, fontSize: 16, strokeColor },
      );
    }

    elements[el.id] = el;
  }

  return elements;
}

