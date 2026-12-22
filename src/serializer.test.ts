import { describe, expect, it } from 'vitest';
import { createElement } from './elements';
import {
  elementsToJson,
  elementsToSvg,
  escapeXml,
  parseBoardJson,
  sanitizeColor,
} from './serializer';

describe('serializer', () => {
  it('escapes XML special characters in exported SVG text', () => {
    expect(escapeXml('<script>"alert&\'xss\'"</script>')).toBe(
      '&lt;script&gt;&quot;alert&amp;&apos;xss&apos;&quot;&lt;/script&gt;',
    );

    const textEl = createElement(
      'text',
      { x: 10, y: 10, width: 120, height: 30 },
      { text: '<img src=x onerror=alert(1)>' },
    );
    const svg = elementsToSvg([textEl]);
    expect(svg).not.toContain('<img');
    expect(svg).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('rejects unsafe color strings', () => {
    expect(sanitizeColor('#1971c2')).toBe('#1971c2');
    expect(sanitizeColor('transparent')).toBe('transparent');
    expect(sanitizeColor('url(javascript:alert(1))', '#000000')).toBe('#000000');
  });

  it('round-trips valid board JSON and exports SVG shapes', () => {
    const rect = createElement('rectangle', { x: 0, y: 0, width: 100, height: 50 });
    const arrow = createElement(
      'arrow',
      { x: 20, y: 20, width: 80, height: 40 },
      { points: [0, 0, 80, 40] },
    );
    const json = elementsToJson({ [rect.id]: rect, [arrow.id]: arrow });
    const parsed = parseBoardJson(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(Object.keys(parsed.elements)).toEqual([rect.id, arrow.id]);
    }

    const svg = elementsToSvg([rect, arrow], { background: '#ffffff' });
    expect(svg).toContain('<rect');
    expect(svg).toContain('<path');
  });

  it('rejects invalid JSON and strips prototype pollution keys', () => {
    expect(parseBoardJson('{bad json').ok).toBe(false);
    expect(parseBoardJson('{"elements": []}').ok).toBe(false);

    const malicious =
      '{"type":"sketchly","version":1,"elements":{"__proto__":{"polluted":true},"constructor":{"bad":1},"prototype":{"bad":2},"ok":{"id":"ok","type":"rectangle","x":0,"y":0,"width":50,"height":50}}}';
    const parsed = parseBoardJson(malicious);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(Object.keys(parsed.elements)).toEqual(['ok']);
    }
  });

  it('rejects oversized files, out-of-range coordinates, and SVG image sources', () => {
    const oversized = `{"elements":{}}${' '.repeat(10 * 1024 * 1024 + 1)}`;
    expect(parseBoardJson(oversized).ok).toBe(false);

    const hugeCoord = JSON.stringify({
      elements: { a: { id: 'a', type: 'rectangle', x: 1e12, y: 0, width: 10, height: 10 } },
    });
    expect(parseBoardJson(hugeCoord).ok).toBe(false);

    const svgImg = JSON.stringify({
      elements: {
        img: {
          id: 'img',
          type: 'image',
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          src: 'data:image/svg+xml;base64,PHN2Zy8+',
        },
      },
    });
    expect(parseBoardJson(svgImg).ok).toBe(false);
  });

  it('rejects unsupported element types and escapes frame labels', () => {
    const badType = JSON.stringify({
      elements: { x: { id: 'x', type: 'script', x: 0, y: 0, width: 10, height: 10 } },
    });
    expect(parseBoardJson(badType).ok).toBe(false);

    const frame = createElement(
      'frame',
      { x: 0, y: 0, width: 200, height: 200 },
      { label: '"><script>alert(1)</script>' },
    );
    const svg = elementsToSvg([frame]);
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('preserves valid arrow bindings and locked flag on JSON round-trip', () => {
    const a = createElement('rectangle', { x: 0, y: 0, width: 100, height: 60 }, { locked: true });
    const b = createElement('ellipse', { x: 200, y: 0, width: 100, height: 60 });
    const arrow = createElement(
      'arrow',
      { x: 100, y: 30, width: 100, height: 1 },
      {
        points: [0, 0, 100, 0],
        startBinding: { elementId: a.id, focus: 0.25, gap: 4 },
        endBinding: { elementId: b.id, focus: -0.5, gap: 6 },
      },
    );

    const json = elementsToJson({ [a.id]: a, [b.id]: b, [arrow.id]: arrow });
    const parsed = parseBoardJson(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.elements[a.id].locked).toBe(true);
    expect(parsed.elements[arrow.id].startBinding).toEqual({
      elementId: a.id,
      focus: 0.25,
      gap: 4,
    });
    expect(parsed.elements[arrow.id].endBinding).toEqual({
      elementId: b.id,
      focus: -0.5,
      gap: 6,
    });
  });

  it('safely drops dangling, self-referencing, deleted, non-bindable, and invalid bindings', () => {
    const deletedShape = createElement(
      'rectangle',
      { x: 0, y: 0, width: 80, height: 50 },
      { isDeleted: true },
    );
    const textEl = createElement(
      'text',
      { x: 0, y: 0, width: 80, height: 30 },
      { text: 'hello' },
    );
    const validRect = createElement('rectangle', { x: 100, y: 0, width: 80, height: 50 });

    const payload = JSON.stringify({
      type: 'sketchly',
      version: 1,
      elements: {
        [deletedShape.id]: deletedShape,
        [textEl.id]: textEl,
        [validRect.id]: validRect,
        arr1: {
          id: 'arr1',
          type: 'arrow',
          x: 0,
          y: 0,
          width: 100,
          height: 10,
          points: [0, 0, 100, 10],
          startBinding: { elementId: 'does-not-exist', focus: 0, gap: 4 },
          endBinding: { elementId: 'arr1', focus: 0, gap: 4 },
        },
        arr2: {
          id: 'arr2',
          type: 'arrow',
          x: 0,
          y: 0,
          width: 100,
          height: 10,
          points: [0, 0, 100, 10],
          startBinding: { elementId: deletedShape.id, focus: 0, gap: 4 },
          endBinding: { elementId: textEl.id, focus: 0, gap: 4 },
        },
        arr3: {
          id: 'arr3',
          type: 'arrow',
          x: 0,
          y: 0,
          width: 100,
          height: 10,
          points: [0, 0, 100, 10],
          startBinding: { elementId: validRect.id, focus: 999, gap: 4 },
          endBinding: { elementId: validRect.id, focus: 0, gap: -5 },
        },
        arr4: {
          id: 'arr4',
          type: 'arrow',
          x: 0,
          y: 0,
          width: 100,
          height: 10,
          points: [0, 0, 100, 10],
          startBinding: { elementId: '__proto__', focus: 0, gap: 4 },
          endBinding: 'not-an-object',
        },
      },
    });

    const parsed = parseBoardJson(payload);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    for (const id of ['arr1', 'arr2', 'arr3', 'arr4']) {
      expect(parsed.elements[id].startBinding).toBeNull();
      expect(parsed.elements[id].endBinding).toBeNull();
    }
  });
});
