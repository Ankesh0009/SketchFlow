import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { elementAngleRadians, elementBounds, normalizeDegrees } from '../geometry';
import { useBoard } from '../store';
import type { SketchElement } from '../types';

export interface SelectionBarHandle {
  updatePosition: (rect: { x: number; y: number; width: number; height: number }) => void;
}

interface SelectionBarProps {
  onLiveRotate?: (angleRadians: number) => void;
  onCommitRotate?: (angleRadians: number) => void;
}

export const SelectionBar = forwardRef<SelectionBarHandle, SelectionBarProps>(function SelectionBar(
  { onLiveRotate, onCommitRotate },
  ref,
) {
  const topBarRef = useRef<HTMLDivElement>(null);
  const bottomBarRef = useRef<HTMLDivElement>(null);
  const degInputRef = useRef<HTMLInputElement>(null);

  const selectedIds = useBoard((s) => s.selectedIds);
  const elements = useBoard((s) => s.elements);
  const viewport = useBoard((s) => s.viewport);
  const tool = useBoard((s) => s.tool);

  const [liveDeg, setLiveDeg] = useState<number | null>(null);
  const [editingDeg, setEditingDeg] = useState(false);
  const [degInput, setDegInput] = useState('');

  useImperativeHandle(ref, () => ({
    updatePosition(rect) {
      const gap = 12;
      const barH = 38;
      const left = Math.max(96, Math.min(window.innerWidth - 96, rect.x + rect.width / 2));
      const topY = Math.max(72, rect.y - barH - gap);
      const bottomY = Math.min(window.innerHeight - barH - 16, rect.y + rect.height + gap + 14);
      if (topBarRef.current) {
        topBarRef.current.style.left = `${left}px`;
        topBarRef.current.style.top = `${topY}px`;
      }
      if (bottomBarRef.current) {
        bottomBarRef.current.style.left = `${left}px`;
        bottomBarRef.current.style.top = `${bottomY}px`;
      }
    },
  }));

  useEffect(() => {
    if (editingDeg) {
      requestAnimationFrame(() => degInputRef.current?.select());
    }
  }, [editingDeg]);

  if (tool !== 'select' || selectedIds.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let count = 0;
  let allLocked = true;
  let firstEl: SketchElement | null = null;
  let angleEl: SketchElement | null = null;

  for (const id of selectedIds) {
    const el = elements[id];
    if (!el || el.isDeleted) continue;
    if (!firstEl) firstEl = el;
    if (!angleEl && !el.locked) angleEl = el;
    const b = elementBounds(el);
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.width > maxX) maxX = b.x + b.width;
    if (b.y + b.height > maxY) maxY = b.y + b.height;
    if (!el.locked) allLocked = false;
    count += 1;
  }

  if (count === 0) return null;

  const screenCx = ((minX + maxX) / 2) * viewport.scale + viewport.x;
  const screenTop = minY * viewport.scale + viewport.y;
  const screenBottom = maxY * viewport.scale + viewport.y;

  const barH = 38;
  const gap = 12;
  const left = Math.max(96, Math.min(window.innerWidth - 96, screenCx));
  const topBarY = Math.max(72, screenTop - barH - gap);
  const bottomBarY = Math.min(window.innerHeight - barH - 16, screenBottom + gap + 14);

  const currentAngle = angleEl ? elementAngleRadians(angleEl) : firstEl ? elementAngleRadians(firstEl) : 0;
  const displayedDeg = liveDeg !== null ? liveDeg : normalizeDegrees(currentAngle);
  const store = useBoard.getState();

  const startCustomRotate = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (allLocked) return;
    e.preventDefault();
    e.stopPropagation();

    const originScreenX = screenCx;
    const originScreenY = ((minY + maxY) / 2) * viewport.scale + viewport.y;
    const startPointerAngle = Math.atan2(e.clientY - originScreenY, e.clientX - originScreenX);
    const startElementAngle = currentAngle;
    let lastPointerAngle = startPointerAngle;
    let accumulated = 0;
    let latestAngle = startElementAngle;

    const onMove = (ev: PointerEvent) => {
      const pointerAngle = Math.atan2(ev.clientY - originScreenY, ev.clientX - originScreenX);
      let step = pointerAngle - lastPointerAngle;
      if (step > Math.PI) step -= Math.PI * 2;
      if (step < -Math.PI) step += Math.PI * 2;
      accumulated += step;
      lastPointerAngle = pointerAngle;
      let nextAngle = startElementAngle + accumulated;
      if (ev.shiftKey) {
        const snap = Math.PI / 12;
        nextAngle = Math.round(nextAngle / snap) * snap;
      }
      latestAngle = nextAngle;
      setLiveDeg(normalizeDegrees(nextAngle));
      onLiveRotate?.(nextAngle);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setLiveDeg(null);
      if (onCommitRotate) {
        onCommitRotate(latestAngle);
      } else if (firstEl) {
        const delta = latestAngle - startElementAngle;
        if (Math.abs(delta) > 0.001) useBoard.getState().rotateSelected(delta);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const commitManualDeg = () => {
    setEditingDeg(false);
    const parsed = Number.parseFloat(degInput);
    if (!Number.isFinite(parsed)) return;
    const radians = (parsed * Math.PI) / 180;
    if (onCommitRotate) onCommitRotate(radians);
    else store.rotateSelected(radians - currentAngle);
  };

  return (
    <>
      <div
        ref={topBarRef}
        className="selection-bar"
        role="toolbar"
        aria-label="Selection actions"
        style={{ left, top: topBarY }}
      >
        <button
          type="button"
          className="sel-bar-btn"
          aria-label="Copy selected"
          title="Copy (Ctrl+C)"
          onClick={() => {
            store.copySelected();
            store.showToast(count === 1 ? 'Copied 1 item' : `Copied ${count} items`);
          }}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M16 4h2a2 2 0 012 2v14a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2h2" />
            <rect x="8" y="2" width="8" height="4" rx="1" />
          </svg>
        </button>

        <button
          type="button"
          className="sel-bar-btn"
          aria-label="Duplicate selected"
          title="Duplicate (Ctrl+D)"
          onClick={() => store.duplicateSelected()}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <rect x="9" y="9" width="13" height="13" rx="2" />
            <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" />
          </svg>
        </button>

        <button
          type="button"
          className={`sel-bar-btn ${allLocked ? 'is-active' : ''}`}
          aria-label={allLocked ? 'Unlock selected' : 'Lock selected'}
          aria-pressed={allLocked}
          title={allLocked ? 'Unlock' : 'Lock'}
          onClick={() => store.toggleLockSelected()}
        >
          {allLocked ? (
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="11" width="18" height="11" rx="2" />
              <path d="M7 11V7a5 5 0 0110 0v4" />
            </svg>
          ) : (
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="11" width="18" height="11" rx="2" />
              <path d="M7 11V7a5 5 0 019.9-1" />
            </svg>
          )}
        </button>

        <button
          type="button"
          className="sel-bar-btn sel-bar-danger"
          aria-label="Delete selected"
          title="Delete (Del)"
          disabled={allLocked}
          onClick={() => store.deleteSelected()}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" />
          </svg>
        </button>
      </div>

      {!allLocked && (
        <div
          ref={bottomBarRef}
          className="selection-bar"
          role="toolbar"
          aria-label="Rotation controls"
          style={{ left, top: bottomBarY }}
        >
          <button
            type="button"
            className="sel-bar-btn sel-bar-drag-rotate"
            aria-label="Drag to rotate with cursor"
            title="Drag to rotate (Shift for 15° steps)"
            onPointerDown={startCustomRotate}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 12a9 9 0 11-3-6.7L21 8" />
              <path d="M21 3v5h-5" />
            </svg>
          </button>

          <span className="sel-bar-divider" />

          {editingDeg ? (
            <form
              className="sel-deg-form"
              onSubmit={(e) => {
                e.preventDefault();
                commitManualDeg();
              }}
            >
              <span className="sel-deg-label">Angle</span>
              <input
                ref={degInputRef}
                type="number"
                className="sel-deg-input"
                aria-label="Angle in degrees"
                value={degInput}
                onChange={(e) => setDegInput(e.target.value)}
                onBlur={commitManualDeg}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setEditingDeg(false);
                  }
                }}
              />
              <span className="sel-bar-deg">°</span>
            </form>
          ) : (
            <button
              type="button"
              className="sel-deg-readout"
              aria-label="Edit rotation angle"
              title="Click to enter angle manually"
              onClick={() => {
                setDegInput(String(displayedDeg));
                setEditingDeg(true);
              }}
            >
              <span className="sel-deg-label">Angle</span>
              {displayedDeg}°
            </button>
          )}

          <span className="sel-bar-divider" />

          <button
            type="button"
            className="sel-bar-btn sel-bar-preset"
            aria-label="Reset rotation"
            title="Reset rotation to 0°"
            onClick={() => store.resetSelectedRotation()}
          >
            Reset
          </button>
        </div>
      )}
    </>
  );
});
