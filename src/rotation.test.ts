import { beforeEach, describe, expect, it } from 'vitest';
import { computeBoundArrowPatches } from './binding';
import { createElement } from './elements';
import {
  elementAngleRadians,
  elementBounds,
  elementCenter,
  elementCornerHandles,
  hitTestElement,
  linearAngleRadians,
  linearWorldEndpoints,
  resetElementOrientation,
  rotateLinearElement,
} from './geometry';
import { selectionResetPatches } from './lock';
import { elementsToJson, parseBoardJson } from './serializer';
import { useBoard } from './store';
import type { ElementType, SketchElement } from './types';

const BOX_TYPES: ElementType[] = [
  'rectangle',
  'ellipse',
  'diamond',
  'text',
  'image',
  'sticky',
  'frame',
];

beforeEach(() => {
  useBoard.setState(useBoard.getInitialState(), true);
});

function boxElement(type: ElementType, angle = 0): SketchElement {
  return createElement(
    type,
    { x: 40, y: 20, width: 120, height: 60 },
    {
      angle,
      text: type === 'text' || type === 'sticky' ? 'Note' : undefined,
      label: type === 'frame' ? 'Frame' : undefined,
      src: type === 'image' ? 'data:image/png;base64,aaa' : undefined,
    },
  );
}

