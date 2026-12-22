import { beforeEach, describe, expect, it } from 'vitest';
import { createElement, visibleElements } from './elements';
import { linearAngleRadians, linearWorldEndpoints } from './geometry';
import { MAX_SCALE, useBoard } from './store';

const box = { x: 10, y: 20, width: 100, height: 60 };

beforeEach(() => {
  useBoard.setState(useBoard.getInitialState(), true);
});

describe('history', () => {
  it('undoes and redoes an added element', () => {
    const el = createElement('rectangle', box);
    useBoard.getState().addElement(el);
    expect(Object.keys(useBoard.getState().elements)).toEqual([el.id]);

    useBoard.getState().undo();
    expect(useBoard.getState().elements).toEqual({});

    useBoard.getState().redo();
    expect(useBoard.getState().elements[el.id]).toEqual(el);
  });

  it('clears the redo stack after a new change', () => {
    const a = createElement('rectangle', box);
    const b = createElement('ellipse', box);
    useBoard.getState().addElement(a);
    useBoard.getState().undo();
    useBoard.getState().addElement(b);
    expect(useBoard.getState().future).toHaveLength(0);
  });

  it('treats one updateElements call as one undo step', () => {
    const a = createElement('rectangle', box);
    const b = createElement('ellipse', box);
    useBoard.getState().addElement(a);
    useBoard.getState().addElement(b);
    useBoard.getState().updateElements({ [a.id]: { x: 50 }, [b.id]: { x: 80 } });

    useBoard.getState().undo();
    expect(useBoard.getState().elements[a.id].x).toBe(box.x);
    expect(useBoard.getState().elements[b.id].x).toBe(box.x);
  });
});

describe('style panel', () => {
  it('updates defaultStyle and all selected elements in one undo step', () => {
    const a = createElement('rectangle', box);
    const b = createElement('ellipse', box);
    useBoard.getState().addElements([a, b]);
    useBoard.getState().select([a.id, b.id]);

    useBoard.getState().applyStyle({ strokeColor: '#e03131', strokeWidth: 4, opacity: 50 });

    const state = useBoard.getState();
    expect(state.defaultStyle.strokeColor).toBe('#e03131');
    expect(state.defaultStyle.strokeWidth).toBe(4);
    expect(state.elements[a.id].strokeColor).toBe('#e03131');
    expect(state.elements[b.id].opacity).toBe(50);

    state.undo();
    expect(useBoard.getState().elements[a.id].strokeColor).toBe('#1e1e1e');
    expect(useBoard.getState().elements[b.id].opacity).toBe(100);
  });
});

describe('clipboard, duplicate, and z-order', () => {
  it('duplicates selected elements with a 16px offset in one undo step', () => {
    const a = createElement('rectangle', box);
    useBoard.getState().addElement(a);
    useBoard.getState().select([a.id]);
    useBoard.getState().duplicateSelected();

    const list = visibleElements(useBoard.getState().elements);
    expect(list).toHaveLength(2);
    const clone = list.find((el) => el.id !== a.id)!;
    expect(clone.x).toBe(box.x + 16);
    expect(clone.y).toBe(box.y + 16);
    expect(useBoard.getState().selectedIds).toEqual([clone.id]);

    useBoard.getState().undo();
    expect(visibleElements(useBoard.getState().elements)).toHaveLength(1);
  });

  it('copies and pastes elements within the app', () => {
    const a = createElement('diamond', box);
    useBoard.getState().addElement(a);
    useBoard.getState().select([a.id]);
    useBoard.getState().copySelected();
    useBoard.getState().pasteClipboard();

    expect(visibleElements(useBoard.getState().elements)).toHaveLength(2);
  });

  it('brings elements to front and sends them to back', () => {
    const a = createElement('rectangle', box);
    const b = createElement('ellipse', box);
    useBoard.getState().addElements([a, b]);

    useBoard.getState().select([a.id]);
    useBoard.getState().bringToFront();
    expect(visibleElements(useBoard.getState().elements).map((e) => e.id)).toEqual([b.id, a.id]);

    useBoard.getState().sendToBack();
    expect(visibleElements(useBoard.getState().elements).map((e) => e.id)).toEqual([a.id, b.id]);
  });
});

