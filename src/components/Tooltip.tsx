import { useEffect, useState } from 'react';

interface TipState {
  text: string;
  x: number;
  y: number;
  placeAbove: boolean;
}

/**
 * Replaces ugly native browser title tooltips with a clean minimal faded pill.
 * Uses a 400ms hover delay and respects prefers-reduced-motion.
 */
export function Tooltip() {
  const [tip, setTip] = useState<TipState | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let activeEl: HTMLElement | null = null;

    const clear = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (activeEl) {
        const saved = activeEl.dataset.savedTitle;
        if (saved && !activeEl.getAttribute('title')) {
          activeEl.setAttribute('title', saved);
          delete activeEl.dataset.savedTitle;
        }
        activeEl = null;
      }
      setTip(null);
    };

    const schedule = (el: HTMLElement) => {
      if (el.dataset.noTooltip === 'true') return;
      const text = el.getAttribute('title') || el.dataset.savedTitle;
      if (!text) return;

      // Temporarily suppress native OS black tooltip box.
      if (el.getAttribute('title')) {
        el.dataset.savedTitle = text;
        el.removeAttribute('title');
      }
      activeEl = el;

      timer = setTimeout(() => {
        const rect = el.getBoundingClientRect();
        const placeAbove = rect.bottom + 40 > window.innerHeight;
        setTip({
          text,
          x: Math.max(60, Math.min(window.innerWidth - 60, rect.left + rect.width / 2)),
          y: placeAbove ? rect.top - 8 : rect.bottom + 8,
          placeAbove,
        });
      }, 380);
    };

    const onOver = (e: Event) => {
      const target = e.target;
      if (!(target instanceof Element)) return;
      const el = target.closest('[title], [data-saved-title]');
      if (!(el instanceof HTMLElement)) {
        clear();
        return;
      }
      if (el === activeEl) return;
      clear();
      schedule(el);
    };

    const onOut = (e: Event) => {
      const target = e.target;
      if (!(target instanceof Element)) return;
      const related = 'relatedTarget' in e && e.relatedTarget instanceof Element ? e.relatedTarget : null;
      if (activeEl && related && activeEl.contains(related)) return;
      clear();
    };

    document.addEventListener('pointerover', onOver, true);
    document.addEventListener('pointerout', onOut, true);
    document.addEventListener('pointerdown', clear, true);
    window.addEventListener('scroll', clear, true);
    window.addEventListener('keydown', clear, true);
    return () => {
      clear();
      document.removeEventListener('pointerover', onOver, true);
      document.removeEventListener('pointerout', onOut, true);
      document.removeEventListener('pointerdown', clear, true);
      window.removeEventListener('scroll', clear, true);
      window.removeEventListener('keydown', clear, true);
    };
  }, []);

  if (!tip) return null;

  return (
    <div
      className={`minimal-tooltip ${tip.placeAbove ? 'is-above' : 'is-below'}`}
      style={{ left: tip.x, top: tip.y }}
      role="tooltip"
    >
      {tip.text}
    </div>
  );
}

