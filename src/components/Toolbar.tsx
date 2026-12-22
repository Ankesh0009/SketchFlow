import { useEffect, useRef, useState, type ReactNode } from 'react';
import { visibleElements } from '../elements';
import { elementBounds } from '../geometry';
import { imageFileToElement } from '../images';
import { useMenuKeyboard } from '../hooks/useMenuKeyboard';
import { useBoard } from '../store';
import type { Tool } from '../types';

const ZOOM_PRESETS = [50, 75, 100, 125, 150, 200] as const;

const icon = (children: ReactNode) => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);

const TOOLS: { tool: Tool; label: string; shortcut: string; icon: ReactNode }[] = [
  {
    tool: 'select',
    label: 'Select',
    shortcut: 'V',
    icon: icon(<path d="M5 3l14 8-6 2-2 6z" />),
  },
  {
    tool: 'hand',
    label: 'Pan',
    shortcut: 'H',
    icon: icon(
      <>
        <path d="M12 3v18M3 12h18" />
        <path d="M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" />
      </>,
    ),
  },
  {
    tool: 'rectangle',
    label: 'Rectangle',
    shortcut: 'R',
    icon: icon(<rect x="4" y="6" width="16" height="12" rx="1.5" />),
  },
  {
    tool: 'diamond',
    label: 'Diamond',
    shortcut: 'D',
    icon: icon(<path d="M12 3l9 9-9 9-9-9z" />),
  },
  {
    tool: 'ellipse',
    label: 'Ellipse',
    shortcut: 'O',
    icon: icon(<ellipse cx="12" cy="12" rx="8" ry="6" />),
  },
  {
    tool: 'line',
    label: 'Line',
    shortcut: 'L',
    icon: icon(<path d="M5 19L19 5" />),
  },
  {
    tool: 'arrow',
    label: 'Arrow',
    shortcut: 'A',
    icon: icon(<path d="M5 19L19 5M11 5h8v8" />),
  },
  {
    tool: 'freedraw',
    label: 'Pen',
    shortcut: 'P',
    icon: icon(<path d="M12 20h9M16.5 3.5a2.12 2.12 0 113 3L7 19l-4 1 1-4z" />),
  },
  {
    tool: 'text',
    label: 'Text',
    shortcut: 'T',
    icon: icon(<path d="M5 6h14M12 6v13M9 19h6" />),
  },
  {
    tool: 'sticky',
    label: 'Sticky note',
    shortcut: 'S',
    icon: icon(
      <>
        <path d="M5 4h14v11l-5 5H5z" />
        <path d="M14 20v-5h5" />
      </>,
    ),
  },
  {
    tool: 'frame',
    label: 'Frame',
    shortcut: 'F',
    icon: icon(<path d="M6 3v18M18 3v18M3 6h18M3 18h18" />),
  },
  {
    tool: 'eraser',
    label: 'Eraser',
    shortcut: 'E',
    icon: icon(<path d="M20 20H7L3 16c-.8-.8-.8-2 0-2.8L13.4 2.8c.8-.8 2-.8 2.8 0L21 7.6c.8.8.8 2 0 2.8L11 20" />),
  },
  {
    tool: 'laser',
    label: 'Laser pointer',
    shortcut: 'K',
    icon: icon(
      <>
        <path d="M12 12l7-7" />
        <circle cx="12" cy="12" r="2.2" fill="currentColor" />
        <path d="M12 5v2M12 17v2M5 12h2M17 12h2" />
      </>,
    ),
  },
];

const center = () => ({ x: window.innerWidth / 2, y: window.innerHeight / 2 });