describe('rotation accuracy', () => {
  it.each(BOX_TYPES)('starts %s at 0° and keeps centre, size, and content after reset', (type) => {
    const el = boxElement(type);
    expect(elementAngleRadians(el)).toBe(0);
    expect(elementCenter(el)).toEqual({ x: 100, y: 50 });

    const rotated = { ...el, angle: Math.PI / 5 };
    expect((elementAngleRadians(rotated) * 180) / Math.PI).toBeCloseTo(36);

    const reset = { ...rotated, ...resetElementOrientation(rotated) };
    expect(reset.angle).toBe(0);
    expect(reset.x).toBe(el.x);
    expect(reset.y).toBe(el.y);
    expect(reset.width).toBe(el.width);
    expect(reset.height).toBe(el.height);
    expect(elementCenter(reset)).toEqual(elementCenter(el));
    expect(reset.text).toBe(el.text);
    expect(reset.label).toBe(el.label);
    expect(reset.src).toBe(el.src);
  });

  it.each(BOX_TYPES)('computes a rotated bounding box and handles for %s', (type) => {
    const el = boxElement(type, Math.PI / 2);
    const bounds = elementBounds(el);
    expect(bounds.width).toBeCloseTo(60);
    expect(bounds.height).toBeCloseTo(120);
    expect(bounds.x + bounds.width / 2).toBeCloseTo(100);
    expect(bounds.y + bounds.height / 2).toBeCloseTo(50);

    const handles = elementCornerHandles(el);
    expect(handles).toHaveLength(4);
    expect(handles[0].x).toBeCloseTo(130);
    expect(handles[0].y).toBeCloseTo(-10);
  });

  it('hit-tests rotated rectangles, ellipses, and diamonds against visible geometry', () => {
    const rect = boxElement('rectangle', Math.PI / 2);
    expect(hitTestElement(rect, 100, 50, 2)).toBe(true);
    expect(hitTestElement(rect, 40, 20, 2)).toBe(false);

    const ellipse = boxElement('ellipse', Math.PI / 4);
    expect(hitTestElement(ellipse, 100, 50, 2)).toBe(true);
    expect(hitTestElement(ellipse, 40, 20, 2)).toBe(false);

    const diamond = boxElement('diamond');
    expect(hitTestElement(diamond, 100, 50, 2)).toBe(true);
    expect(hitTestElement(diamond, 42, 22, 2)).toBe(false);
  });

  it('resets a line to horizontal while preserving centre and length', () => {
    const line = createElement(
      'line',
      { x: 10, y: 20, width: 80, height: 60 },
      { points: [0, 0, 80, 60] },
    );
    const before = linearWorldEndpoints(line);
    const length = Math.hypot(before.x2 - before.x1, before.y2 - before.y1);
    const reset = { ...line, ...resetElementOrientation(line) };
    const after = linearWorldEndpoints(reset);

    expect(reset.angle).toBe(0);
    expect(linearAngleRadians(reset)).toBeCloseTo(0);
    expect((after.x1 + after.x2) / 2).toBeCloseTo((before.x1 + before.x2) / 2);
    expect((after.y1 + after.y2) / 2).toBeCloseTo((before.y1 + before.y2) / 2);
    expect(Math.hypot(after.x2 - after.x1, after.y2 - after.y1)).toBeCloseTo(length);
    expect(after.y1).toBeCloseTo(after.y2);
  });

  it('resets an arrow after an arbitrary rotation', () => {
    const arrow = createElement(
      'arrow',
      { x: 0, y: 0, width: 100, height: 1 },
      { points: [0, 0, 100, 0] },
    );
    const rotated = { ...arrow, ...rotateLinearElement(arrow, Math.PI / 3) };
    expect((linearAngleRadians(rotated) * 180) / Math.PI).toBeCloseTo(60);
    const reset = { ...rotated, ...resetElementOrientation(rotated) };
    expect(linearAngleRadians(reset)).toBeCloseTo(0);
    expect(Math.abs(linearWorldEndpoints(reset).x2 - linearWorldEndpoints(reset).x1)).toBeCloseTo(100);
  });

  it('rotates and resets freehand geometry without dropping stroke points', () => {
    const stroke = createElement(
      'freedraw',
      { x: 20, y: 30, width: 80, height: 40 },
      { points: [0, 20, 40, 0, 80, 20], angle: Math.PI / 2 },
    );
    const rotatedBounds = elementBounds(stroke);
    expect(rotatedBounds.x).toBeCloseTo(60);
    expect(rotatedBounds.y).toBeCloseTo(10);
    expect(rotatedBounds.width).toBeCloseTo(20);
    expect(rotatedBounds.height).toBeCloseTo(80);

    const unrotatedMid = { x: 60, y: 30 };
    const rotatedMid = { x: 80, y: 50 };
    expect(hitTestElement(stroke, rotatedMid.x, rotatedMid.y, 8)).toBe(true);
    expect(hitTestElement(stroke, unrotatedMid.x, unrotatedMid.y, 4)).toBe(false);

    const reset = { ...stroke, ...resetElementOrientation(stroke) };
    expect(reset.angle).toBe(0);
    expect(reset.points).toEqual(stroke.points);
    expect(elementBounds(reset)).toEqual({ x: 20, y: 30, width: 80, height: 20 });
    expect(hitTestElement(reset, unrotatedMid.x, unrotatedMid.y, 8)).toBe(true);
  });

  it('keeps dragged and resized rotated shapes centred on the same angle', () => {
    const rect = boxElement('rectangle', Math.PI / 6);
    useBoard.getState().addElement(rect);
    useBoard.getState().updateElements({ [rect.id]: { x: rect.x + 24, y: rect.y - 10 } });
    const dragged = useBoard.getState().elements[rect.id];
    expect(dragged.angle).toBeCloseTo(Math.PI / 6);
    expect(elementCenter(dragged)).toEqual({ x: 124, y: 40 });

    useBoard.getState().updateElements({
      [rect.id]: { x: dragged.x - 20, y: dragged.y - 10, width: 160, height: 80 },
    });
    const resized = useBoard.getState().elements[rect.id];
    expect(resized.angle).toBeCloseTo(Math.PI / 6);
    expect(resized.width).toBe(160);
    expect(resized.height).toBe(80);
    expect(elementCenter(resized)).toEqual({ x: 124, y: 40 });
  });

  it('resets every unlocked element in a mixed selection and supports undo', () => {
    const locked = boxElement('rectangle', 0.4);
    locked.locked = true;
    const ellipse = createElement('ellipse', { x: 200, y: 20, width: 80, height: 40 }, { angle: 0.8 });
    const line = createElement(
      'line',
      { x: 20, y: 120, width: 90, height: 40 },
      { points: [0, 0, 90, 40] },
    );
    useBoard.getState().addElements([locked, ellipse, line]);
    useBoard.getState().select([locked.id, ellipse.id, line.id]);

    const patches = selectionResetPatches(useBoard.getState().elements, [
      locked.id,
      ellipse.id,
      line.id,
    ]);
    expect(patches[locked.id]).toBeUndefined();

    useBoard.getState().resetSelectedRotation();
    const state = useBoard.getState().elements;
    expect(state[locked.id].angle).toBeCloseTo(0.4);
    expect(state[ellipse.id].angle).toBe(0);
    expect(linearAngleRadians(state[line.id])).toBeCloseTo(0);

    useBoard.getState().undo();
    expect(useBoard.getState().elements[ellipse.id].angle).toBeCloseTo(0.8);
    expect(linearAngleRadians(useBoard.getState().elements[line.id])).not.toBeCloseTo(0);

    useBoard.getState().redo();
    expect(useBoard.getState().elements[ellipse.id].angle).toBe(0);
  });

  it('does not reset a locked-only selection', () => {
    const locked = boxElement('sticky', 0.5);
    locked.locked = true;
    useBoard.getState().addElement(locked);
    useBoard.getState().select([locked.id]);
    useBoard.getState().resetSelectedRotation();
    expect(useBoard.getState().elements[locked.id].angle).toBeCloseTo(0.5);
  });

  it('stores normalized box angles for 180°, 360°, negatives, and overflow', () => {
    const rect = boxElement('rectangle');
    const text = boxElement('text');
    const image = boxElement('image');
    const stroke = createElement(
      'freedraw',
      { x: 20, y: 30, width: 80, height: 40 },
      { points: [0, 20, 40, 0, 80, 20] },
    );
    useBoard.getState().addElements([rect, text, image, stroke]);

    useBoard.getState().select([rect.id]);
    useBoard.getState().rotateSelected(Math.PI);
    expect(useBoard.getState().elements[rect.id].angle).toBeCloseTo(Math.PI);
    expect(elementCenter(useBoard.getState().elements[rect.id])).toEqual(elementCenter(rect));
    expect(useBoard.getState().elements[rect.id].width).toBe(rect.width);
    expect(useBoard.getState().elements[rect.id].height).toBe(rect.height);

    useBoard.getState().rotateSelected(Math.PI);
    expect(useBoard.getState().elements[rect.id].angle).toBe(0);

    useBoard.getState().select([text.id, image.id, stroke.id]);
    useBoard.getState().rotateSelected((450 * Math.PI) / 180);
    expect(useBoard.getState().elements[text.id].angle).toBeCloseTo(Math.PI / 2);
    expect(useBoard.getState().elements[image.id].angle).toBeCloseTo(Math.PI / 2);
    expect(useBoard.getState().elements[stroke.id].angle).toBeCloseTo(Math.PI / 2);
    expect(useBoard.getState().elements[text.id].text).toBe('Note');
    expect(useBoard.getState().elements[image.id].src).toBe(image.src);
    expect(useBoard.getState().elements[stroke.id].points).toEqual(stroke.points);

    useBoard.getState().rotateSelected((-90 * Math.PI) / 180);
    expect(useBoard.getState().elements[text.id].angle).toBe(0);

    useBoard.getState().undo();
    expect(useBoard.getState().elements[text.id].angle).toBeCloseTo(Math.PI / 2);
    useBoard.getState().redo();
    expect(useBoard.getState().elements[text.id].angle).toBe(0);
  });

  it('resets after 180° and 360° and keeps line endpoints after a full turn', () => {
    const rect = boxElement('rectangle');
    const line = createElement(
      'arrow',
      { x: 10, y: 80, width: 90, height: 1 },
      { points: [0, 0, 90, 0] },
    );
    useBoard.getState().addElements([rect, line]);
    useBoard.getState().select([rect.id]);
    useBoard.getState().rotateSelected(Math.PI);
    useBoard.getState().resetSelectedRotation();
    expect(useBoard.getState().elements[rect.id].angle).toBe(0);
    expect(elementCenter(useBoard.getState().elements[rect.id])).toEqual(elementCenter(rect));

    useBoard.getState().select([line.id]);
    const before = linearWorldEndpoints(useBoard.getState().elements[line.id]);
    useBoard.getState().rotateSelected(Math.PI * 2);
    expect(linearWorldEndpoints(useBoard.getState().elements[line.id])).toEqual(before);
    useBoard.getState().rotateSelected(Math.PI);
    useBoard.getState().resetSelectedRotation();
    const reset = useBoard.getState().elements[line.id];
    expect(linearAngleRadians(reset)).toBeCloseTo(0);
    expect(linearWorldEndpoints(reset).y1).toBeCloseTo(linearWorldEndpoints(reset).y2);
  });

  it('round-trips rotated elements and a reset line through JSON', () => {
    const rect = boxElement('rectangle', Math.PI / 3);
    const stroke = createElement(
      'freedraw',
      { x: 10, y: 10, width: 40, height: 20 },
      { points: [0, 0, 40, 20], angle: Math.PI / 4 },
    );
    const line = createElement(
      'arrow',
      { x: 0, y: 80, width: 70, height: 1 },
      { points: [0, 0, 70, 0] },
    );
    const resetLine = { ...line, ...resetElementOrientation({ ...line, ...rotateLinearElement(line, 1) }) };

    const parsed = parseBoardJson(
      elementsToJson({ [rect.id]: rect, [stroke.id]: stroke, [resetLine.id]: resetLine }),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.elements[rect.id].angle).toBeCloseTo(Math.PI / 3);
    const overflow = parseBoardJson(
      elementsToJson({
        [rect.id]: { ...rect, angle: Math.PI * 2 },
      }),
    );
    expect(overflow.ok).toBe(true);
    if (overflow.ok) expect(overflow.elements[rect.id].angle).toBe(0);
    expect(parsed.elements[stroke.id].angle).toBeCloseTo(Math.PI / 4);
    expect(parsed.elements[stroke.id].points).toEqual(stroke.points);
    expect(parsed.elements[resetLine.id].angle).toBe(0);
    expect(linearAngleRadians(parsed.elements[resetLine.id])).toBeCloseTo(0);
  });

  it('keeps arrow bindings after the bound shape is rotated and the arrow is reset', () => {
    const target = createElement('rectangle', { x: 200, y: 40, width: 80, height: 40 });
    const arrow = createElement(
      'arrow',
      { x: 40, y: 60, width: 156, height: 1 },
      {
        points: [0, 0, 156, 0],
        endBinding: { elementId: target.id, focus: 0, gap: 4 },
      },
    );
    useBoard.getState().addElements([target, arrow]);
    useBoard.getState().select([target.id]);
    useBoard.getState().rotateSelected(Math.PI / 2);

    const bound = useBoard.getState().elements[arrow.id];
    expect(bound.endBinding?.elementId).toBe(target.id);
    const patches = computeBoundArrowPatches(useBoard.getState().elements, {
      [target.id]: { angle: Math.PI / 2 },
    });
    expect(patches[arrow.id] ?? bound).toBeDefined();

    useBoard.getState().select([arrow.id]);
    useBoard.getState().resetSelectedRotation();
    const reset = useBoard.getState().elements[arrow.id];
    expect(reset.endBinding?.elementId).toBe(target.id);
    expect(linearAngleRadians(reset)).toBeCloseTo(0);
  });
});
