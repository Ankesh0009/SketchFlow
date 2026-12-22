import { isLinearElement, normalizeRadians, resetElementOrientation, setLinearAngle } from './geometry';
import type { ElementMap, SketchElement } from './types';

export function isLockedElement(el: SketchElement | undefined | null): boolean {
  return Boolean(el && !el.isDeleted && el.locked);
}

/** Selected, non-deleted, unlocked element ids in the given order. */
export function unlockedElementIds(ids: string[], elements: ElementMap): string[] {
  const result: string[] = [];
  for (const id of ids) {
    const el = elements[id];
    if (el && !el.isDeleted && !el.locked) result.push(id);
  }
  return result;
}

/**
 * Nodes the Transformer should attach to.
 * Locked elements stay selected but are never transform targets.
 */
export function transformerTargetIds(
  selectedIds: string[],
  elements: ElementMap,
  options: { interactive: boolean; singleLinear: boolean },
): string[] {
  if (!options.interactive || options.singleLinear) return [];
  return unlockedElementIds(selectedIds, elements);
}

/** True when the current selection has at least one unlocked element to resize or rotate. */
export function selectionAllowsTransform(selectedIds: string[], elements: ElementMap): boolean {
  return unlockedElementIds(selectedIds, elements).length > 0;
}

export function lockedNodePose(el: SketchElement): { x: number; y: number; rotation: number } {
  return {
    x: el.x + el.width / 2,
    y: el.y + el.height / 2,
    rotation: (el.angle * 180) / Math.PI,
  };
}

/** Drag patches for a selection: unlocked elements move, locked elements are omitted. */
export function selectionDragPatches(
  elements: ElementMap,
  selectedIds: string[],
  dx: number,
  dy: number,
): Record<string, Partial<SketchElement>> {
  const patches: Record<string, Partial<SketchElement>> = {};
  for (const id of unlockedElementIds(selectedIds, elements)) {
    const el = elements[id];
    patches[id] = { x: el.x + dx, y: el.y + dy };
  }
  return patches;
}

/** Absolute-angle patches for unlocked selected elements. */
export function selectionRotatePatches(
  elements: ElementMap,
  selectedIds: string[],
  angleRadians: number,
): Record<string, Partial<SketchElement>> {
  const patches: Record<string, Partial<SketchElement>> = {};
  for (const id of unlockedElementIds(selectedIds, elements)) {
    const el = elements[id];
    patches[id] = isLinearElement(el)
      ? setLinearAngle(el, angleRadians)
      : { angle: normalizeRadians(angleRadians) };
  }
  return patches;
}

/** Reset unlocked selected elements to 0° orientation. */
export function selectionResetPatches(
  elements: ElementMap,
  selectedIds: string[],
): Record<string, Partial<SketchElement>> {
  const patches: Record<string, Partial<SketchElement>> = {};
  for (const id of unlockedElementIds(selectedIds, elements)) {
    const el = elements[id];
    patches[id] = resetElementOrientation(el);
  }
  return patches;
}

/** Size patches that scale unlocked selected elements around their centers. */
export function selectionResizePatches(
  elements: ElementMap,
  selectedIds: string[],
  scaleX: number,
  scaleY: number,
): Record<string, Partial<SketchElement>> {
  const patches: Record<string, Partial<SketchElement>> = {};
  for (const id of unlockedElementIds(selectedIds, elements)) {
    const el = elements[id];
    const width = Math.max(8, el.width * scaleX);
    const height = Math.max(8, el.height * scaleY);
    const cx = el.x + el.width / 2;
    const cy = el.y + el.height / 2;
    patches[id] = {
      x: cx - width / 2,
      y: cy - height / 2,
      width,
      height,
    };
  }
  return patches;
}
