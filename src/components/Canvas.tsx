import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Arrow,
  Circle,
  Ellipse,
  Layer,
  Line,
  Path,
  Rect,
  Shape,
  Stage,
  Transformer,
} from 'react-konva';
import Konva from 'konva';
import {
  boundAnchorPoint,
  findBindTarget,
  findLinearEndBindTarget,
  recomputeBoundLinear,
} from '../binding';
import {
  lockedNodePose,
  selectionAllowsTransform,
  transformerTargetIds,
  unlockedElementIds,
} from '../lock';

// Cap canvas backing resolution at 2x to keep high-DPI screens fast with 1,000+ elements.
Konva.pixelRatio = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
import { FONT_FAMILY_CSS, createElement, nextMinZIndex, visibleElements } from '../elements';
import { getFreehandPath } from '../freehand';
import {
  boxFromPoints,
  cullToViewport,
  elementBounds,
  elementsInBox,
  estimateTextSize,
  hitTestElement,
  linearWorldEndpoints,
  normalizePoints,
  normalizeRadians,
  setLinearAngle,
} from '../geometry';
import { imageFileToElement, isAllowedImageFile } from '../images';
import { computeSnap, type SnapGuide } from '../snapping';
import { useBoard } from '../store';
import type { ElementBinding, Geometry, SketchElement } from '../types';
import { ShapeNode, type CanvasPointerEvent } from './ShapeNode';
import { ContextMenu, type ContextMenuState } from './ContextMenu';
import { SelectionBar, type SelectionBarHandle } from './SelectionBar';

const MIN_SIZE = 8;
const CLICK_DRAG_THRESHOLD = 4;
const GRID = 24;
const SELECTION_COLOR = '#4c6ef5';
const SNAP_COLOR = '#f03e3e';
const LASER_COLOR = '#fa5252';
const LASER_LIFETIME_MS = 700;
const PALM_REJECT_MS = 500;

interface LaserPoint {
  x: number;
  y: number;
  t: number;
}

export interface CanvasHandle {
  exportPng: (includeBackground: boolean) => void;
}

