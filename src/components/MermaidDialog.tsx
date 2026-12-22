import { useMemo, useRef, useState } from 'react';
import { useModalFocus } from '../hooks/useModalFocus';
import { mermaidGraphToElements, parseMermaid } from '../mermaid';
import { elementsToSvgSync } from '../serializer';
import { useBoard } from '../store';

const EXAMPLES: { label: string; code: string }[] = [
  {
    label: 'Flowchart',
    code: `flowchart TD
  A[Open Sketchflow] --> B{Need Login?}
  B -->|No| C[Draw Immediately]
  B -->|Yes| D[Sign In]
  C --> E((Share Link))`,
  },
  {
    label: 'API Flow',
    code: `flowchart LR
  Client[Web App] --> GW[API Gateway]
  GW --> Auth[Auth Service]
  GW --> Core[Core API]
  Core -.-> DB((Database))`,
  },
  {
    label: 'Decision',
    code: `flowchart TD
  Start([Start]) --> Check{Tests Pass?}
  Check -->|Yes| Deploy[Deploy to Vercel]
  Check -->|No| Fix[Fix Bug]
  Fix --> Check`,
  },
];

interface MermaidDialogProps {
  open: boolean;
  onClose: () => void;
}

export function MermaidDialog({ open, onClose }: MermaidDialogProps) {
  const [code, setCode] = useState(EXAMPLES[0].code);
  const theme = useBoard((s) => s.theme);
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(open, dialogRef, onClose);

  const parsed = useMemo(() => parseMermaid(code), [code]);

  const previewSvg = useMemo(() => {
    if (!parsed.ok) return null;
    const previewEls = mermaidGraphToElements(parsed.graph, 0, 0);
    return elementsToSvgSync(previewEls, {
      background: theme === 'dark' ? '#18191e' : '#fafaf8',
      padding: 28,
    });
  }, [parsed, theme]);

  if (!open) return null;

  const handleInsert = () => {
    if (!parsed.ok) return;
    const store = useBoard.getState();
    const vp = store.viewport;
    const centerX = (window.innerWidth / 2 - vp.x) / vp.scale;
    const centerY = (window.innerHeight / 2 - vp.y) / vp.scale;
    const created = mermaidGraphToElements(parsed.graph, centerX, centerY - 120);
    store.applyTemplate(created);
    onClose();
  };

  return (
    <div
      ref={dialogRef}
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mermaid-dialog-title"
      tabIndex={-1}
      onClick={onClose}
    >
      <div className="modal-card mermaid-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2 id="mermaid-dialog-title">Mermaid to Sketchflow</h2>
            <p className="modal-subtitle">
              Paste flowchart syntax to insert editable shapes with bound arrows.
            </p>
          </div>
          <button
            type="button"
            className="tool-button"
            aria-label="Close Mermaid dialog"
            onClick={onClose}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="mermaid-examples">
          {EXAMPLES.map((ex) => (
            <button
              key={ex.label}
              type="button"
              className="action-button"
              onClick={() => setCode(ex.code)}
            >
              {ex.label}
            </button>
          ))}
        </div>

        <div className="mermaid-grid">
          <textarea
            className="mermaid-textarea"
            aria-label="Mermaid flowchart code"
            data-autofocus="true"
            spellCheck={false}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="flowchart TD&#10;  A[Start] --> B[End]"
          />

          <div className="mermaid-preview">
            {parsed.ok && previewSvg ? (
              <img
                src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(previewSvg)}`}
                alt="Mermaid diagram preview"
                className="mermaid-preview-img"
              />
            ) : (
              <div className="mermaid-error">{parsed.ok ? '' : parsed.error}</div>
            )}
          </div>
        </div>

        <div className="modal-footer">
          <span className="mermaid-meta">
            {parsed.ok
              ? `${parsed.graph.nodes.length} shapes · ${parsed.graph.edges.length} arrows`
              : 'Fix syntax to insert'}
          </span>
          <div className="confirm-actions">
            <button type="button" className="confirm-btn confirm-no" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="confirm-btn mermaid-insert-btn"
              disabled={!parsed.ok}
              onClick={handleInsert}
            >
              Insert diagram
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

