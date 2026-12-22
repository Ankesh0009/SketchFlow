/**
 * Element model. Keep this file free of Konva and React types so the same
 * shapes can be synced with Yjs, exported to JSON and unit tested in Node.
 * See docs/PROJECT_BRIEF.md ("Data model") for the rules.
 */

export type ElementType =
  | 'rectangle'
  | 'ellipse'
  | 'diamond'
  | 'line'
  | 'arrow'
  | 'freedraw'
  | 'text'
  | 'image'
  | 'sticky'
  | 'frame';

export type Tool = 'select' | 'hand' | 'eraser' | 'laser' | ElementType;

export type StrokeStyle = 'solid' | 'dashed' | 'dotted';

/** 0 = clean, 1 = normal hand-drawn, 2 = sketchy. */
export type Roughness = 0 | 1 | 2;

export type ThemeMode = 'light' | 'dark';

export type SaveStatus = 'saved' | 'saving' | 'error';

export interface LaserSettings {
  color: string;
  size: number;
  fadeMs: number;
  glow: boolean;
}

export interface EraserSettings {
  size: number;
  confirmBeforeErase: boolean;
  autoSelectAfterErase: boolean;
}

export interface ElementBinding {
  elementId: string;
  /** Normalized offset inside the target shape or edge hint. */
  focus: number;
  gap: number;
}

export type FontFamily = 'sans' | 'serif' | 'mono' | 'hand';
export type TextAlign = 'left' | 'center' | 'right';
export type TextAnimation = 'none' | 'fade' | 'float' | 'typewriter';

export interface ElementStyle {
  strokeColor: string;
  /** A CSS color, or 'transparent'. */
  fillColor: string;
  strokeWidth: number;
  strokeStyle: StrokeStyle;
  /** 0 to 100. */
  opacity: number;
  roughness: Roughness;
  fontSize: number;
  fontFamily: FontFamily;
  fontBold: boolean;
  fontItalic: boolean;
  fontUnderline: boolean;
  textAlign: TextAlign;
  textAnimation: TextAnimation;
}

export interface SketchElement extends ElementStyle {
  id: string;
  type: ElementType;
  /** Top-left corner of the unrotated bounding box, in canvas coordinates. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Radians, rotation around the center of the bounding box. */
  angle: number;
  /** Stable seed so hand-drawn shapes do not wobble on re-render. */
  seed: number;
  /**
   * Sortable string. Placeholder counter for now; swap for fractional
   * indexing before collaboration so reordering never conflicts.
   */
  zIndex: string;
  /** Soft delete: elements are never removed so sync and undo stay simple. */
  isDeleted: boolean;
  /** Bumped on every change. */
  version: number;
  updatedAt: number;
  /** Flat [x0, y0, x1, y1, ...] relative to (x, y). Used by line, arrow, freedraw. */
  points?: number[];
  /** Optional pen pressure per point (0..1) for freedraw. */
  pressures?: number[];
  /** Arrow binding references (F13). */
  startBinding?: ElementBinding | null;
  endBinding?: ElementBinding | null;
  /** Used by text and sticky note elements. */
  text?: string;
  /** Used by frame elements. */
  label?: string;
  /** Safe raster data URL for image elements (F16). */
  src?: string;
  /** Flat group memberships, outermost first (F15). */
  groupIds?: string[];
  /** Optional containing frame ID (F17). */
  frameId?: string | null;
  /** When true, element cannot be dragged, resized, or deleted until unlocked. */
  locked?: boolean;
}

export type ElementMap = Record<string, SketchElement>;

export interface Viewport {
  /** Stage offset in screen pixels. */
  x: number;
  y: number;
  scale: number;
}

export interface Geometry {
  x: number;
  y: number;
  width: number;
  height: number;
}
