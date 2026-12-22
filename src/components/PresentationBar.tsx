import { useEffect, useMemo, useRef, useState } from 'react';
import { visibleElements } from '../elements';
import { useBoard } from '../store';
import type { SketchElement, Viewport } from '../types';

function sortedFrames(elements: SketchElement[]): SketchElement[] {
  return elements
    .filter((el) => el.type === 'frame' && !el.isDeleted)
    .sort((a, b) => {
      if (Math.abs(a.y - b.y) > 80) return a.y - b.y;
      return a.x - b.x;
    });
}

function fitFrameToScreen(frame: SketchElement): Viewport {
  const pad = 56;
  const availW = Math.max(100, window.innerWidth - pad * 2);
  const availH = Math.max(100, window.innerHeight - pad * 2 - 56);
  const scale = Math.min(2.5, Math.max(0.15, Math.min(availW / frame.width, availH / frame.height)));
  const cx = frame.x + frame.width / 2;
  const cy = frame.y + frame.height / 2;
  return {
    scale,
    x: window.innerWidth / 2 - cx * scale,
    y: (window.innerHeight - 40) / 2 - cy * scale,
  };
}

interface PresentationBarProps {
  active: boolean;
  onExit: () => void;
}

export function PresentationBar({ active, onExit }: PresentationBarProps) {
  const elements = useBoard((s) => s.elements);
  const tool = useBoard((s) => s.tool);
  const setTool = useBoard((s) => s.setTool);
  const [index, setIndex] = useState(0);
  const prevViewportRef = useRef<Viewport | null>(null);

  const frames = useMemo(() => sortedFrames(visibleElements(elements)), [elements]);

  // Save and restore viewport around presentation session.
  useEffect(() => {
    if (!active) return;
    prevViewportRef.current = useBoard.getState().viewport;
    useBoard.getState().select([]);
    useBoard.getState().setTool('hand');
    return () => {
      if (prevViewportRef.current) {
        useBoard.getState().setViewport(prevViewportRef.current);
      }
      useBoard.getState().setTool('select');
      setIndex(0);
    };
  }, [active]);

  // Jump viewport to current slide.
  useEffect(() => {
    if (!active || frames.length === 0) return;
    const safeIdx = Math.min(index, frames.length - 1);
    const frame = frames[safeIdx];
    useBoard.getState().setViewport(fitFrameToScreen(frame));
  }, [active, index, frames]);

  // Keyboard navigation: Left/Right arrows, Space, Escape, K for laser.
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onExit();
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === ' ') {
        e.preventDefault();
        setIndex((i) => Math.min(frames.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        setIndex((i) => Math.max(0, i - 1));
      } else if (e.key.toLowerCase() === 'k') {
        useBoard.getState().setTool(useBoard.getState().tool === 'laser' ? 'hand' : 'laser');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, frames.length, onExit]);

  if (!active || frames.length === 0) return null;

  const safeIdx = Math.min(index, frames.length - 1);
  const currentFrame = frames[safeIdx];

  return (
    <div className="present-bar" role="toolbar" aria-label="Presentation controls">
      <button
        type="button"
        className="tool-button"
        aria-label="Previous slide"
        disabled={safeIdx === 0}
        onClick={() => setIndex((i) => Math.max(0, i - 1))}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M15 18l-6-6 6-6" />
        </svg>
      </button>

      <div className="present-meta">
        <span className="present-count">
          {safeIdx + 1} / {frames.length}
        </span>
        <span className="present-title">{currentFrame.label || `Slide ${safeIdx + 1}`}</span>
      </div>

      <button
        type="button"
        className="tool-button"
        aria-label="Next slide"
        disabled={safeIdx >= frames.length - 1}
        onClick={() => setIndex((i) => Math.min(frames.length - 1, i + 1))}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 18l6-6-6-6" />
        </svg>
      </button>

      <span className="toolbar-divider" />

      <button
        type="button"
        className="tool-button"
        aria-label="Toggle laser pointer"
        aria-pressed={tool === 'laser'}
        title="Laser pointer (K)"
        onClick={() => setTool(tool === 'laser' ? 'hand' : 'laser')}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 12l7-7" />
          <circle cx="12" cy="12" r="2.2" fill="currentColor" />
          <path d="M12 5v2M12 17v2M5 12h2M17 12h2" />
        </svg>
      </button>

      <button
        type="button"
        className="confirm-btn confirm-no"
        aria-label="Exit presentation mode"
        onClick={onExit}
      >
        Exit
      </button>
    </div>
  );
}

