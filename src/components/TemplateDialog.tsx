import { useEffect, useRef, useState } from 'react';
import { useModalFocus } from '../hooks/useModalFocus';
import type { StarterTemplate } from '../templates';
import { useBoard } from '../store';

interface TemplateDialogProps {
  template: StarterTemplate | null;
  onClose: () => void;
}

export function TemplateDialog({ template, onClose }: TemplateDialogProps) {
  const theme = useBoard((s) => s.theme);
  const [preview, setPreview] = useState<{ id: string; svg: string; count: number } | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(Boolean(template), dialogRef, onClose);

  useEffect(() => {
    if (!template) return;
    let active = true;
    const els = template.build();
    void import('../serializer').then(async ({ elementsToSvg }) => {
      const svg = await elementsToSvg(els, {
        background: theme === 'dark' ? '#18191e' : '#f8f8f6',
        padding: 28,
      });
      if (!active) return;
      setPreview({ id: template.id, svg, count: els.length });
    });
    return () => {
      active = false;
    };
  }, [template, theme]);

  if (!template) return null;

  const activePreview = preview?.id === template.id ? preview : null;

  const handleAdd = () => {
    useBoard.getState().applyTemplate(template.build());
    onClose();
  };

  return (
    <div
      ref={dialogRef}
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="template-dialog-title"
      tabIndex={-1}
      onClick={onClose}
    >
      <div className="modal-card template-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2 id="template-dialog-title">{template.name}</h2>
            <p className="modal-subtitle">{template.description}</p>
          </div>
          <button
            type="button"
            className="tool-button"
            aria-label="Close template preview"
            onClick={onClose}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="template-preview-box">
          {activePreview ? (
            <img
              src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(activePreview.svg)}`}
              alt={`${template.name} preview`}
              className="template-preview-img"
            />
          ) : (
            <span className="mermaid-meta">Loading preview…</span>
          )}
        </div>

        <div className="modal-footer">
          <span className="mermaid-meta">
            {activePreview ? `${activePreview.count} editable items · Add to your board?` : ''}
          </span>
          <div className="confirm-actions">
            <button type="button" className="confirm-btn confirm-no" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="confirm-btn mermaid-insert-btn"
              onClick={handleAdd}
            >
              Add to board
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