interface ShapeDraft {
  kind: 'shape';
  type: 'rectangle' | 'ellipse' | 'diamond' | 'sticky' | 'frame';
  originX: number;
  originY: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface LinearDraft {
  kind: 'linear';
  type: 'line' | 'arrow';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  startBinding: ElementBinding | null;
  endBinding: ElementBinding | null;
}

interface FreedrawDraft {
  kind: 'freedraw';
  points: number[];
  pressures: number[];
}

type Draft = ShapeDraft | LinearDraft | FreedrawDraft;

interface TextEditorState {
  id: string | null;
  mode: 'text' | 'sticky' | 'frame';
  x: number;
  y: number;
  width: number;
  height: number;
  value: string;
  fontSize: number;
  color: string;
}

function useWindowSize() {
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  useEffect(() => {
    const onResize = () => setSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return size;
}

function isPalmEvent(e: Event, lastPenTime: number): boolean {
  if ('touches' in e && Date.now() - lastPenTime < PALM_REJECT_MS) return true;
  if (
    'pointerType' in e &&
    (e as PointerEvent).pointerType === 'touch' &&
    Date.now() - lastPenTime < PALM_REJECT_MS
  ) {
    return true;
  }
  return false;
}

export const Canvas = forwardRef<CanvasHandle>(function Canvas(_, ref) {
  const hostRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const selectionBarRef = useRef<SelectionBarHandle>(null);
  const transformerRef = useRef<Konva.Transformer>(null);
  const startHandleRef = useRef<Konva.Circle>(null);
  const endHandleRef = useRef<Konva.Circle>(null);
  const nodes = useRef(new Map<string, Konva.Node>());
  const dragOrigins = useRef<Map<string, { x: number; y: number }> | null>(null);
  const pendingSelectRef = useRef<{
    ids: string[] | null;
    x: number;
    y: number;
    fromTransformer: boolean;
  } | null>(null);
  const selectionDraggedRef = useRef(false);
  const draftRef = useRef<Draft | null>(null);
  const marqueeRef = useRef<{
    originX: number;
    originY: number;
    box: Geometry;
    additive: boolean;
  } | null>(null);
  const eraserHitsRef = useRef<Set<string> | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const textOpenedAtRef = useRef<number>(0);
  const lastPenTimeRef = useRef<number>(0);
  const laserActiveRef = useRef(false);
  const laserPointsRef = useRef<LaserPoint[]>([]);
  const laserRafRef = useRef<number | null>(null);

  const [draft, setDraft] = useState<Draft | null>(null);
  const [marquee, setMarquee] = useState<Geometry | null>(null);
  const [snapGuides, setSnapGuides] = useState<SnapGuide[]>([]);
  const [bindHighlightId, setBindHighlightId] = useState<string | null>(null);
  const [erasedPreview, setErasedPreview] = useState<Set<string>>(() => new Set());
  const [pendingEraseIds, setPendingEraseIds] = useState<string[] | null>(null);
  const [eraserTrail, setEraserTrail] = useState<{ x: number; y: number }[]>([]);
  const [eraserPos, setEraserPos] = useState<{ x: number; y: number } | null>(null);
  const [laserPos, setLaserPos] = useState<{ x: number; y: number } | null>(null);
  const [laserTrail, setLaserTrail] = useState<{ points: LaserPoint[]; now: number }>({
    points: [],
    now: 0,
  });
  const overlayRafRef = useRef<number | null>(null);
  const eraserTrailRef = useRef<{ x: number; y: number }[]>([]);
  const eraserPosRef = useRef<{ x: number; y: number } | null>(null);
  const laserPosRef = useRef<{ x: number; y: number } | null>(null);
  const snapGuidesRef = useRef<SnapGuide[]>([]);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [textEditor, setTextEditorState] = useState<TextEditorState | null>(null);
  const textEditorRef = useRef<TextEditorState | null>(null);
  const setTextEditor = useCallback(
    (next: TextEditorState | null | ((prev: TextEditorState | null) => TextEditorState | null)) => {
      const resolved = typeof next === 'function' ? next(textEditorRef.current) : next;
      textEditorRef.current = resolved;
      setTextEditorState(resolved);
    },
    [],
  );
  const [imageError, setImageError] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const size = useWindowSize();

  const elements = useBoard((s) => s.elements);
  const selectedIds = useBoard((s) => s.selectedIds);
  const tool = useBoard((s) => s.tool);
  const viewport = useBoard((s) => s.viewport);
  const theme = useBoard((s) => s.theme);
  const defaultStyle = useBoard((s) => s.defaultStyle);
  const laserSettings = useBoard((s) => s.laserSettings);
  const eraserSettings = useBoard((s) => s.eraserSettings);

  const sortedList = useMemo(() => visibleElements(elements), [elements]);
  const sortedListRef = useRef<SketchElement[]>(sortedList);
  useEffect(() => {
    sortedListRef.current = sortedList;
  }, [sortedList]);

  // Update grid background imperatively via CSS variables so pan/zoom avoid React style diffs.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const dot = GRID * viewport.scale;
    host.style.setProperty('--grid-size', `${dot}px`);
    host.style.setProperty('--grid-x', `${viewport.x}px`);
    host.style.setProperty('--grid-y', `${viewport.y}px`);
    host.style.setProperty(
      '--grid-image',
      dot >= 8 ? 'radial-gradient(circle, var(--grid-dot) 1px, transparent 1.5px)' : 'none',
    );
  }, [viewport]);

  const culledList = useMemo(
    () => cullToViewport(sortedList, viewport, size.width, size.height, 140),
    [sortedList, viewport, size.width, size.height],
  );

  const panMode = tool === 'hand' || spaceHeld;
  const interactive = tool === 'select' && !spaceHeld;

  const singleLinear = useMemo(() => {
    if (!interactive || selectedIds.length !== 1) return null;
    const el = elements[selectedIds[0]];
    if (!el || el.isDeleted || (el.type !== 'line' && el.type !== 'arrow')) return null;
    const pts = el.points ?? [0, 0, el.width, el.height];
    if (pts.length < 4) return null;
    return el;
  }, [interactive, selectedIds, elements]);

  const flushOverlayPaint = useCallback(() => {
    overlayRafRef.current = null;
    setDraft(draftRef.current);
    setMarquee(marqueeRef.current ? { ...marqueeRef.current.box } : null);
    setEraserTrail(eraserTrailRef.current);
    setEraserPos(eraserPosRef.current);
    setLaserPos(laserPosRef.current);
    setSnapGuides(snapGuidesRef.current);
  }, []);

  const scheduleOverlayPaint = useCallback(() => {
    if (overlayRafRef.current !== null) return;
    overlayRafRef.current = requestAnimationFrame(flushOverlayPaint);
  }, [flushOverlayPaint]);

  const updateDraft = useCallback(
    (next: Draft | null) => {
      draftRef.current = next;
      if (next) scheduleOverlayPaint();
      else setDraft(null);
    },
    [scheduleOverlayPaint],
  );

  const ensureLaserLoop = useCallback(() => {
    if (laserRafRef.current !== null) return;
    const tick = () => {
      const now = performance.now();
      const lifetime = useBoard.getState().laserSettings.fadeMs;
      const alive = laserPointsRef.current.filter((pt) => now - pt.t < lifetime);
      laserPointsRef.current = alive;
      setLaserTrail({ points: alive.slice(), now });
      if (alive.length > 0 || laserActiveRef.current) {
        laserRafRef.current = requestAnimationFrame(tick);
      } else {
        laserRafRef.current = null;
      }
    };
    laserRafRef.current = requestAnimationFrame(tick);
  }, []);

  useEffect(() => {
    return () => {
      if (laserRafRef.current !== null) cancelAnimationFrame(laserRafRef.current);
      if (overlayRafRef.current !== null) cancelAnimationFrame(overlayRafRef.current);
    };
  }, []);

  // Auto-dismiss image toast errors.
  useEffect(() => {
    if (!imageError) return;
    const id = setTimeout(() => setImageError(null), 4000);
    return () => clearTimeout(id);
  }, [imageError]);

  // Image paste from OS clipboard (F16).
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')
      )
        return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (!file) continue;
          e.preventDefault();
          const vp = useBoard.getState().viewport;
          const cx = (window.innerWidth / 2 - vp.x) / vp.scale;
          const cy = (window.innerHeight / 2 - vp.y) / vp.scale;
          void imageFileToElement(file, cx, cy)
            .then((el) => {
              const store = useBoard.getState();
              store.addElement(el);
              store.select([el.id]);
              store.setTool('select');
            })
            .catch((err: unknown) => {
              setImageError(err instanceof Error ? err.message : 'Failed to paste image.');
            });
          break;
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  // Drag & drop image files onto the canvas (F16).
  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files).filter((f) => isAllowedImageFile(f));
    if (files.length === 0) {
      if (e.dataTransfer.files.length > 0) {
        setImageError('Only PNG, JPEG, WebP, and GIF images are supported.');
      }
      return;
    }
    const vp = useBoard.getState().viewport;
    const baseX = (e.clientX - vp.x) / vp.scale;
    const baseY = (e.clientY - vp.y) / vp.scale;
    files.forEach((file, idx) => {
      void imageFileToElement(file, baseX + idx * 24, baseY + idx * 24)
        .then((el) => {
          const store = useBoard.getState();
          store.addElement(el);
          store.select([el.id]);
          store.setTool('select');
        })
        .catch((err: unknown) => {
          setImageError(err instanceof Error ? err.message : 'Failed to add image.');
        });
    });
  };

  // PNG export exposed to TopRightMenu
  useImperativeHandle(ref, () => ({
    exportPng(includeBackground: boolean) {
      const stage = stageRef.current;
      const transformer = transformerRef.current;
      if (!stage) return;
      const prevVisible = transformer?.visible() ?? true;
      transformer?.visible(false);
      const bg = theme === 'dark' ? '#121214' : '#fafaf8';
      const dataUrl = stage.toDataURL({ pixelRatio: 2, mimeType: 'image/png' });
      transformer?.visible(prevVisible);

      const triggerDownload = (url: string) => {
        const a = document.createElement('a');
        a.href = url;
        a.download = 'sketchflow-board.png';
        document.body.appendChild(a);
        a.click();
        a.remove();
      };

      if (!includeBackground) {
        triggerDownload(dataUrl);
        return;
      }

      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          triggerDownload(dataUrl);
          return;
        }
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        triggerDownload(canvas.toDataURL('image/png'));
      };
      img.src = dataUrl;
    },
  }));

  // Hold space to pan.
  useEffect(() => {
    const isTyping = (t: EventTarget | null) =>
      t instanceof HTMLElement &&
      (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || isTyping(e.target)) return;
      e.preventDefault();
      setSpaceHeld(true);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpaceHeld(false);
    };
    const blur = () => setSpaceHeld(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, []);

  useEffect(() => {
    if (!textEditor) return;
    textOpenedAtRef.current = Date.now();
    const raf = requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [textEditor?.id, textEditor?.x, textEditor?.y]);

  // Attach Transformer to unlocked selected non-linear nodes only.
  useEffect(() => {
    const transformer = transformerRef.current;
    if (!transformer) return;
    const attached = transformerTargetIds(selectedIds, elements, {
      interactive,
      singleLinear: Boolean(singleLinear),
    })
      .map((id) => nodes.current.get(id))
      .filter((node): node is Konva.Node => Boolean(node));
    transformer.nodes(attached);
    transformer.getLayer()?.batchDraw();
  }, [selectedIds, culledList, interactive, singleLinear, elements]);

  // Finish gestures even if pointer leaves stage.
  useEffect(() => {
    const finish = (ev: PointerEvent) => {
      laserActiveRef.current = false;
      if (overlayRafRef.current !== null) {
        cancelAnimationFrame(overlayRafRef.current);
        overlayRafRef.current = null;
      }

      const eraserHits = eraserHitsRef.current;
      if (eraserHits) {
        eraserHitsRef.current = null;
        eraserTrailRef.current = [];
        setEraserTrail([]);
        if (eraserHits.size > 0) {
          const store = useBoard.getState();
          if (store.eraserSettings.confirmBeforeErase) {
            setPendingEraseIds(Array.from(eraserHits));
          } else {
            store.deleteElementsByIds(Array.from(eraserHits));
            setErasedPreview(new Set());
            if (store.eraserSettings.autoSelectAfterErase) {
              setEraserPos(null);
              store.setTool('select');
            }
          }
        } else {
          setErasedPreview(new Set());
        }
      }

      const m = marqueeRef.current;
      if (m) {
        marqueeRef.current = null;
        setMarquee(null);
        const store = useBoard.getState();
        if (m.box.width > 3 || m.box.height > 3) {
          const hits = elementsInBox(store.elements, m.box);
          if (m.additive) store.select(Array.from(new Set([...store.selectedIds, ...hits])));
          else store.select(hits);
        } else if (!m.additive) {
          store.select([]);
        }
      }

      const pending = pendingSelectRef.current;
      pendingSelectRef.current = null;
      const dragged = selectionDraggedRef.current;
      selectionDraggedRef.current = false;
      if (pending && !dragged && ev.type !== 'pointercancel') {
        const dist = Math.hypot(ev.clientX - pending.x, ev.clientY - pending.y);
        if (dist <= CLICK_DRAG_THRESHOLD) {
          const store = useBoard.getState();
          if (pending.fromTransformer) {
            const stage = stageRef.current;
            const p = stage?.getRelativePointerPosition();
            if (p) {
              const hits = sortedListRef.current.filter((el) =>
                hitTestElement(el, p.x, p.y, 4 / store.viewport.scale),
              );
              const hit = hits.length > 0 ? hits[hits.length - 1] : null;
              if (hit && store.selectedIds.includes(hit.id)) {
                const topGroup = hit.groupIds?.[0];
                const groupMembers = topGroup
                  ? sortedListRef.current
                      .filter((item) => item.groupIds?.includes(topGroup))
                      .map((item) => item.id)
                  : [hit.id];
                store.select(groupMembers);
              }
            }
          } else if (pending.ids) {
            store.select(pending.ids);
          }
        }
      }

      const d = draftRef.current;
      if (!d) return;
      updateDraft(null);
      setBindHighlightId(null);
      const store = useBoard.getState();
      const style = store.defaultStyle;

      if (d.kind === 'shape') {
        if (d.width < 4 && d.height < 4) return;
        if (d.type === 'sticky') {
          const el = createElement(
            'sticky',
            { x: d.x, y: d.y, width: Math.max(d.width, 140), height: Math.max(d.height, 96) },
            {
              ...style,
              fillColor: style.fillColor === 'transparent' ? '#ffec99' : style.fillColor,
              roughness: 0,
              text: '',
            },
          );
          store.addElement(el);
          store.select([el.id]);
          store.setTool('select');
          setTextEditor({
            id: el.id,
            mode: 'sticky',
            x: el.x + 12,
            y: el.y + 12,
            width: el.width - 24,
            height: el.height - 24,
            value: '',
            fontSize: el.fontSize || 16,
            color: '#1e1e1e',
          });
          return;
        }
        if (d.type === 'frame') {
          const el = createElement(
            'frame',
            { x: d.x, y: d.y, width: Math.max(d.width, 180), height: Math.max(d.height, 120) },
            {
              ...style,
              roughness: 0,
              label: 'Frame',
              zIndex: nextMinZIndex(store.elements),
            },
          );
          store.addElement(el);
          store.select([el.id]);
          store.setTool('select');
          return;
        }
        const el = createElement(
          d.type,
          { x: d.x, y: d.y, width: Math.max(d.width, 1), height: Math.max(d.height, 1) },
          style,
        );
        store.addElement(el);
        store.select([el.id]);
        if (!store.toolLocked) store.setTool('select');
      } else if (d.kind === 'linear') {
        if (Math.hypot(d.x2 - d.x1, d.y2 - d.y1) < 6) return;
        const norm = normalizePoints([d.x1, d.y1, d.x2, d.y2]);
        const el = createElement(
          d.type,
          { x: norm.offsetX, y: norm.offsetY, width: norm.width, height: norm.height },
          {
            ...style,
            points: norm.points,
            startBinding: d.startBinding,
            endBinding: d.endBinding,
          },
        );
        const bound = recomputeBoundLinear(el, { ...store.elements, [el.id]: el });
        store.addElement(bound ? { ...el, ...bound } : el);
        store.select([el.id]);
        if (!store.toolLocked) store.setTool('select');
      } else if (d.kind === 'freedraw') {
        if (d.points.length < 4) {
          // Single tap in Pen mode: select any element or stroke under the tap point.
          if (d.points.length >= 2) {
            const tx = d.points[0];
            const ty = d.points[1];
            const candidates = sortedListRef.current.filter((el) =>
              hitTestElement(el, tx, ty, 10 / store.viewport.scale),
            );
            if (candidates.length > 0) {
              const hit = candidates[candidates.length - 1];
              store.select([hit.id]);
              store.setTool('select');
            }
          }
          return;
        }
        const norm = normalizePoints(d.points);
        const el = createElement(
          'freedraw',
          { x: norm.offsetX, y: norm.offsetY, width: norm.width, height: norm.height },
          { ...style, points: norm.points, pressures: d.pressures },
        );
        store.addElement(el);
      }
    };
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    return () => {
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
    };
  }, [updateDraft]);

  const register = useCallback((id: string, node: Konva.Node | null) => {
    if (node) nodes.current.set(id, node);
    else nodes.current.delete(id);
  }, []);

  // Inline text / sticky / frame label commit (idempotent, outside React updater so StrictMode never duplicates).
  const commitTextEditor = useCallback(() => {
    const current = textEditorRef.current;
    if (!current) return;
    textEditorRef.current = null;
    setTextEditorState(null);

    const store = useBoard.getState();
    const val = current.value;
    if (current.mode === 'frame' && current.id) {
      store.updateElements({ [current.id]: { label: val.trim() || 'Frame' } });
      return;
    }
    if (current.mode === 'sticky' && current.id) {
      const el = store.elements[current.id];
      if (el) {
        const charsPerLine = Math.max(
          10,
          Math.floor((el.width - 24) / ((el.fontSize || 16) * 0.58)),
        );
        const wrappedLines = val
          .split('\n')
          .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / charsPerLine)), 0);
        const minHeight = Math.max(
          el.height,
          Math.ceil(wrappedLines * (el.fontSize || 16) * 1.35 + 28),
        );
        store.updateElements({ [current.id]: { text: val, height: minHeight } });
      }
      return;
    }
    if (val.trim().length === 0) {
      if (current.id) store.deleteElementsByIds([current.id]);
      return;
    }
    const activeEl = current.id ? store.elements[current.id] : null;
    const fontFamily = activeEl?.fontFamily ?? store.defaultStyle.fontFamily;
    const fontBold = activeEl?.fontBold ?? store.defaultStyle.fontBold;
    const fontItalic = activeEl?.fontItalic ?? store.defaultStyle.fontItalic;
    const measured = estimateTextSize(
      val,
      current.fontSize,
      fontBold,
      fontItalic,
      FONT_FAMILY_CSS[fontFamily] ?? FONT_FAMILY_CSS.sans,
    );
    if (current.id) {
      store.updateElements({
        [current.id]: { text: val, width: measured.width, height: measured.height },
      });
    } else {
      const el = createElement(
        'text',
        { x: current.x, y: current.y, width: measured.width, height: measured.height },
        { ...store.defaultStyle, text: val, fontSize: current.fontSize },
      );
      store.addElement(el);
      store.select([el.id]);
      store.setTool('select');
    }
  }, []);

  const handleShapeDoubleClick = useCallback((id: string) => {
    const el = useBoard.getState().elements[id];
    if (!el || el.isDeleted || el.locked) return;
    if (el.type === 'text') {
      setTextEditor({
        id: el.id,
        mode: 'text',
        x: el.x,
        y: el.y,
        width: el.width,
        height: el.height,
        value: el.text ?? '',
        fontSize: el.fontSize || 22,
        color: el.strokeColor,
      });
    } else if (el.type === 'sticky') {
      setTextEditor({
        id: el.id,
        mode: 'sticky',
        x: el.x + 12,
        y: el.y + 12,
        width: Math.max(40, el.width - 24),
        height: Math.max(40, el.height - 24),
        value: el.text ?? '',
        fontSize: el.fontSize || 16,
        color: '#1e1e1e',
      });
    } else if (el.type === 'frame') {
      setTextEditor({
        id: el.id,
        mode: 'frame',
        x: el.x + 2,
        y: el.y - 24,
        width: Math.max(120, Math.min(260, el.width)),
        height: 24,
        value: el.label ?? 'Frame',
        fontSize: 13,
        color: el.strokeColor,
      });
    }
  }, []);

  // Shape selection with group expansion (F15).
  const handleShapeDown = useCallback((e: CanvasPointerEvent, id: string) => {
    const store = useBoard.getState();
    if (store.tool !== 'select') return;
    const el = store.elements[id];
    if (!el) return;

    const topGroup = el.groupIds?.[0];
    const groupMembers = topGroup
      ? sortedListRef.current
          .filter((item) => item.groupIds?.includes(topGroup))
          .map((item) => item.id)
      : [id];

    const shift = 'shiftKey' in e.evt && e.evt.shiftKey;
    const button = 'button' in e.evt && typeof e.evt.button === 'number' ? e.evt.button : 0;
    pendingSelectRef.current = null;
    if (shift) {
      const hasAll = groupMembers.every((mid) => store.selectedIds.includes(mid));
      if (hasAll) store.select(store.selectedIds.filter((sid) => !groupMembers.includes(sid)));
      else store.select(Array.from(new Set([...store.selectedIds, ...groupMembers])));
    } else if (!store.selectedIds.includes(id)) {
      store.select(groupMembers);
    } else if (button === 0 && store.selectedIds.length > 1) {
      const point =
        'clientX' in e.evt && typeof e.evt.clientX === 'number'
          ? { x: e.evt.clientX, y: e.evt.clientY }
          : null;
      if (point) {
        pendingSelectRef.current = {
          ids: groupMembers,
          x: point.x,
          y: point.y,
          fromTransformer: false,
        };
      }
    }
  }, []);

  const pinLockedSelectedNodes = useCallback(() => {
    const { selectedIds: selected, elements: current } = useBoard.getState();
    for (const id of selected) {
      const el = current[id];
      if (!el || el.isDeleted || !el.locked) continue;
      const node = nodes.current.get(id);
      if (!node) continue;
      const pose = lockedNodePose(el);
      node.position({ x: pose.x, y: pose.y });
      node.rotation(pose.rotation);
      node.scale({ x: 1, y: 1 });
    }
  }, []);

  const handleDragStart = useCallback(
    (id: string) => {
      const { selectedIds: selected, elements: current } = useBoard.getState();
      const ids = selected.includes(id) ? unlockedElementIds(selected, current) : [id];
      const origins = new Map<string, { x: number; y: number }>();
      for (const nodeId of ids) {
        if (current[nodeId]?.locked) continue;
        const node = nodes.current.get(nodeId);
        if (node) origins.set(nodeId, node.position());
      }
      dragOrigins.current = origins;
      selectionDraggedRef.current = true;
      pinLockedSelectedNodes();
    },
    [pinLockedSelectedNodes],
  );

  // Multi-select drag + snapping & alignment guides (F14).
  const syncSelectionBarLive = useCallback(() => {
    const bar = selectionBarRef.current;
    const tr = transformerRef.current;
    if (!bar || !tr) return;
    const attached = tr.nodes();
    if (attached.length === 0) return;

    const rect = tr.getClientRect({ skipStroke: true });
    if (rect.width === 0 && rect.height === 0) return;
    bar.updatePosition(rect);
  }, []);

  const handleLiveRotate = useCallback(
    (angleRadians: number) => {
      const store = useBoard.getState();
      const deg = (angleRadians * 180) / Math.PI;
      for (const id of store.selectedIds) {
        const el = store.elements[id];
        if (!el || el.locked) continue;
        const node = nodes.current.get(id);
        if (!node) continue;
        if (el.type === 'line' || el.type === 'arrow') {
          const preview = setLinearAngle(el, angleRadians);
          node.rotation(0);
          node.position({
            x: preview.x + preview.width / 2,
            y: preview.y + preview.height / 2,
          });
          node.offset({ x: preview.width / 2, y: preview.height / 2 });
          node.size({ width: preview.width, height: preview.height });
          if (node.getClassName() === 'Line' || node.getClassName() === 'Arrow') {
            (node as Konva.Line).points(preview.points ?? []);
          } else {
            const current = Math.atan2(
              linearWorldEndpoints(el).y2 - linearWorldEndpoints(el).y1,
              linearWorldEndpoints(el).x2 - linearWorldEndpoints(el).x1,
            );
            node.rotation(((angleRadians - current) * 180) / Math.PI);
          }
          const start = preview.points ?? [0, 0, preview.width, preview.height];
          startHandleRef.current?.position({
            x: preview.x + start[0],
            y: preview.y + start[1],
          });
          endHandleRef.current?.position({
            x: preview.x + start[start.length - 2],
            y: preview.y + start[start.length - 1],
          });
        } else {
          node.rotation(deg);
        }
      }
      transformerRef.current?.forceUpdate();
      transformerRef.current?.getLayer()?.batchDraw();
      startHandleRef.current?.getLayer()?.batchDraw();
      syncSelectionBarLive();
    },
    [syncSelectionBarLive],
  );

  const handleCommitRotate = useCallback((angleRadians: number) => {
    const store = useBoard.getState();
    const patches: Record<string, Partial<SketchElement>> = {};
    for (const id of store.selectedIds) {
      const el = store.elements[id];
      if (!el || el.isDeleted || el.locked) continue;
      patches[id] =
        el.type === 'line' || el.type === 'arrow'
          ? setLinearAngle(el, angleRadians)
          : { angle: normalizeRadians(angleRadians) };
      if (el.type === 'line' || el.type === 'arrow') {
        nodes.current.get(id)?.rotation(0);
      }
    }
    store.updateElements(patches);
  }, []);

  const handleDragMove = useCallback(
    (e: Konva.KonvaEventObject<DragEvent>, id: string) => {
      const origins = dragOrigins.current;
      const origin = origins?.get(id);
      if (!origins || !origin) return;

      let dx = e.target.x() - origin.x;
      let dy = e.target.y() - origin.y;

      const store = useBoard.getState();
      const el = store.elements[id];
      if (el) {
        const movingBox: Geometry = {
          x: origin.x + dx - el.width / 2,
          y: origin.y + dy - el.height / 2,
          width: el.width,
          height: el.height,
        };
        const otherBoxes = sortedListRef.current
          .filter((other) => !origins.has(other.id))
          .map((other) => elementBounds(other));
        const snap = computeSnap(movingBox, otherBoxes, 6 / store.viewport.scale);
        dx += snap.dx;
        dy += snap.dy;
        snapGuidesRef.current = snap.guides;
        scheduleOverlayPaint();
        e.target.position({ x: origin.x + dx, y: origin.y + dy });
      }

      origins.forEach((o, otherId) => {
        if (otherId !== id) nodes.current.get(otherId)?.position({ x: o.x + dx, y: o.y + dy });
      });
      pinLockedSelectedNodes();
      transformerRef.current?.forceUpdate();
      syncSelectionBarLive();
    },
    [pinLockedSelectedNodes, scheduleOverlayPaint, syncSelectionBarLive],
  );

  const handleDragEnd = useCallback(() => {
    const origins = dragOrigins.current;
    dragOrigins.current = null;
    snapGuidesRef.current = [];
    setSnapGuides([]);
    if (!origins) return;
    const { elements: current, updateElements } = useBoard.getState();
    const patches: Record<string, Partial<SketchElement>> = {};
    origins.forEach((_, id) => {
      const node = nodes.current.get(id);
      const el = current[id];
      if (node && el && !el.locked)
        patches[id] = { x: node.x() - el.width / 2, y: node.y() - el.height / 2 };
    });
    pinLockedSelectedNodes();
    updateElements(patches);
  }, [pinLockedSelectedNodes]);

  const handleTransformEnd = useCallback(() => {
    const transformer = transformerRef.current;
    if (!transformer) return;
    const { elements: current, updateElements } = useBoard.getState();
    const patches: Record<string, Partial<SketchElement>> = {};
    for (const node of transformer.nodes()) {
      const el = current[node.id()];
      if (!el || el.locked) {
        node.scale({ x: 1, y: 1 });
        continue;
      }
      const scaleX = node.scaleX();
      const scaleY = node.scaleY();
      const width = Math.max(MIN_SIZE, node.width() * scaleX);
      const height = Math.max(MIN_SIZE, node.height() * scaleY);
      const patch: Partial<SketchElement> = {
        x: node.x() - width / 2,
        y: node.y() - height / 2,
        width,
        height,
        angle: normalizeRadians((node.rotation() * Math.PI) / 180),
      };
      if (el.type === 'text') {
        const scaledFont = Math.max(
          10,
          Math.min(
            96,
            Math.round((el.fontSize || 22) * ((Math.abs(scaleX) + Math.abs(scaleY)) / 2)),
          ),
        );
        patch.fontSize = scaledFont;
        const measured = estimateTextSize(
          el.text ?? '',
          scaledFont,
          el.fontBold,
          el.fontItalic,
          FONT_FAMILY_CSS[el.fontFamily] ?? FONT_FAMILY_CSS.sans,
        );
        patch.width = measured.width;
        patch.height = measured.height;
        patch.x = node.x() - patch.width / 2;
        patch.y = node.y() - patch.height / 2;
      } else if (el.type === 'freedraw' && el.points) {
        patch.points = el.points.map((v, idx) => (idx % 2 === 0 ? v * scaleX : v * scaleY));
      }
      patches[el.id] = patch;
      node.scale({ x: 1, y: 1 });
    }
    pinLockedSelectedNodes();
    updateElements(patches);
  }, [pinLockedSelectedNodes]);

  // Dragging directly on the Transformer's bounding box moves ALL selected elements cleanly.
  const handleTransformerPointerDown = useCallback((e: CanvasPointerEvent) => {
    const transformer = transformerRef.current;
    if (!transformer) return;
    // Let resize/rotate handles work normally.
    if (e.target.name() !== 'back') return;
    const stage = transformer.getStage();
    const p = stage?.getRelativePointerPosition();
    if (!p) return;

    const store = useBoard.getState();
    const shift = 'shiftKey' in e.evt && e.evt.shiftKey;
    const button = 'button' in e.evt && typeof e.evt.button === 'number' ? e.evt.button : 0;
    pendingSelectRef.current = null;
    if (store.selectedIds.length !== 1) {
      if (shift) {
        const hits = sortedListRef.current.filter((el) =>
          hitTestElement(el, p.x, p.y, 4 / store.viewport.scale),
        );
        const hit = hits.length > 0 ? hits[hits.length - 1] : null;
        if (!hit) return;
        const topGroup = hit.groupIds?.[0];
        const groupMembers = topGroup
          ? sortedListRef.current
              .filter((item) => item.groupIds?.includes(topGroup))
              .map((item) => item.id)
          : [hit.id];
        const hasAll = groupMembers.every((mid) => store.selectedIds.includes(mid));
        if (hasAll) store.select(store.selectedIds.filter((sid) => !groupMembers.includes(sid)));
        else store.select(Array.from(new Set([...store.selectedIds, ...groupMembers])));
        e.cancelBubble = true;
        return;
      }
      if (button === 0 && 'clientX' in e.evt && typeof e.evt.clientX === 'number') {
        pendingSelectRef.current = {
          ids: null,
          x: e.evt.clientX,
          y: e.evt.clientY,
          fromTransformer: true,
        };
      }
      return;
    }
    const selectedId = store.selectedIds[0];
    const selectedEl = store.elements[selectedId];
    if (!selectedEl || selectedEl.isDeleted) return;

    const selectedArea = selectedEl.width * selectedEl.height;
    const candidates = sortedListRef.current.filter((el) => {
      if (el.id === selectedId) return false;
      if (!hitTestElement(el, p.x, p.y, 4 / store.viewport.scale)) return false;
      // Prefer elements strictly smaller than or rendered above the selected shape.
      const area = el.width * el.height;
      return area < selectedArea || el.zIndex > selectedEl.zIndex;
    });

    if (candidates.length === 0) return;
    // Prefer text elements, then smallest area, then highest zIndex.
    candidates.sort((a, b) => {
      const aText = a.type === 'text' ? 0 : 1;
      const bText = b.type === 'text' ? 0 : 1;
      if (aText !== bText) return aText - bText;
      const areaDiff = a.width * a.height - b.width * b.height;
      if (Math.abs(areaDiff) > 1) return areaDiff;
      return a.zIndex > b.zIndex ? -1 : 1;
    });

    const hit = candidates[0];
    if (shift) store.toggleSelect(hit.id);
    else store.select([hit.id]);
    e.cancelBubble = true;
  }, []);

  const handleTransformerDblClick = useCallback(
    (e: CanvasPointerEvent) => {
      if (e.target.name() !== 'back') return;
      const store = useBoard.getState();
      if (store.selectedIds.length !== 1) return;
      const id = store.selectedIds[0];
      const el = store.elements[id];
      if (!el || el.isDeleted) return;
      if (el.type === 'text' || el.type === 'sticky' || el.type === 'frame') {
        e.cancelBubble = true;
        handleShapeDoubleClick(id);
      }
    },
    [handleShapeDoubleClick],
  );

  const handleTransformerDragStart = useCallback(() => {
    const { selectedIds: selected, elements: current } = useBoard.getState();
    const origins = new Map<string, { x: number; y: number }>();
    for (const id of unlockedElementIds(selected, current)) {
      const node = nodes.current.get(id);
      if (node) origins.set(id, node.position());
    }
    dragOrigins.current = origins;
    selectionDraggedRef.current = true;
    pinLockedSelectedNodes();
  }, [pinLockedSelectedNodes]);

  const handleTransformerDragMove = useCallback(() => {
    pinLockedSelectedNodes();
    syncSelectionBarLive();
  }, [pinLockedSelectedNodes, syncSelectionBarLive]);

  const handleTransformerDragEnd = useCallback(() => {
    const origins = dragOrigins.current;
    dragOrigins.current = null;
    snapGuidesRef.current = [];
    setSnapGuides([]);
    const { elements: current, selectedIds: selected, updateElements } = useBoard.getState();
    const ids = origins ? Array.from(origins.keys()) : selected;
    const patches: Record<string, Partial<SketchElement>> = {};
    for (const id of ids) {
      const node = nodes.current.get(id);
      const el = current[id];
      if (node && el && !el.locked)
        patches[id] = { x: node.x() - el.width / 2, y: node.y() - el.height / 2 };
    }
    pinLockedSelectedNodes();
    updateElements(patches);
  }, [pinLockedSelectedNodes]);

  // Line / arrow endpoint handle drag with binding snap (F13).
  const handleEndpointDrag = useCallback(
    (el: SketchElement, index: 0 | 1, x: number, y: number) => {
      if (el.locked) return;
      const store = useBoard.getState();
      const world = linearWorldEndpoints(el);
      const from = index === 0 ? { x: world.x2, y: world.y2 } : { x: world.x1, y: world.y1 };
      const target = findBindTarget(store.elements, { x, y }, el.id, 24 / store.viewport.scale, {
        from,
        strokeWidth: el.strokeWidth,
        arrowTip: el.type === 'arrow' && index === 1,
      });
      const px = target ? target.anchor.x : x;
      const py = target ? target.anchor.y : y;

      const worldPts = [world.x1, world.y1, world.x2, world.y2];
      if (index === 0) {
        worldPts[0] = px;
        worldPts[1] = py;
      } else {
        worldPts[2] = px;
        worldPts[3] = py;
      }
      const norm = normalizePoints(worldPts);
      setBindHighlightId(null);
      store.updateElements({
        [el.id]: {
          x: norm.offsetX,
          y: norm.offsetY,
          width: norm.width,
          height: norm.height,
          points: norm.points,
          angle: 0,
          ...(index === 0
            ? { startBinding: target ? target.binding : null }
            : { endBinding: target ? target.binding : null }),
        },
      });
    },
    [],
  );

  const eraseAt = useCallback((px: number, py: number) => {
    const hits = eraserHitsRef.current;
    if (!hits) return;
    const store = useBoard.getState();
    const all = sortedListRef.current;
    const radius = store.eraserSettings.size / store.viewport.scale;
    let added = false;
    for (const el of all) {
      if (el.locked || hits.has(el.id)) continue;
      if (hitTestElement(el, px, py, radius)) {
        hits.add(el.id);
        added = true;
      }
    }
    if (added) setErasedPreview(new Set(hits));
  }, []);

  const capturePointer = (e: CanvasPointerEvent) => {
    const evt = e.evt;
    if (!('pointerId' in evt) || typeof evt.pointerId !== 'number') return;
    const target = evt.target;
    if (target instanceof Element && typeof target.setPointerCapture === 'function') {
      try {
        target.setPointerCapture(evt.pointerId);
      } catch {
        // Capture can fail if the pointer is already released.
      }
    }
  };

  // Stage pointer handlers (with stylus palm rejection F20)
  const handleStageDown = (e: CanvasPointerEvent) => {
    if ('pointerType' in e.evt && (e.evt as PointerEvent).pointerType === 'pen') {
      lastPenTimeRef.current = Date.now();
    } else if (isPalmEvent(e.evt, lastPenTimeRef.current)) {
      return;
    }
    capturePointer(e);

    if (panMode) return;
    if (textEditor) {
      commitTextEditor();
      return;
    }
    const stage = e.target.getStage();
    if (!stage) return;
    const p = stage.getRelativePointerPosition();
    if (!p) return;

    if (tool === 'laser') {
      laserActiveRef.current = true;
      laserPointsRef.current.push({ x: p.x, y: p.y, t: performance.now() });
      ensureLaserLoop();
      return;
    }

    if (tool === 'eraser') {
      if (pendingEraseIds) return;
      eraserHitsRef.current = new Set();
      eraserTrailRef.current = [{ x: p.x, y: p.y }];
      eraserPosRef.current = { x: p.x, y: p.y };
      scheduleOverlayPaint();
      eraseAt(p.x, p.y);
      return;
    }

    if (tool === 'text') {
      // Prevent browser from stealing focus back to <canvas> on mouseup.
      e.evt.preventDefault();
      textOpenedAtRef.current = Date.now();
      setTextEditor({
        id: null,
        mode: 'text',
        x: p.x,
        y: p.y,
        width: 200,
        height: defaultStyle.fontSize * 1.5,
        value: '',
        fontSize: defaultStyle.fontSize,
        color: defaultStyle.strokeColor,
      });
      return;
    }

    if (
      tool === 'rectangle' ||
      tool === 'ellipse' ||
      tool === 'diamond' ||
      tool === 'sticky' ||
      tool === 'frame'
    ) {
      updateDraft({
        kind: 'shape',
        type: tool,
        originX: p.x,
        originY: p.y,
        x: p.x,
        y: p.y,
        width: 0,
        height: 0,
      });
      return;
    }

    if (tool === 'line' || tool === 'arrow') {
      const startTarget = findBindTarget(
        useBoard.getState().elements,
        p,
        undefined,
        24 / viewport.scale,
        {
          strokeWidth: defaultStyle.strokeWidth,
          arrowTip: false,
        },
      );
      const sx = startTarget ? startTarget.anchor.x : p.x;
      const sy = startTarget ? startTarget.anchor.y : p.y;
      setBindHighlightId(startTarget?.element.id ?? null);
      updateDraft({
        kind: 'linear',
        type: tool,
        x1: sx,
        y1: sy,
        x2: sx,
        y2: sy,
        startBinding: startTarget?.binding ?? null,
        endBinding: null,
      });
      return;
    }

    if (tool === 'freedraw') {
      const pressure =
        'pressure' in e.evt && typeof e.evt.pressure === 'number' && e.evt.pressure > 0
          ? e.evt.pressure
          : 0.5;
      updateDraft({ kind: 'freedraw', points: [p.x, p.y], pressures: [pressure] });
      return;
    }

    if (tool === 'select' && e.target === stage) {
      const additive = 'shiftKey' in e.evt && e.evt.shiftKey;
      const box: Geometry = { x: p.x, y: p.y, width: 0, height: 0 };
      marqueeRef.current = { originX: p.x, originY: p.y, box, additive };
      scheduleOverlayPaint();
    }
  };

  const handleStageMove = (e: CanvasPointerEvent) => {
    if ('pointerType' in e.evt && (e.evt as PointerEvent).pointerType === 'pen') {
      lastPenTimeRef.current = Date.now();
    } else if (isPalmEvent(e.evt, lastPenTimeRef.current)) {
      return;
    }

    const p = stageRef.current?.getRelativePointerPosition();
    if (!p) return;

    if (tool === 'laser') {
      laserPosRef.current = { x: p.x, y: p.y };
      scheduleOverlayPaint();
    } else if (laserPosRef.current) {
      laserPosRef.current = null;
      scheduleOverlayPaint();
    }

    if (laserActiveRef.current) {
      const pts = laserPointsRef.current;
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(p.x - last.x, p.y - last.y) >= 1.5) {
        pts.push({ x: p.x, y: p.y, t: performance.now() });
        ensureLaserLoop();
      }
      return;
    }

    if (tool === 'eraser') {
      eraserPosRef.current = { x: p.x, y: p.y };
      scheduleOverlayPaint();
    } else if (eraserPosRef.current) {
      eraserPosRef.current = null;
      scheduleOverlayPaint();
    }

    if (eraserHitsRef.current) {
      eraserTrailRef.current = [...eraserTrailRef.current.slice(-24), { x: p.x, y: p.y }];
      scheduleOverlayPaint();
      eraseAt(p.x, p.y);
      return;
    }

    const m = marqueeRef.current;
    if (m) {
      const box = boxFromPoints(m.originX, m.originY, p.x, p.y);
      m.box = box;
      scheduleOverlayPaint();
      return;
    }

    const d = draftRef.current;
    if (!d) return;

    if (d.kind === 'shape') {
      const shift = 'shiftKey' in e.evt && e.evt.shiftKey;
      const alt = 'altKey' in e.evt && e.evt.altKey;
      let dx = p.x - d.originX;
      let dy = p.y - d.originY;
      if (shift) {
        const side = Math.max(Math.abs(dx), Math.abs(dy));
        dx = Math.sign(dx || 1) * side;
        dy = Math.sign(dy || 1) * side;
      }
      const box = alt
        ? {
            x: d.originX - Math.abs(dx),
            y: d.originY - Math.abs(dy),
            width: Math.abs(dx) * 2,
            height: Math.abs(dy) * 2,
          }
        : boxFromPoints(d.originX, d.originY, d.originX + dx, d.originY + dy);
      updateDraft({ ...d, ...box });
    } else if (d.kind === 'linear') {
      const shift = 'shiftKey' in e.evt && e.evt.shiftKey;
      let targetX = p.x;
      let targetY = p.y;
      if (shift) {
        const dx = p.x - d.x1;
        const dy = p.y - d.y1;
        const len = Math.hypot(dx, dy);
        const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * (Math.PI / 12);
        targetX = d.x1 + Math.cos(angle) * len;
        targetY = d.y1 + Math.sin(angle) * len;
      }
      const endTarget = findLinearEndBindTarget(
        useBoard.getState().elements,
        { x: targetX, y: targetY },
        { x: d.x1, y: d.y1 },
        d.startBinding?.elementId,
        24 / viewport.scale,
        {
          from: { x: d.x1, y: d.y1 },
          strokeWidth: defaultStyle.strokeWidth,
          arrowTip: d.type === 'arrow',
        },
      );
      const x2 = endTarget ? endTarget.anchor.x : targetX;
      const y2 = endTarget ? endTarget.anchor.y : targetY;
      let x1 = d.x1;
      let y1 = d.y1;
      if (d.startBinding) {
        const startEl = useBoard.getState().elements[d.startBinding.elementId];
        if (startEl) {
          const startAnchor = boundAnchorPoint(startEl, { x: d.x1, y: d.y1 }, {
            from: { x: x2, y: y2 },
            strokeWidth: defaultStyle.strokeWidth,
          });
          x1 = startAnchor.x;
          y1 = startAnchor.y;
        }
      }
      setBindHighlightId(endTarget?.element.id ?? d.startBinding?.elementId ?? null);
      updateDraft({
        ...d,
        x1,
        y1,
        x2,
        y2,
        endBinding: endTarget?.binding ?? null,
      });
    } else if (d.kind === 'freedraw') {
      const stage = stageRef.current;
      const native = e.evt;
      const samples =
        'getCoalescedEvents' in native && typeof native.getCoalescedEvents === 'function'
          ? native.getCoalescedEvents()
          : [native];
      let points = d.points;
      let pressures = d.pressures;
      for (const sample of samples) {
        if (stage && sample !== native) stage.setPointersPositions(sample);
        const point = stage?.getRelativePointerPosition() ?? p;
        const lastX = points[points.length - 2];
        const lastY = points[points.length - 1];
        if (Math.hypot(point.x - lastX, point.y - lastY) < 1.5) continue;
        const pressure =
          'pressure' in sample && typeof sample.pressure === 'number' && sample.pressure > 0
            ? sample.pressure
            : 0.5;
        points = [...points, point.x, point.y];
        pressures = [...pressures, pressure];
      }
      if (points !== d.points) {
        updateDraft({ ...d, points, pressures });
      }
    }
  };

  const handleWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const pointer = stageRef.current?.getPointerPosition();
    if (!pointer) return;
    const store = useBoard.getState();
    if (e.evt.ctrlKey || e.evt.metaKey) {
      const delta = Math.max(-40, Math.min(40, e.evt.deltaY));
      store.zoomBy(Math.exp(-delta * 0.01), pointer);
    } else {
      store.setViewport({
        ...store.viewport,
        x: store.viewport.x - e.evt.deltaX,
        y: store.viewport.y - e.evt.deltaY,
      });
    }
  };

  const handleStageDrag = (e: Konva.KonvaEventObject<DragEvent>) => {
    if (e.target !== e.target.getStage()) return;
    const store = useBoard.getState();
    store.setViewport({ ...store.viewport, x: e.target.x(), y: e.target.y() });
  };

  const confirmErase = useCallback(() => {
    if (!pendingEraseIds) return;
    const store = useBoard.getState();
    store.deleteElementsByIds(pendingEraseIds);
    setPendingEraseIds(null);
    setErasedPreview(new Set());
    setEraserTrail([]);
    if (store.eraserSettings.autoSelectAfterErase) {
      setEraserPos(null);
      store.setTool('select');
    }
  }, [pendingEraseIds]);

  const cancelErase = useCallback(() => {
    setPendingEraseIds(null);
    setErasedPreview(new Set());
    setEraserTrail([]);
  }, []);

  // Keyboard confirmation for pending erase (Enter = Yes, Esc = No).
  useEffect(() => {
    if (!pendingEraseIds) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopImmediatePropagation();
        confirmErase();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        cancelErase();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [pendingEraseIds, confirmErase, cancelErase]);

  const cursor = panMode
    ? 'grab'
    : tool === 'select'
      ? 'default'
      : tool === 'text'
        ? 'text'
        : tool === 'eraser'
          ? 'none'
          : tool === 'laser'
            ? 'none'
            : 'crosshair';

  const linearWorld = singleLinear ? linearWorldEndpoints(singleLinear) : null;
  const startHandle = linearWorld ? { x: linearWorld.x1, y: linearWorld.y1 } : null;
  const endHandle = linearWorld ? { x: linearWorld.x2, y: linearWorld.y2 } : null;
  const highlightEl = bindHighlightId ? elements[bindHighlightId] : null;

  const singleTextSelected = selectedIds.length === 1 && elements[selectedIds[0]]?.type === 'text';

  const transformerAnchors = singleTextSelected
    ? ['top-left', 'top-right', 'bottom-left', 'bottom-right']
    : undefined;

  return (
    <div
      ref={hostRef}
      id="canvas"
      className="canvas-host"
      role="region"
      aria-label="Drawing canvas"
      aria-describedby="canvas-help"
      tabIndex={0}
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
      onContextMenu={(e) => {
        e.preventDefault();
        setContextMenu({ x: e.clientX, y: e.clientY });
      }}
      style={{ cursor }}
    >
      <Stage
        ref={stageRef}
        width={size.width}
        height={size.height}
        x={viewport.x}
        y={viewport.y}
        scaleX={viewport.scale}
        scaleY={viewport.scale}
        draggable={panMode}
        onPointerDown={handleStageDown}
        onPointerMove={handleStageMove}
        onWheel={handleWheel}
        onDragMove={handleStageDrag}
        onDragEnd={handleStageDrag}
      >
        <Layer>
          {culledList.map((el) => (
            <ShapeNode
              key={el.id}
              el={erasedPreview.has(el.id) ? { ...el, opacity: Math.min(el.opacity, 25) } : el}
              draggable={interactive && !el.locked}
              isEditing={textEditor?.id === el.id}
              register={register}
              onDown={handleShapeDown}
              onDoubleClick={handleShapeDoubleClick}
              onDragStart={handleDragStart}
              onDragMove={handleDragMove}
              onDragEnd={handleDragEnd}
            />
          ))}
        </Layer>

        <Layer>
          {draft?.kind === 'shape' && draft.type === 'ellipse' && (
            <Ellipse
              x={draft.x + draft.width / 2}
              y={draft.y + draft.height / 2}
              radiusX={draft.width / 2}
              radiusY={draft.height / 2}
              stroke={SELECTION_COLOR}
              strokeWidth={1.5}
              dash={[6, 4]}
              listening={false}
            />
          )}
          {draft?.kind === 'shape' && draft.type === 'diamond' && (
            <Line
              points={[
                draft.x + draft.width / 2,
                draft.y,
                draft.x + draft.width,
                draft.y + draft.height / 2,
                draft.x + draft.width / 2,
                draft.y + draft.height,
                draft.x,
                draft.y + draft.height / 2,
              ]}
              closed
              stroke={SELECTION_COLOR}
              strokeWidth={1.5}
              dash={[6, 4]}
              listening={false}
            />
          )}
          {draft?.kind === 'shape' &&
            (draft.type === 'rectangle' || draft.type === 'sticky' || draft.type === 'frame') && (
              <Rect
                x={draft.x}
                y={draft.y}
                width={draft.width}
                height={draft.height}
                fill={draft.type === 'sticky' ? 'rgba(255, 236, 153, 0.5)' : undefined}
                stroke={SELECTION_COLOR}
                strokeWidth={1.5}
                dash={[6, 4]}
                cornerRadius={draft.type === 'sticky' ? 8 : draft.type === 'frame' ? 10 : 2}
                listening={false}
              />
            )}
          {draft?.kind === 'linear' && draft.type === 'line' && (
            <Line
              points={[draft.x1, draft.y1, draft.x2, draft.y2]}
              stroke={defaultStyle.strokeColor}
              strokeWidth={defaultStyle.strokeWidth}
              lineCap="round"
              listening={false}
            />
          )}
          {draft?.kind === 'linear' && draft.type === 'arrow' && (
            <Arrow
              points={[draft.x1, draft.y1, draft.x2, draft.y2]}
              stroke={defaultStyle.strokeColor}
              fill={defaultStyle.strokeColor}
              strokeWidth={defaultStyle.strokeWidth}
              pointerLength={Math.max(10, defaultStyle.strokeWidth * 3.5)}
              pointerWidth={Math.max(8, defaultStyle.strokeWidth * 2.8)}
              lineCap="round"
              listening={false}
            />
          )}
          {draft?.kind === 'freedraw' && (
            <Path
              data={getFreehandPath(draft.points, defaultStyle.strokeWidth, draft.pressures)}
              fill={defaultStyle.strokeColor}
              opacity={defaultStyle.opacity / 100}
              listening={false}
            />
          )}

          {highlightEl && (
            <Rect
              x={highlightEl.x - 4}
              y={highlightEl.y - 4}
              width={highlightEl.width + 8}
              height={highlightEl.height + 8}
              stroke={SELECTION_COLOR}
              strokeWidth={2 / viewport.scale}
              dash={[4 / viewport.scale, 4 / viewport.scale]}
              cornerRadius={6}
              listening={false}
            />
          )}

          {snapGuides.map((g, i) => (
            <Line
              key={i}
              points={
                g.orientation === 'vertical'
                  ? [g.position, g.start, g.position, g.end]
                  : [g.start, g.position, g.end, g.position]
              }
              stroke={SNAP_COLOR}
              strokeWidth={1 / viewport.scale}
              dash={[4 / viewport.scale, 3 / viewport.scale]}
              listening={false}
            />
          ))}

          {marquee && (marquee.width > 1 || marquee.height > 1) && (
            <Rect
              x={marquee.x}
              y={marquee.y}
              width={marquee.width}
              height={marquee.height}
              fill="rgba(76, 110, 245, 0.1)"
              stroke={SELECTION_COLOR}
              strokeWidth={1 / viewport.scale}
              listening={false}
            />
          )}

          {singleLinear && startHandle && endHandle && !singleLinear.locked && (
            <>
              <Circle
                ref={startHandleRef}
                x={startHandle.x}
                y={startHandle.y}
                radius={6 / viewport.scale}
                fill="#ffffff"
                stroke={SELECTION_COLOR}
                strokeWidth={2 / viewport.scale}
                draggable
                onDragMove={(e) => {
                  const target = findBindTarget(
                    useBoard.getState().elements,
                    { x: e.target.x(), y: e.target.y() },
                    singleLinear.id,
                    24 / viewport.scale,
                    {
                      from: endHandle ?? undefined,
                      strokeWidth: singleLinear.strokeWidth,
                    },
                  );
                  setBindHighlightId(target?.element.id ?? null);
                }}
                onDragEnd={(e) => handleEndpointDrag(singleLinear, 0, e.target.x(), e.target.y())}
              />
              <Circle
                ref={endHandleRef}
                x={endHandle.x}
                y={endHandle.y}
                radius={6 / viewport.scale}
                fill="#ffffff"
                stroke={SELECTION_COLOR}
                strokeWidth={2 / viewport.scale}
                draggable
                onDragMove={(e) => {
                  const target = findBindTarget(
                    useBoard.getState().elements,
                    { x: e.target.x(), y: e.target.y() },
                    singleLinear.id,
                    24 / viewport.scale,
                    {
                      from: startHandle ?? undefined,
                      strokeWidth: singleLinear.strokeWidth,
                      arrowTip: singleLinear.type === 'arrow',
                    },
                  );
                  setBindHighlightId(target?.element.id ?? null);
                }}
                onDragEnd={(e) => handleEndpointDrag(singleLinear, 1, e.target.x(), e.target.y())}
              />
            </>
          )}

          {eraserTrail.length > 1 && (
            <Line
              points={eraserTrail.flatMap((pt) => [pt.x, pt.y])}
              stroke="rgba(224, 49, 49, 0.3)"
              strokeWidth={(eraserSettings.size * 1.4) / viewport.scale}
              lineCap="round"
              lineJoin="round"
              listening={false}
            />
          )}

          {tool === 'eraser' && eraserPos && !panMode && (
            <Circle
              x={eraserPos.x}
              y={eraserPos.y}
              radius={(eraserSettings.size * 0.72) / viewport.scale}
              fill="rgba(224, 49, 49, 0.12)"
              stroke="#e03131"
              strokeWidth={1.5 / viewport.scale}
              listening={false}
            />
          )}

          {laserTrail.points.length > 1 && (
            <Shape
              listening={false}
              perfectDrawEnabled={false}
              sceneFunc={(ctx) => {
                const pts = laserTrail.points;
                const now = laserTrail.now;
                const color = laserSettings.color || LASER_COLOR;
                const lifetime = laserSettings.fadeMs || LASER_LIFETIME_MS;
                const baseSize = (laserSettings.size || 6) / viewport.scale;
                const raw = ctx._context;

                // Single continuous tapered ribbon fill -> zero overlapping vertex dots.
                const left: { x: number; y: number }[] = [];
                const right: { x: number; y: number }[] = [];
                for (let i = 0; i < pts.length; i++) {
                  const prev = pts[Math.max(0, i - 1)];
                  const next = pts[Math.min(pts.length - 1, i + 1)];
                  const dx = next.x - prev.x;
                  const dy = next.y - prev.y;
                  const len = Math.hypot(dx, dy) || 1;
                  const nx = -dy / len;
                  const ny = dx / len;
                  const life = Math.max(0, 1 - (now - pts[i].t) / lifetime);
                  const halfW = baseSize * 0.55 * life;
                  left.push({ x: pts[i].x + nx * halfW, y: pts[i].y + ny * halfW });
                  right.push({ x: pts[i].x - nx * halfW, y: pts[i].y - ny * halfW });
                }

                if (left.length < 2) return;
                raw.save();
                raw.beginPath();
                raw.moveTo(left[0].x, left[0].y);
                for (let i = 1; i < left.length - 1; i++) {
                  const mx = (left[i].x + left[i + 1].x) / 2;
                  const my = (left[i].y + left[i + 1].y) / 2;
                  raw.quadraticCurveTo(left[i].x, left[i].y, mx, my);
                }
                const lastL = left[left.length - 1];
                raw.lineTo(lastL.x, lastL.y);
                for (let i = right.length - 1; i > 0; i--) {
                  const mx = (right[i].x + right[i - 1].x) / 2;
                  const my = (right[i].y + right[i - 1].y) / 2;
                  raw.quadraticCurveTo(right[i].x, right[i].y, mx, my);
                }
                raw.closePath();

                raw.fillStyle = color;
                raw.globalAlpha = 0.85;
                if (laserSettings.glow) {
                  raw.shadowColor = color;
                  raw.shadowBlur = 10;
                }
                raw.fill();
                raw.restore();
              }}
            />
          )}

          {tool === 'laser' && laserPos && !panMode && (
            <Circle
              x={laserPos.x}
              y={laserPos.y}
              radius={((laserSettings.size || 6) * 0.6 + 1.5) / viewport.scale}
              fill="#ffffff"
              stroke={laserSettings.color || LASER_COLOR}
              strokeWidth={2.2 / viewport.scale}
              shadowColor={laserSettings.glow ? laserSettings.color || LASER_COLOR : undefined}
              shadowBlur={laserSettings.glow ? 14 : 0}
              listening={false}
            />
          )}

          <Transformer
            ref={transformerRef}
            flipEnabled={false}
            ignoreStroke
            keepRatio={singleTextSelected}
            rotateEnabled={false}
            resizeEnabled={selectionAllowsTransform(selectedIds, elements)}
            shouldOverdrawWholeArea
            padding={singleTextSelected ? 3 : 0}
            anchorSize={7}
            anchorCornerRadius={2}
            anchorStroke={SELECTION_COLOR}
            borderStroke={SELECTION_COLOR}
            enabledAnchors={transformerAnchors}
            boundBoxFunc={(oldBox, newBox) =>
              newBox.width < MIN_SIZE || newBox.height < MIN_SIZE ? oldBox : newBox
            }
            onPointerDown={handleTransformerPointerDown}
            onDblClick={handleTransformerDblClick}
            onDblTap={handleTransformerDblClick}
            onDragStart={handleTransformerDragStart}
            onDragMove={handleTransformerDragMove}
            onDragEnd={handleTransformerDragEnd}
            onTransform={() => {
              pinLockedSelectedNodes();
              syncSelectionBarLive();
            }}
            onTransformEnd={handleTransformEnd}
          />
        </Layer>
      </Stage>

      {textEditor && (
        <textarea
          ref={textareaRef}
          className="inline-text-editor"
          aria-label="Edit text"
          placeholder={textEditor.mode === 'frame' ? 'Frame title…' : 'Type text…'}
          value={textEditor.value}
          onChange={(e) =>
            setTextEditor((prev) => (prev ? { ...prev, value: e.target.value } : null))
          }
          onBlur={() => {
            // Ignore stray focus shift immediately after pointer-down on canvas.
            if (Date.now() - textOpenedAtRef.current < 180) {
              requestAnimationFrame(() => textareaRef.current?.focus());
              return;
            }
            commitTextEditor();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              commitTextEditor();
            } else if (e.key === 'Enter' && !e.shiftKey && textEditor.mode !== 'sticky') {
              e.preventDefault();
              commitTextEditor();
            }
          }}
          style={{
            left: textEditor.x * viewport.scale + viewport.x,
            top: textEditor.y * viewport.scale + viewport.y,
            fontSize: textEditor.fontSize * viewport.scale,
            fontFamily: FONT_FAMILY_CSS[defaultStyle.fontFamily] ?? FONT_FAMILY_CSS.sans,
            fontWeight: defaultStyle.fontBold ? 700 : 400,
            fontStyle: defaultStyle.fontItalic ? 'italic' : 'normal',
            textDecoration: defaultStyle.fontUnderline ? 'underline' : 'none',
            textAlign: defaultStyle.textAlign,
            color: textEditor.color,
            width: textEditor.mode === 'sticky' ? textEditor.width * viewport.scale : undefined,
            height: textEditor.mode === 'sticky' ? textEditor.height * viewport.scale : undefined,
            minWidth: Math.max(150, textEditor.width * viewport.scale),
            minHeight: Math.max(32, textEditor.height * viewport.scale),
            whiteSpace: textEditor.mode === 'sticky' ? 'pre-wrap' : 'pre',
          }}
        />
      )}

      {pendingEraseIds && (
        <div
          className="confirm-bar"
          role="alertdialog"
          aria-modal="false"
          aria-label="Confirm erase"
        >
          <span className="confirm-icon" aria-hidden="true">
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" />
            </svg>
          </span>
          <span className="confirm-text">
            Erase <strong>{pendingEraseIds.length}</strong>{' '}
            {pendingEraseIds.length === 1 ? 'item' : 'items'}?
          </span>
          <div className="confirm-actions">
            <button type="button" className="confirm-btn confirm-no" onClick={cancelErase}>
              Cancel
            </button>
            <button type="button" className="confirm-btn confirm-yes" onClick={confirmErase}>
              Erase
            </button>
          </div>
        </div>
      )}

      {imageError && (
        <div className="toast-error" role="alert">
          {imageError}
        </div>
      )}

      <SelectionBar
        ref={selectionBarRef}
        onLiveRotate={handleLiveRotate}
        onCommitRotate={handleCommitRotate}
      />
      <ContextMenu menu={contextMenu} onClose={() => setContextMenu(null)} />
    </div>
  );
});
