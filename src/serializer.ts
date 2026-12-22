import { isBindable, refreshBoundLinearEndpoints } from './binding';
import { FONT_FAMILY_CSS, dashForStyle, randomSeed } from './elements';
import { getFreehandPath } from './freehand';
import { bakeLinearAngle, elementBounds, linearWorldEndpoints, normalizeRadians } from './geometry';
import type {
  ElementBinding,
  ElementMap,
  ElementType,
  FontFamily,
  Roughness,
  SketchElement,
  StrokeStyle,
  TextAlign,
  TextAnimation,
} from './types';

const MAX_IMPORT_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_ELEMENTS = 20_000;
const MAX_POINTS = 50_000;
const MAX_TEXT_LENGTH = 20_000;
const MAX_COORD = 1_000_000;

const VALID_TYPES = new Set<ElementType>([
  'rectangle',
  'ellipse',
  'diamond',
  'line',
  'arrow',
  'freedraw',
  'text',
  'image',
  'sticky',
  'frame',
]);

const SAFE_IMAGE_SRC_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

const VALID_STROKE_STYLES = new Set<StrokeStyle>(['solid', 'dashed', 'dotted']);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SAFE_COLOR_RE =
  /^(transparent|#[0-9a-fA-F]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\))$/;

export function sanitizeColor(value: unknown, fallback = '#1e1e1e'): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return SAFE_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

export function escapeXml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

function sanitizeBinding(value: unknown): ElementBinding | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const b = value as Record<string, unknown>;
  if (
    typeof b.elementId !== 'string' ||
    !b.elementId.trim() ||
    b.elementId.length > 128 ||
    FORBIDDEN_KEYS.has(b.elementId)
  ) {
    return null;
  }
  if (!isFiniteNum(b.focus) || b.focus < -10 || b.focus > 10) return null;
  if (!isFiniteNum(b.gap) || b.gap < 0 || b.gap > 100) return null;
  return { elementId: b.elementId, focus: b.focus, gap: b.gap };
}

export interface BoardFile {
  type: 'sketchly';
  version: 1;
  elements: ElementMap;
}

export function elementsToJson(elements: ElementMap): string {
  const payload: BoardFile = { type: 'sketchly', version: 1, elements };
  return JSON.stringify(payload, null, 2);
}

export type ParseResult = { ok: true; elements: ElementMap } | { ok: false; error: string };

export interface SanitizeElementMapOptions {
  /**
   * When true, drop invalid elements instead of failing the whole map.
   * Used to recover saved boards and snapshots. File import stays strict.
   */
  recover?: boolean;
}

/**
 * Validate an elements map. File import uses strict mode; saved-data recovery
 * can drop malformed entries and keep the rest of the board.
 */