export function Toolbar() {
  const tool = useBoard((s) => s.tool);
  const toolLocked = useBoard((s) => s.toolLocked);
  const setTool = useBoard((s) => s.setTool);
  const scale = useBoard((s) => s.viewport.scale);
  const canUndo = useBoard((s) => s.past.length > 0);
  const canRedo = useBoard((s) => s.future.length > 0);
  const hasSelection = useBoard((s) => s.selectedIds.length > 0);

  const [zoomOpen, setZoomOpen] = useState(false);
  const [zoomInput, setZoomInput] = useState(() => String(Math.round(scale * 100)));
  const zoomMenuRef = useRef<HTMLDivElement>(null);
  const zoomPopoverRef = useRef<HTMLDivElement>(null);
  const zoomTriggerRef = useRef<HTMLButtonElement>(null);
  const zoomInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const vp = useBoard.getState().viewport;
    const cx = (window.innerWidth / 2 - vp.x) / vp.scale;
    const cy = (window.innerHeight / 2 - vp.y) / vp.scale;
    void imageFileToElement(file, cx, cy)
      .then((el) => {
        const store = useBoard.getState();
        store.addElement(el);
        store.select([el.id]);
        store.setTool('select');
      })
      .catch((err: unknown) => {
        useBoard.getState().showToast(err instanceof Error ? err.message : 'Could not insert image.');
      });
  };

  useEffect(() => {
    if (!zoomOpen) return;

    const onDown = (e: MouseEvent) => {
      if (zoomMenuRef.current && !zoomMenuRef.current.contains(e.target as Node)) {
        setZoomOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('mousedown', onDown);
    };
  }, [zoomOpen]);

  useMenuKeyboard(zoomOpen, zoomPopoverRef, () => setZoomOpen(false), zoomTriggerRef);

  const applyZoomPercent = (pct: number) => {
    if (!Number.isFinite(pct)) return;
    const clamped = Math.min(800, Math.max(10, pct));
    const store = useBoard.getState();
    const targetScale = clamped / 100;
    store.zoomBy(targetScale / store.viewport.scale, center());
    setZoomOpen(false);
  };

  const fitToContent = () => {
    const store = useBoard.getState();
    const list = visibleElements(store.elements);
    if (list.length === 0) {
      store.setViewport({ x: 0, y: 0, scale: 1 });
      setZoomOpen(false);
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
    const contentW = Math.max(1, maxX - minX);
    const contentH = Math.max(1, maxY - minY);
    const pad = 80;
    const nextScale = Math.min(
      2,
      Math.max(0.1, Math.min((window.innerWidth - pad * 2) / contentW, (window.innerHeight - pad * 2) / contentH)),
    );
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    store.setViewport({
      scale: nextScale,
      x: window.innerWidth / 2 - cx * nextScale,
      y: window.innerHeight / 2 - cy * nextScale,
    });
    setZoomOpen(false);
  };

  return (
    <>
      <div className="toolbar" role="toolbar" aria-label="Drawing tools">
        {TOOLS.map((t) => (
          <button
            key={t.tool}
            type="button"
            className={`tool-button ${tool === t.tool && toolLocked ? 'is-locked' : ''}`}
            aria-label={t.label}
            aria-pressed={tool === t.tool}
            title={t.tool === 'select' || t.tool === 'hand' ? undefined : t.label}
            onClick={() => setTool(t.tool)}
            onDoubleClick={() => {
              setTool(t.tool);
              useBoard.getState().toggleToolLock();
            }}
          >
            {t.icon}
          </button>
        ))}
        <span className="toolbar-divider" />
        <button
          type="button"
          className="tool-button"
          aria-label="Insert image"
          title="Image"
          onClick={() => imageInputRef.current?.click()}
        >
          {icon(
            <>
              <rect x="3" y="5" width="18" height="14" rx="2" />
              <circle cx="8.5" cy="10" r="1.5" />
              <path d="M21 16l-5-5-9 8" />
            </>,
          )}
        </button>
        <input
          ref={imageInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          aria-label="Choose image file"
          onChange={handleImagePick}
        />
        <button
          type="button"
          className="tool-button"
          aria-label="Delete selected"
          title="Delete (Del)"
          disabled={!hasSelection}
          onClick={() => useBoard.getState().deleteSelected()}
        >
          {icon(<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />)}
        </button>
      </div>

      <div className="status-bar">
        <button
          type="button"
          className="tool-button"
          aria-label="Undo"
          title="Undo (Ctrl+Z)"
          disabled={!canUndo}
          onClick={() => useBoard.getState().undo()}
        >
          {icon(<path d="M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3" />)}
        </button>
        <button
          type="button"
          className="tool-button"
          aria-label="Redo"
          title="Redo (Ctrl+Shift+Z)"
          disabled={!canRedo}
          onClick={() => useBoard.getState().redo()}
        >
          {icon(<path d="M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3" />)}
        </button>
        <span className="toolbar-divider" />
        <button
          type="button"
          className="tool-button"
          aria-label="Zoom out"
          title="Zoom out"
          onClick={() => useBoard.getState().zoomBy(1 / 1.2, center())}
        >
          {icon(<path d="M5 12h14" />)}
        </button>
        <div className="zoom-anchor" ref={zoomMenuRef}>
          <button
            ref={zoomTriggerRef}
            type="button"
            className="zoom-readout"
            aria-label="Zoom options"
            aria-expanded={zoomOpen}
            aria-haspopup="menu"
            title="Set zoom level or fit to screen"
            onClick={() => {
              setZoomOpen((v) => {
                if (!v) setZoomInput(String(Math.round(useBoard.getState().viewport.scale * 100)));
                return !v;
              });
            }}
          >
            {Math.round(scale * 100)}%
          </button>

          {zoomOpen && (
            <div ref={zoomPopoverRef} className="zoom-popover" role="menu" aria-label="Zoom controls">
              <form
                className="zoom-input-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  applyZoomPercent(Number(zoomInput));
                }}
              >
                <div className="zoom-input-wrap">
                  <input
                    ref={zoomInputRef}
                    type="number"
                    min={10}
                    max={800}
                    step={5}
                    value={zoomInput}
                    aria-label="Zoom percentage"
                    className="zoom-input"
                    onChange={(e) => setZoomInput(e.target.value)}
                  />
                  <span className="zoom-suffix">%</span>
                </div>
                <button type="submit" className="zoom-apply-btn" aria-label="Apply zoom">
                  Set
                </button>
              </form>

              <div className="zoom-presets">
                {ZOOM_PRESETS.map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    role="menuitem"
                    className={`zoom-preset-btn ${Math.round(scale * 100) === pct ? 'is-active' : ''}`}
                    onClick={() => applyZoomPercent(pct)}
                  >
                    {pct}%
                  </button>
                ))}
              </div>

              <div className="menu-divider" />
              <button
                type="button"
                role="menuitem"
                className="menu-item zoom-fit-btn"
                onClick={fitToContent}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
                </svg>
                Fit to screen
              </button>
            </div>
          )}
        </div>
        <button
          type="button"
          className="tool-button"
          aria-label="Zoom in"
          title="Zoom in"
          onClick={() => useBoard.getState().zoomBy(1.2, center())}
        >
          {icon(<path d="M12 5v14M5 12h14" />)}
        </button>
      </div>
    </>
  );
}
