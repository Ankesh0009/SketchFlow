import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { hydrateBoard, startAutosave } from './persistence';
import { useBoard } from './store';
import './styles.css';

const stressParam = import.meta.env.DEV
  ? new URLSearchParams(window.location.search).get('stress')
  : null;
const stressCount = stressParam ? Number.parseInt(stressParam, 10) : 0;

if (import.meta.env.DEV && Number.isFinite(stressCount) && stressCount > 0) {
  void import('./stressBoard').then(({ buildStressBoard }) => {
    const board = buildStressBoard(stressCount);
    useBoard.getState().loadBoard(board, { x: 0, y: 0, scale: 0.6 });
  });
} else {
  hydrateBoard();
  startAutosave();
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {
      // Offline support is progressive; ignore registration failures.
    });
  });
}

// Root element is guaranteed in index.html.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
