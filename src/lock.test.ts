import { describe, expect, it } from 'vitest';
import { createElement } from './elements';
import {
  selectionAllowsTransform,
  selectionDragPatches,
  selectionResetPatches,
  selectionResizePatches,
  selectionRotatePatches,
  transformerTargetIds,
  unlockedElementIds,
} from './lock';

const lockedBox = { x: 10, y: 20, width: 100, height: 60 };
const unlockedBox = { x: 160, y: 20, width: 80, height: 60 };

describe('lock helpers', () => {
  it('attaches only unlocked selected nodes to the transformer', () => {
    const locked = createElement('rectangle', lockedBox, { locked: true });
    const unlocked = createElement('ellipse', unlockedBox);
    const elements = { [locked.id]: locked, [unlocked.id]: unlocked };

    expect(transformerTargetIds([locked.id, unlocked.id], elements, { interactive: true, singleLinear: false })).toEqual([
      unlocked.id,
    ]);
    expect(transformerTargetIds([locked.id], elements, { interactive: true, singleLinear: false })).toEqual([]);
    expect(selectionAllowsTransform([locked.id], elements)).toBe(false);
    expect(selectionAllowsTransform([locked.id, unlocked.id], elements)).toBe(true);
  });

  it('moves unlocked siblings during mixed selection drag and leaves locked positions unchanged', () => {
    const locked = createElement('rectangle', lockedBox, { locked: true });
    const unlocked = createElement('ellipse', unlockedBox);
    const elements = { [locked.id]: locked, [unlocked.id]: unlocked };
    const selected = [locked.id, unlocked.id];

    const patches = selectionDragPatches(elements, selected, 24, -8);
    expect(patches[locked.id]).toBeUndefined();
    expect(patches[unlocked.id]).toEqual({ x: unlockedBox.x + 24, y: unlockedBox.y - 8 });

    const nextLocked = { ...locked, ...patches[locked.id] };
    const nextUnlocked = { ...unlocked, ...patches[unlocked.id] };
    expect(nextLocked.x).toBe(lockedBox.x);
    expect(nextLocked.y).toBe(lockedBox.y);
    expect(nextUnlocked.x).toBe(unlockedBox.x + 24);
    expect(nextUnlocked.y).toBe(unlockedBox.y - 8);
  });

  it('resizes and rotates unlocked elements in a mixed selection', () => {
    const locked = createElement('rectangle', lockedBox, { locked: true, angle: 0.3 });
    const unlocked = createElement('ellipse', unlockedBox);
    const elements = { [locked.id]: locked, [unlocked.id]: unlocked };
    const selected = [locked.id, unlocked.id];

    const resized = selectionResizePatches(elements, selected, 2, 0.5);
    expect(resized[locked.id]).toBeUndefined();
    expect(resized[unlocked.id]?.width).toBe(160);
    expect(resized[unlocked.id]?.height).toBe(30);
    expect(resized[unlocked.id]?.x).toBe(unlockedBox.x + unlockedBox.width / 2 - 80);
    expect(resized[unlocked.id]?.y).toBe(unlockedBox.y + unlockedBox.height / 2 - 15);

    const rotated = selectionRotatePatches(elements, selected, Math.PI / 2);
    expect(rotated[locked.id]).toBeUndefined();
    expect(rotated[unlocked.id]).toEqual({ angle: Math.PI / 2 });
  });

  it('produces no drag, resize, or rotate patches for a locked-only selection', () => {
    const locked = createElement('rectangle', lockedBox, { locked: true });
    const elements = { [locked.id]: locked };
    const selected = [locked.id];

    expect(unlockedElementIds(selected, elements)).toEqual([]);
    expect(selectionDragPatches(elements, selected, 10, 10)).toEqual({});
    expect(selectionResizePatches(elements, selected, 2, 2)).toEqual({});
    expect(selectionRotatePatches(elements, selected, Math.PI / 4)).toEqual({});
    expect(selectionResetPatches(elements, selected)).toEqual({});
    expect(selectionAllowsTransform(selected, elements)).toBe(false);
  });
});