export function sanitizeElementMap(
  rawElements: unknown,
  options: SanitizeElementMapOptions = {},
): ParseResult {
  const recover = options.recover === true;
  if (!rawElements || typeof rawElements !== 'object' || Array.isArray(rawElements)) {
    return { ok: false, error: 'Missing or invalid "elements" map in JSON file.' };
  }

  const entries = Object.entries(rawElements as Record<string, unknown>);
  if (entries.length > MAX_ELEMENTS) {
    return { ok: false, error: `Too many elements (max ${MAX_ELEMENTS}).` };
  }

  const sanitized: ElementMap = {};
  for (const [key, value] of entries) {
    if (FORBIDDEN_KEYS.has(key) || !key.trim()) continue;
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      if (recover) continue;
      return { ok: false, error: `Invalid element entry for "${key}".` };
    }
    const e = value as Record<string, unknown>;
    if (typeof e.type !== 'string' || !VALID_TYPES.has(e.type as ElementType)) {
      if (recover) continue;
      return { ok: false, error: `Unsupported element type for "${key}".` };
    }
    if (
      !isFiniteNum(e.x) ||
      !isFiniteNum(e.y) ||
      !isFiniteNum(e.width) ||
      !isFiniteNum(e.height) ||
      Math.abs(e.x) > MAX_COORD ||
      Math.abs(e.y) > MAX_COORD ||
      e.width < 0 ||
      e.width > MAX_COORD ||
      e.height < 0 ||
      e.height > MAX_COORD
    ) {
      if (recover) continue;
      return { ok: false, error: `Invalid geometry for element "${key}".` };
    }

    const type = e.type as ElementType;
    const id = typeof e.id === 'string' && e.id.trim() && !FORBIDDEN_KEYS.has(e.id) ? e.id : key;
    const strokeStyle: StrokeStyle =
      typeof e.strokeStyle === 'string' && VALID_STROKE_STYLES.has(e.strokeStyle as StrokeStyle)
        ? (e.strokeStyle as StrokeStyle)
        : 'solid';
    const roughness: Roughness =
      e.roughness === 0 || e.roughness === 1 || e.roughness === 2 ? e.roughness : 1;

    const clean: SketchElement = {
      id,
      type,
      x: e.x,
      y: e.y,
      width: Math.max(0, e.width),
      height: Math.max(0, e.height),
      angle: isFiniteNum(e.angle)
        ? type === 'line' || type === 'arrow'
          ? e.angle
          : normalizeRadians(e.angle)
        : 0,
      strokeColor: sanitizeColor(e.strokeColor, '#1e1e1e'),
      fillColor: sanitizeColor(e.fillColor, 'transparent'),
      strokeWidth: isFiniteNum(e.strokeWidth) ? clamp(e.strokeWidth, 1, 24) : 2,
      strokeStyle,
      opacity: isFiniteNum(e.opacity) ? clamp(e.opacity, 0, 100) : 100,
      roughness,
      fontSize: isFiniteNum(e.fontSize) ? clamp(e.fontSize, 8, 96) : 22,
      fontFamily:
        e.fontFamily === 'sans' ||
        e.fontFamily === 'serif' ||
        e.fontFamily === 'mono' ||
        e.fontFamily === 'hand'
          ? (e.fontFamily as FontFamily)
          : 'sans',
      fontBold: Boolean(e.fontBold),
      fontItalic: Boolean(e.fontItalic),
      fontUnderline: Boolean(e.fontUnderline),
      textAlign:
        e.textAlign === 'left' || e.textAlign === 'center' || e.textAlign === 'right'
          ? (e.textAlign as TextAlign)
          : 'left',
      textAnimation:
        e.textAnimation === 'none' ||
        e.textAnimation === 'fade' ||
        e.textAnimation === 'float' ||
        e.textAnimation === 'typewriter'
          ? (e.textAnimation as TextAnimation)
          : 'none',
      seed: isFiniteNum(e.seed) && e.seed > 0 ? Math.floor(e.seed) : randomSeed(),
      zIndex: typeof e.zIndex === 'string' ? e.zIndex : '0000000001',
      isDeleted: Boolean(e.isDeleted),
      version: isFiniteNum(e.version) && e.version >= 1 ? Math.floor(e.version) : 1,
      updatedAt: isFiniteNum(e.updatedAt) ? e.updatedAt : Date.now(),
    };

    if (type === 'line' || type === 'arrow' || type === 'freedraw') {
      if (
        !Array.isArray(e.points) ||
        e.points.length > MAX_POINTS ||
        !e.points.every(isFiniteNum)
      ) {
        if (recover) continue;
        return { ok: false, error: `Invalid points array for element "${key}".` };
      }
      clean.points = e.points.slice();
      if (Array.isArray(e.pressures) && e.pressures.every(isFiniteNum)) {
        clean.pressures = e.pressures.slice(0, e.points.length / 2);
      }
      if (type === 'line' || type === 'arrow') {
        clean.startBinding = sanitizeBinding(e.startBinding);
        clean.endBinding = sanitizeBinding(e.endBinding);
        const baked = bakeLinearAngle(clean);
        if (baked) Object.assign(clean, baked);
      }
    }

    if (e.locked === true) {
      clean.locked = true;
    }

    if (type === 'text' || type === 'sticky') {
      clean.text = typeof e.text === 'string' ? e.text.slice(0, MAX_TEXT_LENGTH) : '';
    }

    if (type === 'frame') {
      clean.label = typeof e.label === 'string' ? e.label.slice(0, 120) : 'Frame';
    }

    if (type === 'image') {
      if (typeof e.src !== 'string' || !SAFE_IMAGE_SRC_RE.test(e.src)) {
        if (recover) continue;
        return { ok: false, error: `Invalid image source for element "${key}".` };
      }
      clean.src = e.src;
    }

    if (
      Array.isArray(e.groupIds) &&
      e.groupIds.every((g) => typeof g === 'string' && !FORBIDDEN_KEYS.has(g))
    ) {
      clean.groupIds = e.groupIds.slice(0, 16);
    }

    if (typeof e.frameId === 'string' && !FORBIDDEN_KEYS.has(e.frameId)) {
      clean.frameId = e.frameId;
    }

    sanitized[id] = clean;
  }

  // Second pass: drop dangling, self-referencing, deleted, or non-bindable arrow references.
  for (const el of Object.values(sanitized)) {
    if (el.type !== 'line' && el.type !== 'arrow') continue;
    if (el.startBinding) {
      const target = Object.prototype.hasOwnProperty.call(sanitized, el.startBinding.elementId)
        ? sanitized[el.startBinding.elementId]
        : undefined;
      if (!target || target.id === el.id || !isBindable(target)) {
        el.startBinding = null;
      }
    }
    if (el.endBinding) {
      const target = Object.prototype.hasOwnProperty.call(sanitized, el.endBinding.elementId)
        ? sanitized[el.endBinding.elementId]
        : undefined;
      if (!target || target.id === el.id || !isBindable(target)) {
        el.endBinding = null;
      }
    }
  }

  return { ok: true, elements: refreshBoundLinearEndpoints(sanitized) };
}

