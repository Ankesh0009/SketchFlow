import { useEffect, useRef } from 'react';
import { useBoard } from '../store';

export interface ContextMenuState {
  x: number;
  y: number;
}

interface ContextMenuProps {
  menu: ContextMenuState | null;
  onClose: () => void;
}

export function ContextMenu({ menu, onClose }: ContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const selectedIds = useBoard((s) => s.selectedIds);
  const clipboardCount = useBoard((s) => s.clipboard.length);
  const elements = useBoard((s) => s.elements);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu, onClose]);

  if (!menu) return null;

  const hasSelection = selectedIds.length > 0;
  const allLocked = hasSelection && selectedIds.every((id) => Boolean(elements[id]?.locked));
  const unlockedCount = selectedIds.filter((id) => elements[id] && !elements[id].isDeleted && !elements[id].locked).length;
  const canGroup = unlockedCount >= 2;
  const canUngroup = selectedIds.some((id) => !elements[id]?.locked && (elements[id]?.groupIds?.length ?? 0) > 0);
  const store = useBoard.getState();

  const run = (fn: () => void) => {
    fn();
    onClose();
  };

  const left = Math.min(menu.x, window.innerWidth - 196);
  const top = Math.min(menu.y, window.innerHeight - 260);

  return (
    <div
      ref={ref}
      className="dropdown-menu context-menu"
      role="menu"
      aria-label="Canvas actions"
      style={{ left, top }}
    >
      {hasSelection && (
        <>
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => run(() => store.duplicateSelected())}
          >
            Duplicate <span className="menu-shortcut">Ctrl+D</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => run(() => store.copySelected())}
          >
            Copy <span className="menu-shortcut">Ctrl+C</span>
          </button>
        </>
      )}
      <button
        type="button"
        role="menuitem"
        className="menu-item"
        disabled={clipboardCount === 0}
        onClick={() => run(() => store.pasteClipboard())}
      >
        Paste <span className="menu-shortcut">Ctrl+V</span>
      </button>
      {hasSelection && (
        <>
          <div className="menu-divider" />
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            disabled={allLocked}
            onClick={() => run(() => store.bringToFront())}
          >
            Bring to front <span className="menu-shortcut">Ctrl+]</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            disabled={allLocked}
            onClick={() => run(() => store.sendToBack())}
          >
            Send to back <span className="menu-shortcut">Ctrl+[</span>
          </button>
          {(canGroup || canUngroup) && (
            <>
              <div className="menu-divider" />
              {canGroup && (
                <button
                  type="button"
                  role="menuitem"
                  className="menu-item"
                  onClick={() => run(() => store.groupSelected())}
                >
                  Group <span className="menu-shortcut">Ctrl+G</span>
                </button>
              )}
              {canUngroup && (
                <button
                  type="button"
                  role="menuitem"
                  className="menu-item"
                  onClick={() => run(() => store.ungroupSelected())}
                >
                  Ungroup <span className="menu-shortcut">Ctrl+⇧+G</span>
                </button>
              )}
            </>
          )}
          <div className="menu-divider" />
          <button
            type="button"
            role="menuitem"
            className="menu-item menu-item-danger"
            disabled={allLocked}
            onClick={() => run(() => store.deleteSelected())}
          >
            Delete <span className="menu-shortcut">Del</span>
          </button>
        </>
      )}
    </div>
  );
}

