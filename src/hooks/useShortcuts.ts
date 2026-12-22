import { useEffect } from 'react';
import { visibleElements } from '../elements';
import { elementBounds } from '../geometry';
import { useBoard } from '../store';
import type { SketchElement } from '../types';

function zoomToBoxes(list: SketchElement[]) {
  const store = useBoard.getState();
  if (list.length === 0) {
    store.setViewport({ x: 0, y: 0, scale: 1 });
    return;
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of list) {
    const b = elementBounds(el);
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.width > maxX) maxX = b.x + b.width;
    if (b.y + b.height > maxY) maxY = b.y + b.height;
  }
  const pad = 80;
  const contentW = Math.max(1, maxX - minX);
  const contentH = Math.max(1, maxY - minY);
  const scale = Math.min(
    2,
    Math.max(0.1, Math.min((window.innerWidth - pad * 2) / contentW, (window.innerHeight - pad * 2) / contentH)),
  );
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  store.setViewport({
    scale,
    x: window.innerWidth / 2 - cx * scale,
    y: window.innerHeight / 2 - cy * scale,
  });
}

/** Global keyboard shortcuts. Ignored while typing in an input. */
export function useShortcuts() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }

      if (document.querySelector('[aria-modal="true"]')) {
        return;
      }

      const store = useBoard.getState();
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      if (mod) {
        if (key === 'z') {
          e.preventDefault();
          if (e.shiftKey) store.redo();
          else store.undo();
          return;
        }
        if (key === 'y') {
          e.preventDefault();
          store.redo();
          return;
        }
        if (key === 'd') {
          e.preventDefault();
          store.duplicateSelected();
          return;
        }
        if (key === 'c') {
          e.preventDefault();
          store.copySelected();
          return;
        }
        if (key === 'v') {
          // Allow native paste event to fire when clipboard holds an image.
          if (store.clipboard.length > 0) {
            e.preventDefault();
            store.pasteClipboard();
          }
          return;
        }
        if (key === 'g') {
          e.preventDefault();
          if (e.shiftKey) store.ungroupSelected();
          else store.groupSelected();
          return;
        }
        if (key === ']') {
          e.preventDefault();
          store.bringToFront();
          return;
        }
        if (key === '[') {
          e.preventDefault();
          store.sendToBack();
          return;
        }
        if (key === 'a') {
          e.preventDefault();
          store.select(visibleElements(store.elements).map((el) => el.id));
          store.setTool('select');
          return;
        }
        return;
      }

      if (e.altKey) return;

      if (e.shiftKey && e.code === 'Digit1') {
        e.preventDefault();
        zoomToBoxes(visibleElements(store.elements));
        return;
      }
      if (e.shiftKey && e.code === 'Digit2') {
        e.preventDefault();
        const selected = store.selectedIds
          .map((id) => store.elements[id])
          .filter((el): el is SketchElement => Boolean(el && !el.isDeleted));
        if (selected.length > 0) zoomToBoxes(selected);
        return;
      }

      if (key === 'arrowup' || key === 'arrowdown' || key === 'arrowleft' || key === 'arrowright') {
        if (store.selectedIds.length === 0) return;
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0;
        const dy = key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0;
        store.nudgeSelected(dx, dy);
        return;
      }

      if (e.key === '?') {
        e.preventDefault();
        store.setShortcutsOpen(!store.shortcutsOpen);
        return;
      }

      switch (key) {
        case 'q':
          store.toggleToolLock();
          break;
        case 'v':
          store.setTool('select');
          break;
        case 'h':
          store.setTool('hand');
          break;
        case 'r':
          store.setTool('rectangle');
          break;
        case 'd':
          store.setTool('diamond');
          break;
        case 'o':
          store.setTool('ellipse');
          break;
        case 'l':
          store.setTool('line');
          break;
        case 'a':
          store.setTool('arrow');
          break;
        case 'p':
          store.setTool('freedraw');
          break;
        case 't':
          store.setTool('text');
          break;
        case 's':
          store.setTool('sticky');
          break;
        case 'f':
          store.setTool('frame');
          break;
        case 'e':
          store.setTool('eraser');
          break;
        case 'k':
          store.setTool('laser');
          break;
        case 'delete':
        case 'backspace':
          e.preventDefault();
          store.deleteSelected();
          break;
        case 'escape':
          if (store.shortcutsOpen) store.setShortcutsOpen(false);
          else {
            store.select([]);
            store.setTool('select');
          }
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
