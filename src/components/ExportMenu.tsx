import { useEffect, useRef, useState } from 'react';
import { visibleElements } from '../elements';
import { useMenuKeyboard } from '../hooks/useMenuKeyboard';
import { useBoard } from '../store';
import type { StarterTemplate } from '../templates';

function downloadBlob(content: Blob | string, filename: string, mimeType?: string) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

interface TopRightMenuProps {
  onExportPng: (includeBackground: boolean) => void;
  onOpenMermaid: () => void;
  onStartPresent: () => void;
  onOpenHistory: () => void;
  onSelectTemplate: (template: StarterTemplate) => void;
}

export function TopRightMenu({
  onExportPng,
  onOpenMermaid,
  onStartPresent,
  onOpenHistory,
  onSelectTemplate,
}: TopRightMenuProps) {
  const [open, setOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [withBg, setWithBg] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [templates, setTemplates] = useState<StarterTemplate[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const exportTriggerRef = useRef<HTMLButtonElement>(null);
  const saveMenuRef = useRef<HTMLDivElement>(null);
  const saveTriggerRef = useRef<HTMLButtonElement>(null);

  const theme = useBoard((s) => s.theme);
  const toggleTheme = useBoard((s) => s.toggleTheme);
  const saveStatus = useBoard((s) => s.saveStatus);
  const autosaveEnabled = useBoard((s) => s.autosaveEnabled);
  const setAutosaveEnabled = useBoard((s) => s.setAutosaveEnabled);

  useEffect(() => {
    if (!open || templates) return;
    let active = true;
    void import('../templates').then((m) => {
      if (active) setTemplates(m.STARTER_TEMPLATES);
    });
    return () => {
      active = false;
    };
  }, [open, templates]);

  useEffect(() => {
    if (!open && !saveOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
        setSaveOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, [open, saveOpen]);

  useMenuKeyboard(open, exportMenuRef, () => setOpen(false), exportTriggerRef);
  useMenuKeyboard(saveOpen, saveMenuRef, () => setSaveOpen(false), saveTriggerRef);

  useEffect(() => {
    if (!error) return;
    const id = setTimeout(() => setError(null), 4500);
    return () => clearTimeout(id);
  }, [error]);

  const handleExportSvg = async () => {
    const { elementsToSvg } = await import('../serializer');
    const list = visibleElements(useBoard.getState().elements);
    const bg = withBg ? (theme === 'dark' ? '#121214' : '#fafaf8') : undefined;
    const svg = await elementsToSvg(list, { background: bg });
    downloadBlob(svg, 'sketchflow-board.svg', 'image/svg+xml;charset=utf-8');
    setOpen(false);
  };

  const handleExportJson = async () => {
    const { elementsToJson } = await import('../serializer');
    const json = elementsToJson(useBoard.getState().elements);
    downloadBlob(json, 'sketchflow-board.json', 'application/json;charset=utf-8');
    setOpen(false);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const [{ parseBoardJson }, text] = await Promise.all([
        import('../serializer'),
        file.text(),
      ]);
      const result = parseBoardJson(text);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      useBoard.getState().importElements(result.elements);
      setOpen(false);
    } catch {
      setError('Could not read the selected file.');
    }
  };

  const statusLabel = !autosaveEnabled
    ? 'Off'
    : saveStatus === 'saving'
      ? 'Saving…'
      : saveStatus === 'error'
        ? 'Error'
        : 'Saved';

  const handleSaveNow = () => {
    void import('../persistence').then((m) => m.saveBoardNow());
    setSaveOpen(false);
  };

  return (
    <div className="top-right-controls" ref={menuRef}>
      <div className="menu-anchor">
        <button
          ref={saveTriggerRef}
          type="button"
          className={`save-pill ${autosaveEnabled ? `save-${saveStatus}` : 'save-off'}`}
          data-no-tooltip="true"
          aria-label={`Save status: ${statusLabel}`}
          aria-live="polite"
          aria-expanded={saveOpen}
          aria-haspopup="menu"
          onClick={() => {
            setOpen(false);
            setSaveOpen((v) => !v);
          }}
        >
          <span className="save-dot" />
          {statusLabel}
        </button>

        {saveOpen && (
          <div ref={saveMenuRef} className="dropdown-menu save-dropdown" role="menu" aria-label="Save options">
            <div className="save-toggle-row">
              <span>Autosave</span>
              <button
                type="button"
                className={`toggle-switch ${autosaveEnabled ? 'is-on' : ''}`}
                role="switch"
                aria-label="Toggle autosave"
                aria-checked={autosaveEnabled}
                onClick={() => setAutosaveEnabled(!autosaveEnabled)}
              >
                <span className="toggle-thumb" />
              </button>
            </div>
            <button
              type="button"
              role="menuitem"
              className="menu-item"
              onClick={handleSaveNow}
            >
              Save now
            </button>
          </div>
        )}
      </div>

      <button
        type="button"
        className="chrome-icon-btn"
        aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
        onClick={toggleTheme}
      >
        {theme === 'dark' ? (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
          </svg>
        ) : (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" />
          </svg>
        )}
      </button>

      <div className="menu-anchor">
        <button
          type="button"
          className="chrome-icon-btn"
          aria-label="Keyboard shortcuts"
          title="Shortcuts (?)"
          onClick={() => useBoard.getState().setShortcutsOpen(true)}
        >
          <span style={{ fontWeight: 700, fontSize: 15 }}>?</span>
        </button>

        <button
          ref={exportTriggerRef}
          type="button"
          className="chrome-pill-btn"
          aria-label="Export and import menu"
          aria-expanded={open}
          aria-haspopup="menu"
          onClick={() => setOpen((v) => !v)}
        >
          Menu
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>

        {open && (
          <div ref={exportMenuRef} className="dropdown-menu" role="menu" aria-label="Export and import">
            <button
              type="button"
              role="menuitem"
              className="menu-item menu-item-accent"
              onClick={() => {
                onOpenMermaid();
                setOpen(false);
              }}
            >
              Mermaid to diagram…
            </button>
            <button
              type="button"
              role="menuitem"
              className="menu-item"
              onClick={() => {
                onStartPresent();
                setOpen(false);
              }}
            >
              Present frames
            </button>
            <button
              type="button"
              role="menuitem"
              className="menu-item"
              onClick={() => {
                onOpenHistory();
                setOpen(false);
              }}
            >
              Version history…
            </button>
            <div className="menu-divider" />
            <span className="menu-section-label">Starter templates</span>
            {templates?.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                role="menuitem"
                className="menu-item"
                title={tpl.description}
                onClick={() => {
                  onSelectTemplate(tpl);
                  setOpen(false);
                }}
              >
                {tpl.name}
              </button>
            ))}
            <div className="menu-divider" />
            <span className="menu-section-label">Export / Import</span>
            <label className="menu-checkbox">
              <input
                type="checkbox"
                checked={withBg}
                onChange={(e) => setWithBg(e.target.checked)}
              />
              Include background
            </label>
            <button
              type="button"
              role="menuitem"
              className="menu-item"
              onClick={() => {
                onExportPng(withBg);
                setOpen(false);
              }}
            >
              Export PNG (2×)
            </button>
            <button
              type="button"
              role="menuitem"
              className="menu-item"
              onClick={() => void handleExportSvg()}
            >
              Export SVG
            </button>
            <button
              type="button"
              role="menuitem"
              className="menu-item"
              onClick={() => void handleExportJson()}
            >
              Export JSON
            </button>
            <div className="menu-divider" />
            <button
              type="button"
              role="menuitem"
              className="menu-item"
              onClick={() => fileRef.current?.click()}
            >
              Import JSON…
            </button>
            <div className="menu-divider" />
            <div className="menu-privacy-note">Boards never leave your device.</div>
          </div>
        )}
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        hidden
        aria-label="Import JSON file"
        onChange={(e) => void handleImportFile(e)}
      />

      {error && (
        <div className="toast-error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}