describe('delete', () => {
  it('soft deletes selected elements and restores them on undo', () => {
    const el = createElement('rectangle', box);
    useBoard.getState().addElement(el);
    useBoard.getState().select([el.id]);
    useBoard.getState().deleteSelected();

    expect(useBoard.getState().elements[el.id].isDeleted).toBe(true);
    expect(visibleElements(useBoard.getState().elements)).toHaveLength(0);
    expect(useBoard.getState().selectedIds).toEqual([]);

    useBoard.getState().undo();
    expect(visibleElements(useBoard.getState().elements)).toHaveLength(1);
  });

  it('soft deletes multiple elements in one undo step (eraser stroke)', () => {
    const a = createElement('rectangle', box);
    const b = createElement('ellipse', box);
    useBoard.getState().addElements([a, b]);
    useBoard.getState().deleteElementsByIds([a.id, b.id]);

    expect(visibleElements(useBoard.getState().elements)).toHaveLength(0);
    useBoard.getState().undo();
    expect(visibleElements(useBoard.getState().elements)).toHaveLength(2);
  });

  it('bumps version on every change', () => {
    const el = createElement('rectangle', box);
    useBoard.getState().addElement(el);
    useBoard.getState().updateElements({ [el.id]: { x: 5 } });
    expect(useBoard.getState().elements[el.id].version).toBe(el.version + 1);
  });
});

describe('visibleElements', () => {
  it('returns elements in paint order and skips deleted ones', () => {
    const first = createElement('rectangle', box);
    const second = createElement('ellipse', box);
    const gone = createElement('rectangle', box, { isDeleted: true });
    const elements = { [second.id]: second, [gone.id]: gone, [first.id]: first };
    expect(visibleElements(elements).map((e) => e.id)).toEqual([first.id, second.id]);
  });
});

describe('zoom', () => {
  it('keeps the point under the cursor fixed', () => {
    useBoard.getState().setViewport({ x: 40, y: -30, scale: 1 });
    const cursor = { x: 300, y: 200 };
    const before = {
      x: (cursor.x - 40) / 1,
      y: (cursor.y + 30) / 1,
    };

    useBoard.getState().zoomBy(2, cursor);

    const vp = useBoard.getState().viewport;
    expect(vp.scale).toBe(2);
    expect((cursor.x - vp.x) / vp.scale).toBeCloseTo(before.x);
    expect((cursor.y - vp.y) / vp.scale).toBeCloseTo(before.y);
  });

  it('clamps the scale', () => {
    useBoard.getState().zoomBy(1000, { x: 0, y: 0 });
    expect(useBoard.getState().viewport.scale).toBe(MAX_SCALE);
  });
});

describe('grouping and templates', () => {
  it('groups and ungroups selected elements in one undo step each', () => {
    const a = createElement('rectangle', box);
    const b = createElement('ellipse', { x: 160, y: 20, width: 80, height: 60 });
    useBoard.getState().addElements([a, b]);
    useBoard.getState().select([a.id, b.id]);

    useBoard.getState().groupSelected();
    const ga = useBoard.getState().elements[a.id].groupIds;
    const gb = useBoard.getState().elements[b.id].groupIds;
    expect(ga).toHaveLength(1);
    expect(ga).toEqual(gb);

    useBoard.getState().ungroupSelected();
    expect(useBoard.getState().elements[a.id].groupIds).toEqual([]);
    expect(useBoard.getState().elements[b.id].groupIds).toEqual([]);

    useBoard.getState().undo();
    expect(useBoard.getState().elements[a.id].groupIds).toEqual(ga);
  });
});

