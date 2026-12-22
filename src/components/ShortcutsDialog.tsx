import { useRef } from 'react';
import { useModalFocus } from '../hooks/useModalFocus';
import { useBoard } from '../store';

const GROUPS = [
  {
    title: 'Tools',
    items: [
      ['Select', 'V'],
      ['Pan / Hand', 'H / Space'],
      ['Rectangle', 'R'],
      ['Diamond', 'D'],
      ['Ellipse', 'O'],
      ['Line', 'L'],
      ['Arrow', 'A'],
      ['Pen (Freehand)', 'P'],
      ['Text', 'T'],
      ['Sticky note', 'S'],
      ['Frame', 'F'],
      ['Eraser', 'E'],
      ['Laser pointer', 'K'],
    ],
  },
  {
    title: 'Edit & Organize',
    items: [
      ['Undo', 'Ctrl + Z'],
      ['Redo', 'Ctrl + Shift + Z'],
      ['Duplicate', 'Ctrl + D'],
      ['Copy / Paste', 'Ctrl + C / V'],
      ['Select all', 'Ctrl + A'],
      ['Group', 'Ctrl + G'],
      ['Ungroup', 'Ctrl + Shift + G'],
      ['Bring to front', 'Ctrl + ]'],
      ['Send to back', 'Ctrl + ['],
      ['Delete', 'Del / Backspace'],
      ['Clear selection', 'Esc'],
      ['Shortcut help', '?'],
    ],
  },
];

export function ShortcutsDialog() {
  const open = useBoard((s) => s.shortcutsOpen);
  const setOpen = useBoard((s) => s.setShortcutsOpen);
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(open, dialogRef, () => setOpen(false));

  if (!open) return null;

  return (
    <div
      ref={dialogRef}
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-dialog-title"
      tabIndex={-1}
      onClick={() => setOpen(false)}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 id="shortcuts-dialog-title">Keyboard shortcuts</h2>
          <button
            type="button"
            className="tool-button"
            aria-label="Close shortcuts dialog"
            onClick={() => setOpen(false)}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="shortcuts-grid">
          {GROUPS.map((group) => (
            <section key={group.title} className="shortcut-section">
              <h3>{group.title}</h3>
              <dl>
                {group.items.map(([label, keys]) => (
                  <div key={label} className="shortcut-row">
                    <dt>{label}</dt>
                    <dd>
                      <kbd>{keys}</kbd>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

