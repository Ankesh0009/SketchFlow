import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Canvas, type CanvasHandle } from './components/Canvas';
import { TopRightMenu } from './components/ExportMenu';
import { StylePanel } from './components/StylePanel';
import { Toolbar } from './components/Toolbar';
import { Tooltip } from './components/Tooltip';
import { useShortcuts } from './hooks/useShortcuts';
import { useBoard } from './store';
import type { StarterTemplate } from './templates';

const MermaidDialog = lazy(() =>
  import('./components/MermaidDialog').then((m) => ({ default: m.MermaidDialog })),
);
const HistoryDialog = lazy(() =>
  import('./components/HistoryDialog').then((m) => ({ default: m.HistoryDialog })),
);
const PresentationBar = lazy(() =>
  import('./components/PresentationBar').then((m) => ({ default: m.PresentationBar })),
);
const ShortcutsDialog = lazy(() =>
  import('./components/ShortcutsDialog').then((m) => ({ default: m.ShortcutsDialog })),
);
const TemplateDialog = lazy(() =>
  import('./components/TemplateDialog').then((m) => ({ default: m.TemplateDialog })),
);

function hasVisibleElements(elements: Record<string, { isDeleted: boolean }>): boolean {
  for (const key in elements) {
    if (!elements[key].isDeleted) return true;
  }
  return false;
}

const HINT_DISMISSED_KEY = 'sketchly:seen-hint:v1';

function hasSeenHint(): boolean {
  try {
    return localStorage.getItem(HINT_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function App() {
  const canvasRef = useRef<CanvasHandle>(null);
  const [mermaidOpen, setMermaidOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [previewTemplate, setPreviewTemplate] = useState<StarterTemplate | null>(null);
  const [presenting, setPresenting] = useState(false);
  const [hintDismissed, setHintDismissed] = useState<boolean>(hasSeenHint);
  const [notice, setNotice] = useState<string | null>(null);
  useShortcuts();
  const isEmpty = useBoard((s) => !hasVisibleElements(s.elements));
  const theme = useBoard((s) => s.theme);
  const tool = useBoard((s) => s.tool);
  const selectedCount = useBoard((s) => s.selectedIds.length);
  const toast = useBoard((s) => s.toast);
  const dismissToast = useBoard((s) => s.dismissToast);
  const shortcutsOpen = useBoard((s) => s.shortcutsOpen);

  useEffect(() => {
    if (hintDismissed || !isEmpty) return;
    const dismiss = () => {
      setHintDismissed(true);
      try {
        localStorage.setItem(HINT_DISMISSED_KEY, '1');
      } catch {
        // Ignore storage errors.
      }
    };
    window.addEventListener('pointerdown', dismiss, { once: true });
    return () => window.removeEventListener('pointerdown', dismiss);
  }, [hintDismissed, isEmpty]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => dismissToast(), 4500);
    return () => clearTimeout(id);
  }, [toast, dismissToast]);

  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(null), 3500);
    return () => clearTimeout(id);
  }, [notice]);

  const handleStartPresent = () => {
    const elements = useBoard.getState().elements;
    let hasFrame = false;
    for (const key in elements) {
      const el = elements[key];
      if (!el.isDeleted && el.type === 'frame') {
        hasFrame = true;
        break;
      }
    }
    if (!hasFrame) {
      setNotice('Add a Frame (F) first to use Presentation mode.');
      return;
    }
    setPresenting(true);
  };

  return (
    <>
      <a className="skip-link" href="#canvas">
        Skip to canvas
      </a>
      <Canvas ref={canvasRef} />
      <Tooltip />
      {!presenting && (
        <>
          <div className="brand-badge">
            <img
              className="brand-logo"
              src={theme === 'dark' ? '/logo-on-dark.svg' : '/logo.svg'}
              alt="Sketchflow"
              width={130}
              height={32}
            />
          </div>
          <Toolbar />
          <StylePanel />
          <TopRightMenu
            onExportPng={(withBg) => canvasRef.current?.exportPng(withBg)}
            onOpenMermaid={() => setMermaidOpen(true)}
            onStartPresent={handleStartPresent}
            onOpenHistory={() => setHistoryOpen(true)}
            onSelectTemplate={(tpl) => setPreviewTemplate(tpl)}
          />
        </>
      )}
      <Suspense fallback={null}>
        {presenting && (
          <PresentationBar active={presenting} onExit={() => setPresenting(false)} />
        )}
        {shortcutsOpen && <ShortcutsDialog />}
        {mermaidOpen && (
          <MermaidDialog open={mermaidOpen} onClose={() => setMermaidOpen(false)} />
        )}
        {historyOpen && (
          <HistoryDialog open={historyOpen} onClose={() => setHistoryOpen(false)} />
        )}
        {previewTemplate && (
          <TemplateDialog
            template={previewTemplate}
            onClose={() => setPreviewTemplate(null)}
          />
        )}
      </Suspense>
      <div id="canvas-help" className="sr-only">
        Drawing canvas. Choose a tool from the toolbar or use keyboard shortcuts. Arrow keys move
        the current selection. Press question mark for the full shortcut list.
      </div>
      <div className="sr-only" aria-live="polite">
        {`Tool: ${tool}. ${selectedCount === 0 ? 'No selection.' : `${selectedCount} selected.`}`}
      </div>
      {toast && (
        <div className="undo-toast" role="status">
          <span>{toast.message}</span>
          <button
            type="button"
            className="undo-toast-btn"
            onClick={() => {
              useBoard.getState().undo();
              dismissToast();
            }}
          >
            Undo
          </button>
          <button
            type="button"
            className="undo-toast-close"
            aria-label="Dismiss notification"
            onClick={dismissToast}
          >
            ×
          </button>
        </div>
      )}
      {notice && (
        <div className="toast-notice" role="status">
          {notice}
        </div>
      )}
      {isEmpty && !hintDismissed && !presenting && (
        <div className="empty-hint" aria-hidden="true">
          <p>Draw your canvas.</p>
        </div>
      )}
    </>
  );
}