/**
 * Strictly validate an imported JSON string before hydrating the board.
 * Guards against malformed files, oversized payloads, invalid colors,
 * non-finite numbers, and prototype pollution.
 */
export function parseBoardJson(raw: string): ParseResult {
  if (raw.length > MAX_IMPORT_BYTES) {
    return { ok: false, error: 'File is too large (max 10 MB).' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'Invalid JSON file.' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Expected a Sketchflow board JSON object.' };
  }

  const record = parsed as Record<string, unknown>;
  return sanitizeElementMap(record.elements);
}

export interface SvgExportOptions {
  background?: string;
  padding?: number;
}

function needsRoughSvg(el: SketchElement): boolean {
  return (
    el.roughness > 0 &&
    (el.type === 'rectangle' ||
      el.type === 'ellipse' ||
      el.type === 'diamond' ||
      el.type === 'line' ||
      el.type === 'arrow')
  );
}

type RoughSvgModule = typeof import('./roughCache');

function renderElementsToSvg(
  elements: SketchElement[],
  options: SvgExportOptions,
  rough: RoughSvgModule | null,
): string {
  const padding = options.padding ?? 24;
  if (elements.length === 0) {
    const bg = options.background ? sanitizeColor(options.background, '#ffffff') : 'none';
    return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200"><rect width="200" height="200" fill="${bg}"/></svg>`;
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of elements) {
    const b = elementBounds(el);
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.width > maxX) maxX = b.x + b.width;
    if (b.y + b.height > maxY) maxY = b.y + b.height;
  }

  const vx = minX - padding;
  const vy = minY - padding;
  const vw = Math.max(1, maxX - minX + padding * 2);
  const vh = Math.max(1, maxY - minY + padding * 2);

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(vw)}" height="${Math.ceil(vh)}" viewBox="${vx.toFixed(1)} ${vy.toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}">`,
  );

  if (options.background && options.background !== 'transparent') {
    const bg = sanitizeColor(options.background, '#ffffff');
    parts.push(
      `<rect x="${vx.toFixed(1)}" y="${vy.toFixed(1)}" width="${vw.toFixed(1)}" height="${vh.toFixed(1)}" fill="${bg}"/>`,
    );
  }

  for (const el of elements) {
    const stroke = sanitizeColor(el.strokeColor, '#1e1e1e');
    const fill = el.fillColor === 'transparent' ? 'none' : sanitizeColor(el.fillColor, 'none');
    const dash = dashForStyle(el.strokeStyle, el.strokeWidth);
    const dashAttr = dash ? ` stroke-dasharray="${dash.join(' ')}"` : '';
    const opacity = (el.opacity / 100).toFixed(2);
    const cx = el.x + el.width / 2;
    const cy = el.y + el.height / 2;
    const deg = ((el.angle * 180) / Math.PI).toFixed(2);
    const transform = el.angle
      ? ` transform="rotate(${deg} ${cx.toFixed(1)} ${cy.toFixed(1)})"`
      : '';
    const base = `stroke="${stroke}" stroke-width="${el.strokeWidth}" fill="${fill}" opacity="${opacity}" stroke-linecap="round" stroke-linejoin="round"${dashAttr}${transform}`;

    const roughSvg = rough && needsRoughSvg(el) ? rough.getRoughDrawable(el) : null;

    if (roughSvg && rough) {
      const localTransform = el.angle
        ? `translate(${cx.toFixed(1)} ${cy.toFixed(1)}) rotate(${deg}) translate(${(-el.width / 2).toFixed(1)} ${(-el.height / 2).toFixed(1)})`
        : `translate(${el.x.toFixed(1)} ${el.y.toFixed(1)})`;
      parts.push(`<g transform="${localTransform}">`);
      parts.push(
        rough.roughDrawableToSvg(roughSvg, {
          stroke,
          fill: fill === 'none' ? 'none' : fill,
          strokeWidth: el.strokeWidth,
          opacity,
          dashAttr,
        }),
      );
      if (el.type === 'arrow') {
        const pts = el.points ?? [0, 0, el.width, el.height];
        if (pts.length >= 4) {
          const x1 = pts[pts.length - 4];
          const y1 = pts[pts.length - 3];
          const x2 = pts[pts.length - 2];
          const y2 = pts[pts.length - 1];
          const angle = Math.atan2(y2 - y1, x2 - x1);
          const headLen = Math.max(10, el.strokeWidth * 4);
          const ax1 = x2 - headLen * Math.cos(angle - Math.PI / 6);
          const ay1 = y2 - headLen * Math.sin(angle - Math.PI / 6);
          const ax2 = x2 - headLen * Math.cos(angle + Math.PI / 6);
          const ay2 = y2 - headLen * Math.sin(angle + Math.PI / 6);
          parts.push(
            `<path d="M ${ax1.toFixed(1)} ${ay1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)} L ${ax2.toFixed(1)} ${ay2.toFixed(1)}" fill="none" stroke="${stroke}" stroke-width="${el.strokeWidth}" opacity="${opacity}" stroke-linecap="round" stroke-linejoin="round"/>`,
          );
        }
      }
      parts.push('</g>');
    } else if (el.type === 'rectangle') {
      parts.push(
        `<rect x="${el.x.toFixed(1)}" y="${el.y.toFixed(1)}" width="${el.width.toFixed(1)}" height="${el.height.toFixed(1)}" rx="2" ${base}/>`,
      );
    } else if (el.type === 'ellipse') {
      parts.push(
        `<ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${(el.width / 2).toFixed(1)}" ry="${(el.height / 2).toFixed(1)}" ${base}/>`,
      );
    } else if (el.type === 'diamond') {
      const pts = [
        `${cx.toFixed(1)},${el.y.toFixed(1)}`,
        `${(el.x + el.width).toFixed(1)},${cy.toFixed(1)}`,
        `${cx.toFixed(1)},${(el.y + el.height).toFixed(1)}`,
        `${el.x.toFixed(1)},${cy.toFixed(1)}`,
      ].join(' ');
      parts.push(`<polygon points="${pts}" ${base}/>`);
    } else if (el.type === 'line' || el.type === 'arrow') {
      const world = linearWorldEndpoints(el);
      if ((el.points ?? [0, 0, el.width, el.height]).length >= 4) {
        const linearBase = `stroke="${stroke}" stroke-width="${el.strokeWidth}" fill="${fill}" opacity="${opacity}" stroke-linecap="round" stroke-linejoin="round"${dashAttr}`;
        parts.push(
          `<path d="M ${world.x1.toFixed(1)} ${world.y1.toFixed(1)} L ${world.x2.toFixed(1)} ${world.y2.toFixed(1)}" ${linearBase}/>`,
        );
        if (el.type === 'arrow') {
          const x1 = world.x1;
          const y1 = world.y1;
          const x2 = world.x2;
          const y2 = world.y2;
          const angle = Math.atan2(y2 - y1, x2 - x1);
          const headLen = Math.max(10, el.strokeWidth * 4);
          const ax1 = x2 - headLen * Math.cos(angle - Math.PI / 6);
          const ay1 = y2 - headLen * Math.sin(angle - Math.PI / 6);
          const ax2 = x2 - headLen * Math.cos(angle + Math.PI / 6);
          const ay2 = y2 - headLen * Math.sin(angle + Math.PI / 6);
          parts.push(
            `<path d="M ${ax1.toFixed(1)} ${ay1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)} L ${ax2.toFixed(1)} ${ay2.toFixed(1)}" fill="none" stroke="${stroke}" stroke-width="${el.strokeWidth}" opacity="${opacity}" stroke-linecap="round" stroke-linejoin="round"/>`,
          );
        }
      }
    } else if (el.type === 'freedraw') {
      const pts = el.points ?? [];
      if (pts.length >= 4) {
        const localTransform = el.angle
          ? `translate(${cx.toFixed(1)} ${cy.toFixed(1)}) rotate(${deg}) translate(${(-el.width / 2).toFixed(1)} ${(-el.height / 2).toFixed(1)})`
          : `translate(${el.x.toFixed(1)} ${el.y.toFixed(1)})`;
        parts.push(
          `<path d="${getFreehandPath(pts, el.strokeWidth, el.pressures)}" fill="${stroke}" stroke="${stroke}" stroke-width="1" opacity="${opacity}" transform="${localTransform}"/>`,
        );
      }
    } else if (el.type === 'text') {
      const lines = (el.text ?? '').split('\n');
      const fontSize = el.fontSize || 22;
      const lineHeight = fontSize * 1.3;
      const family = escapeXml(FONT_FAMILY_CSS[el.fontFamily] ?? FONT_FAMILY_CSS.sans);
      const weight = el.fontBold ? 'bold' : 'normal';
      const style = el.fontItalic ? 'italic' : 'normal';
      const deco = el.fontUnderline ? ' text-decoration="underline"' : '';
      const anchor =
        el.textAlign === 'center' ? 'middle' : el.textAlign === 'right' ? 'end' : 'start';
      const tx =
        el.textAlign === 'center'
          ? el.x + el.width / 2
          : el.textAlign === 'right'
            ? el.x + el.width
            : el.x;
      const tspans = lines
        .map(
          (line, idx) =>
            `<tspan x="${tx.toFixed(1)}" dy="${idx === 0 ? 0 : lineHeight.toFixed(1)}">${escapeXml(line)}</tspan>`,
        )
        .join('');
      parts.push(
        `<text x="${tx.toFixed(1)}" y="${(el.y + fontSize).toFixed(1)}" fill="${stroke}" font-size="${fontSize}" font-family="${family}" font-weight="${weight}" font-style="${style}" text-anchor="${anchor}"${deco} opacity="${opacity}"${transform}>${tspans}</text>`,
      );
    } else if (el.type === 'sticky') {
      const stickyFill =
        el.fillColor === 'transparent' ? '#ffec99' : sanitizeColor(el.fillColor, '#ffec99');
      parts.push(
        `<rect x="${el.x.toFixed(1)}" y="${el.y.toFixed(1)}" width="${el.width.toFixed(1)}" height="${el.height.toFixed(1)}" rx="6" fill="${stickyFill}" stroke="rgba(0,0,0,0.08)" opacity="${opacity}"${transform}/>`,
      );
      const lines = (el.text ?? '').split('\n');
      const fontSize = el.fontSize || 16;
      const lineHeight = fontSize * 1.35;
      const tspans = lines
        .map(
          (line, idx) =>
            `<tspan x="${(el.x + 12).toFixed(1)}" dy="${idx === 0 ? 0 : lineHeight.toFixed(1)}">${escapeXml(line)}</tspan>`,
        )
        .join('');
      parts.push(
        `<text x="${(el.x + 12).toFixed(1)}" y="${(el.y + 16 + fontSize).toFixed(1)}" fill="#1e1e1e" font-size="${fontSize}" font-family="system-ui, -apple-system, sans-serif" opacity="${opacity}"${transform}>${tspans}</text>`,
      );
    } else if (el.type === 'frame') {
      parts.push(
        `<rect x="${el.x.toFixed(1)}" y="${el.y.toFixed(1)}" width="${el.width.toFixed(1)}" height="${el.height.toFixed(1)}" rx="8" fill="none" stroke="${stroke}" stroke-width="1.5" stroke-dasharray="6 4" opacity="${opacity}"${transform}/>`,
      );
      parts.push(
        `<text x="${(el.x + 10).toFixed(1)}" y="${(el.y - 8).toFixed(1)}" fill="${stroke}" font-size="14" font-weight="600" font-family="system-ui, -apple-system, sans-serif" opacity="${opacity}">${escapeXml(el.label || 'Frame')}</text>`,
      );
    } else if (el.type === 'image' && el.src && SAFE_IMAGE_SRC_RE.test(el.src)) {
      parts.push(
        `<image href="${el.src}" x="${el.x.toFixed(1)}" y="${el.y.toFixed(1)}" width="${el.width.toFixed(1)}" height="${el.height.toFixed(1)}" opacity="${opacity}"${transform}/>`,
      );
    }
  }

  parts.push('</svg>');
  return parts.join('');
}

/** Synchronous SVG export for previews that do not need rough.js drawables. */
export function elementsToSvgSync(
  elements: SketchElement[],
  options: SvgExportOptions = {},
): string {
  return renderElementsToSvg(elements, options, null);
}

/** Pure SVG serializer built from the element map with strict XML escaping. */
export async function elementsToSvg(
  elements: SketchElement[],
  options: SvgExportOptions = {},
): Promise<string> {
  const rough = elements.some(needsRoughSvg) ? await import('./roughCache') : null;
  return renderElementsToSvg(elements, options, rough);
}