describe('locked elements', () => {
  it('blocks delete, erase, nudge, rotate, style, z-order, and group changes on locked elements', () => {
    const locked = createElement('rectangle', box, { locked: true, groupIds: ['g1'] });
    const unlocked = createElement('ellipse', { x: 160, y: 20, width: 80, height: 60 });
    useBoard.getState().addElements([locked, unlocked]);
    useBoard.getState().select([locked.id, unlocked.id]);

    const origZ = useBoard.getState().elements[locked.id].zIndex;
    const origColor = useBoard.getState().elements[locked.id].strokeColor;

    useBoard.getState().nudgeSelected(10, 20);
    useBoard.getState().rotateSelected(Math.PI / 2);
    useBoard.getState().applyStyle({ strokeColor: '#e03131' });
    useBoard.getState().bringToFront();
    useBoard.getState().sendToBack();
    useBoard.getState().groupSelected();
    useBoard.getState().ungroupSelected();

    const movedUnlocked = useBoard.getState().elements[unlocked.id];
    expect(movedUnlocked.x).toBe(170);
    expect(movedUnlocked.y).toBe(40);
    expect(movedUnlocked.angle).toBeCloseTo(Math.PI / 2);
    expect(movedUnlocked.strokeColor).toBe('#e03131');

    useBoard.getState().deleteElementsByIds([locked.id]);
    useBoard.getState().deleteSelected();

    const afterLocked = useBoard.getState().elements[locked.id];
    expect(afterLocked.isDeleted).toBe(false);
    expect(afterLocked.x).toBe(box.x);
    expect(afterLocked.y).toBe(box.y);
    expect(afterLocked.angle).toBe(0);
    expect(afterLocked.strokeColor).toBe(origColor);
    expect(afterLocked.zIndex).toBe(origZ);
    expect(afterLocked.groupIds).toEqual(['g1']);

    // Unlocked sibling in the same selection was still modified & deleted.
    expect(useBoard.getState().elements[unlocked.id].isDeleted).toBe(true);
  });

  it('toggles lock on the current selection, including mixed selections', () => {
    const locked = createElement('rectangle', box, { locked: true });
    const unlocked = createElement('ellipse', { x: 160, y: 20, width: 80, height: 60 });
    useBoard.getState().addElements([locked, unlocked]);

    useBoard.getState().select([unlocked.id]);
    useBoard.getState().toggleLockSelected();
    expect(useBoard.getState().elements[unlocked.id].locked).toBe(true);

    useBoard.getState().toggleLockSelected();
    expect(useBoard.getState().elements[unlocked.id].locked).toBe(false);

    useBoard.getState().select([locked.id, unlocked.id]);
    useBoard.getState().toggleLockSelected();
    expect(useBoard.getState().elements[locked.id].locked).toBe(true);
    expect(useBoard.getState().elements[unlocked.id].locked).toBe(true);

    useBoard.getState().toggleLockSelected();
    expect(useBoard.getState().elements[locked.id].locked).toBe(false);
    expect(useBoard.getState().elements[unlocked.id].locked).toBe(false);

    useBoard.getState().undo();
    expect(useBoard.getState().elements[locked.id].locked).toBe(true);
    expect(useBoard.getState().elements[unlocked.id].locked).toBe(true);
  });

  it('does not move, rotate, restyle, or delete a locked-only selection', () => {
    const locked = createElement('rectangle', box, { locked: true });
    useBoard.getState().addElement(locked);
    useBoard.getState().select([locked.id]);
    const origColor = locked.strokeColor;

    useBoard.getState().nudgeSelected(12, 8);
    useBoard.getState().rotateSelected(Math.PI / 2);
    useBoard.getState().applyStyle({ strokeColor: '#e03131' });
    useBoard.getState().deleteSelected();

    const after = useBoard.getState().elements[locked.id];
    expect(after.isDeleted).toBe(false);
    expect(after.x).toBe(box.x);
    expect(after.y).toBe(box.y);
    expect(after.width).toBe(box.width);
    expect(after.height).toBe(box.height);
    expect(after.angle).toBe(0);
    expect(after.strokeColor).toBe(origColor);
  });
});

describe('line rotation', () => {
  it('rotates line endpoints, undoes, and redoes the geometry change', () => {
    const line = createElement(
      'line',
      { x: 40, y: 40, width: 120, height: 1 },
      { points: [0, 0, 120, 0] },
    );
    useBoard.getState().addElement(line);
    useBoard.getState().select([line.id]);

    useBoard.getState().rotateSelected(Math.PI / 2);
    const rotated = useBoard.getState().elements[line.id];
    expect(rotated.angle).toBe(0);
    expect((linearAngleRadians(rotated) * 180) / Math.PI).toBeCloseTo(90);
    const ends = linearWorldEndpoints(rotated);
    expect(ends.x1).toBeCloseTo(ends.x2);
    expect(Math.abs(ends.y2 - ends.y1)).toBeCloseTo(120);

    useBoard.getState().undo();
    const undone = useBoard.getState().elements[line.id];
    expect(linearWorldEndpoints(undone)).toEqual(linearWorldEndpoints(line));

    useBoard.getState().redo();
    expect((linearAngleRadians(useBoard.getState().elements[line.id]) * 180) / Math.PI).toBeCloseTo(
      90,
    );
  });
});
