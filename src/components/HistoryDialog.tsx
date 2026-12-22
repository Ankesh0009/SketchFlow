import { useEffect, useRef, useState } from 'react';
import { useModalFocus } from '../hooks/useModalFocus';
import {
  deleteSnapshot,
  listSnapshots,
  saveSnapshot,
  type BoardSnapshot,
} from '../persistence';
import { useBoard } from '../store';

function formatTimestamp(ms: number): string {
  return new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface HistoryDialogProps {
  open: boolean;
  onClose: () => void;
}

export function HistoryDialog({ open, onClose }: HistoryDialogProps) {
  const [snapshots, setSnapshots] = useState<BoardSnapshot[] | null>(null);
  const [label, setLabel] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(open, dialogRef, onClose);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void listSnapshots().then((rows) => {
      if (active) setSnapshots(rows);
    });
    return () => {
      active = false;
    };
  }, [open]);

  if (!open) return null;

  const loading = snapshots === null;
  const rows = snapshots ?? [];

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const { elements, viewport } = useBoard.getState();
    const defaultName = `Snapshot ${new Date().toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
    })}`;
    const created = await saveSnapshot(label || defaultName, elements, viewport);
    setLabel('');
    setSnapshots((prev) => [created, ...(prev ?? [])].slice(0, 25));
  };

  const handleRestore = (snap: BoardSnapshot) => {
    const store = useBoard.getState();
    store.importElements(snap.elements);
    store.setViewport(snap.viewport);
    onClose();
  };

  const handleDelete = async (id: string) => {
    await deleteSnapshot(id);
    setSnapshots((prev) => (prev ?? []).filter((s) => s.id !== id));
  };

  return (
    <div
      ref={dialogRef}
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="history-dialog-title"
      tabIndex={-1}
      onClick={onClose}
    >
      <div className="modal-card history-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2 id="history-dialog-title">Version history</h2>
            <p className="modal-subtitle">
              Saved locally in IndexedDB (keeps up to 25 snapshots).
            </p>
          </div>
          <button
            type="button"
            className="tool-button"
            aria-label="Close version history"
            onClick={onClose}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form className="history-save-row" onSubmit={handleSave}>
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Snapshot name (optional)…"
            aria-label="Snapshot name"
            maxLength={80}
            className="history-input"
          />
          <button type="submit" className="confirm-btn mermaid-insert-btn">
            Save snapshot
          </button>
        </form>

        <div className="history-list">
          {loading ? (
            <p className="history-empty">Loading snapshots…</p>
          ) : rows.length === 0 ? (
            <p className="history-empty">No snapshots saved yet. Save one before major edits.</p>
          ) : (
            rows.map((snap) => (
              <div key={snap.id} className="history-item">
                <div className="history-info">
                  <span className="history-name">{snap.name}</span>
                  <span className="history-meta">
                    {formatTimestamp(snap.createdAt)} · {snap.elementCount}{' '}
                    {snap.elementCount === 1 ? 'item' : 'items'}
                  </span>
                </div>
                <div className="confirm-actions">
                  <button
                    type="button"
                    className="confirm-btn confirm-no"
                    onClick={() => handleRestore(snap)}
                  >
                    Restore
                  </button>
                  <button
                    type="button"
                    className="tool-button"
                    aria-label={`Delete snapshot ${snap.name}`}
                    title="Delete snapshot"
                    onClick={() => void handleDelete(snap.id)}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
                    </svg>
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

