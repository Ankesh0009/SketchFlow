import { memo, useEffect, useState } from 'react';
import {
  Arrow,
  Ellipse,
  Group,
  Image as KonvaImage,
  Line,
  Path,
  Rect,
  Shape,
  Text,
} from 'react-konva';
import type Konva from 'konva';
import { FONT_FAMILY_CSS, dashForStyle } from '../elements';
import { getFreehandPath } from '../freehand';
import type { SketchElement } from '../types';

type RoughModule = typeof import('../roughCache');
let roughModule: RoughModule | null = null;
let roughLoading: Promise<RoughModule> | null = null;

function useRoughModule(needed: boolean): RoughModule | null {
  const [mod, setMod] = useState<RoughModule | null>(() => roughModule);

  useEffect(() => {
    if (!needed || roughModule) return;
    let active = true;
    if (!roughLoading) {
      roughLoading = import('../roughCache').then((m) => {
        roughModule = m;
        return m;
      });
    }
    void roughLoading.then((m) => {
      if (active) setMod(m);
    });
    return () => {
      active = false;
    };
  }, [needed]);

  return roughModule ?? mod;
}

export type CanvasPointerEvent = Konva.KonvaEventObject<MouseEvent | TouchEvent | PointerEvent>;

interface ShapeNodeProps {
  el: SketchElement;
  draggable: boolean;
  isEditing: boolean;
  register: (id: string, node: Konva.Node | null) => void;
  onDown: (e: CanvasPointerEvent, id: string) => void;
  onDoubleClick: (id: string) => void;
  onDragStart: (id: string) => void;
  onDragMove: (e: Konva.KonvaEventObject<DragEvent>, id: string) => void;
  onDragEnd: (id: string) => void;
}

const imageCache = new Map<string, HTMLImageElement>();

function useLoadedImage(src?: string): HTMLImageElement | null {
  const [loaded, setLoaded] = useState<{ src: string; img: HTMLImageElement } | null>(null);

  useEffect(() => {
    if (!src) return;
    const cached = imageCache.get(src);
    if (cached && cached.complete) return;
    let active = true;
    const next = new Image();
    next.onload = () => {
      if (imageCache.size > 100) imageCache.clear();
      imageCache.set(src, next);
      if (active) setLoaded({ src, img: next });
    };
    next.src = src;
    return () => {
      active = false;
    };
  }, [src]);

  if (!src) return null;
  const cached = imageCache.get(src);
  if (cached && cached.complete) return cached;
  return loaded?.src === src ? loaded.img : null;
}

const ImageShape = memo(function ImageShape({
  el,
  common,
}: {
  el: SketchElement;
  common: Record<string, unknown>;
}) {
  const img = useLoadedImage(el.src);
  if (!img) {
    return (
      <Rect
        {...common}
        width={el.width}
        height={el.height}
        offsetX={el.width / 2}
        offsetY={el.height / 2}
        fill="rgba(128,128,128,0.12)"
        stroke="#868e96"
        strokeWidth={1}
        dash={[4, 4]}
        perfectDrawEnabled={false}
        shadowForStrokeEnabled={false}
      />
    );
  }
  return (
    <KonvaImage
      {...common}
      image={img}
      width={el.width}
      height={el.height}
      offsetX={el.width / 2}
      offsetY={el.height / 2}
      cornerRadius={4}
      perfectDrawEnabled={false}
      shadowForStrokeEnabled={false}
    />
  );
});

const AnimatedTextNode = memo(function AnimatedTextNode({
  el,
  common,
  isEditing,
}: {
  el: SketchElement;
  common: Record<string, unknown>;
  isEditing: boolean;
}) {
  const fullText = el.text ?? '';
  const anim = el.textAnimation ?? 'none';
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    if (anim === 'none' || isEditing) return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      setPhase((now - start) / 1000);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [anim, isEditing, fullText]);

  const activePhase = anim === 'none' || isEditing ? 0 : phase;

  const baseFontStyle =
    [el.fontBold ? 'bold' : '', el.fontItalic ? 'italic' : ''].filter(Boolean).join(' ') ||
    'normal';

  const baseOpacity = el.opacity / 100;
  let animatedOpacity = baseOpacity;
  let floatOffsetY = 0;
  let displayText = fullText;

  if (!isEditing && anim === 'fade') {
    animatedOpacity = baseOpacity * (0.45 + 0.55 * (0.5 + 0.5 * Math.sin(activePhase * 2.4)));
  } else if (!isEditing && anim === 'float') {
    floatOffsetY = Math.sin(activePhase * 2.8) * 5;
  } else if (!isEditing && anim === 'typewriter' && fullText.length > 0) {
    const cycle = (activePhase * 7) % (fullText.length + 10);
    const count = Math.min(fullText.length, Math.max(1, Math.floor(cycle)));
    displayText = fullText.slice(0, count);
  }

  return (
    <Text
      {...common}
      y={el.y + el.height / 2 + floatOffsetY}
      opacity={animatedOpacity}
      text={displayText}
      fontSize={el.fontSize || 22}
      fontFamily={FONT_FAMILY_CSS[el.fontFamily] ?? FONT_FAMILY_CSS.sans}
      fontStyle={baseFontStyle}
      textDecoration={el.fontUnderline ? 'underline' : undefined}
      align={el.textAlign ?? 'left'}
      lineHeight={1.3}
      fill={el.strokeColor}
      width={el.width}
      height={el.height}
      offsetX={el.width / 2}
      offsetY={el.height / 2}
      verticalAlign="middle"
      wrap="none"
      perfectDrawEnabled={false}
      shadowForStrokeEnabled={false}
      visible={!isEditing}
    />
  );
});

/**
 * Shapes are positioned by their center (offset = half size) so rotation and
 * Transformer scaling happen around the center, matching element.angle.
 */
export const ShapeNode = memo(function ShapeNode({
  el,
  draggable,
  isEditing,
  register,
  onDown,
  onDoubleClick,
  onDragStart,
  onDragMove,
  onDragEnd,
}: ShapeNodeProps) {
  const needsRough =
    el.roughness > 0 &&
    (el.type === 'rectangle' ||
      el.type === 'ellipse' ||
      el.type === 'diamond' ||
      el.type === 'line' ||
      el.type === 'arrow');
  const rough = useRoughModule(needsRough);

  const dash = dashForStyle(el.strokeStyle, el.strokeWidth);
  const rotation = el.type === 'line' || el.type === 'arrow' ? 0 : (el.angle * 180) / Math.PI;
  const cx = el.x + el.width / 2;
  const cy = el.y + el.height / 2;
  const hitStrokeWidth = Math.max(el.strokeWidth, 16);
  const fill = el.fillColor === 'transparent' ? undefined : el.fillColor;

  const common = {
    id: el.id,
    x: cx,
    y: cy,
    rotation,
    opacity: el.opacity / 100,
    draggable,
    perfectDrawEnabled: false,
    shadowForStrokeEnabled: false,
    ref: (node: Konva.Node | null) => register(el.id, node),
    onPointerDown: (e: CanvasPointerEvent) => onDown(e, el.id),
    onDblClick: () => onDoubleClick(el.id),
    onDblTap: () => onDoubleClick(el.id),
    onDragStart: () => onDragStart(el.id),
    onDragMove: (e: Konva.KonvaEventObject<DragEvent>) => onDragMove(e, el.id),
    onDragEnd: () => onDragEnd(el.id),
  };

  if (el.type === 'image') {
    return <ImageShape el={el} common={common} />;
  }

  if (el.type === 'sticky') {
    const stickyBg = el.fillColor === 'transparent' ? '#ffec99' : el.fillColor;
    const fontSize = el.fontSize || 16;
    return (
      <Group
        {...common}
        width={el.width}
        height={el.height}
        offsetX={el.width / 2}
        offsetY={el.height / 2}
      >
        <Rect
          width={el.width}
          height={el.height}
          fill={stickyBg}
          stroke="rgba(0,0,0,0.08)"
          strokeWidth={1}
          cornerRadius={8}
          shadowColor="rgba(0,0,0,0.12)"
          shadowBlur={8}
          shadowOffsetY={3}
          perfectDrawEnabled={false}
          shadowForStrokeEnabled={false}
        />
        <Text
          x={12}
          y={12}
          width={Math.max(20, el.width - 24)}
          height={Math.max(20, el.height - 24)}
          text={el.text ?? ''}
          fontSize={fontSize}
          fontFamily={FONT_FAMILY_CSS[el.fontFamily] ?? FONT_FAMILY_CSS.sans}
          fontStyle={
            [el.fontBold ? 'bold' : '', el.fontItalic ? 'italic' : ''].filter(Boolean).join(' ') ||
            'normal'
          }
          textDecoration={el.fontUnderline ? 'underline' : undefined}
          align={el.textAlign ?? 'left'}
          lineHeight={1.35}
          fill="#1e1e1e"
          wrap="word"
          perfectDrawEnabled={false}
          visible={!isEditing}
          listening={false}
        />
      </Group>
    );
  }

  if (el.type === 'frame') {
    return (
      <Group
        {...common}
        width={el.width}
        height={el.height}
        offsetX={el.width / 2}
        offsetY={el.height / 2}
      >
        <Text
          x={2}
          y={-22}
          text={el.label || 'Frame'}
          fontSize={13}
          fontStyle="600"
          fontFamily={FONT_FAMILY_CSS.sans}
          fill={el.strokeColor}
          opacity={0.85}
          perfectDrawEnabled={false}
          visible={!isEditing}
        />
        <Rect
          width={el.width}
          height={el.height}
          stroke={el.strokeColor}
          strokeWidth={1.5}
          dash={[6, 4]}
          cornerRadius={10}
          fill={fill}
          hitStrokeWidth={hitStrokeWidth}
          perfectDrawEnabled={false}
          shadowForStrokeEnabled={false}
        />
      </Group>
    );
  }

  if (el.type === 'text') {
    return <AnimatedTextNode el={el} common={common} isEditing={isEditing} />;
  }

  if (el.type === 'freedraw') {
    const pathData = getFreehandPath(el.points ?? [], el.strokeWidth, el.pressures);
    return (
      <Path
        {...common}
        data={pathData}
        fill={el.strokeColor}
        stroke={el.strokeColor}
        strokeWidth={1}
        hitStrokeWidth={Math.max(24, el.strokeWidth * 4)}
        width={el.width}
        height={el.height}
        offsetX={el.width / 2}
        offsetY={el.height / 2}
        hitFunc={(ctx, shape) => {
          const pts = el.points ?? [];
          if (pts.length < 2) return;
          ctx.beginPath();
          ctx.rect(-6, -6, el.width + 12, el.height + 12);
          ctx.fillShape(shape);
        }}
      />
    );
  }

  if (el.type === 'line' || el.type === 'arrow') {
    const pts = el.points ?? [0, 0, el.width, el.height];
    const drawable = rough && el.roughness > 0 ? rough.getRoughDrawable(el) : null;

    if (drawable && rough && el.type === 'line') {
      return (
        <Shape
          {...common}
          width={el.width}
          height={el.height}
          offsetX={el.width / 2}
          offsetY={el.height / 2}
          stroke={el.strokeColor}
          strokeWidth={el.strokeWidth}
          hitStrokeWidth={hitStrokeWidth}
          sceneFunc={(ctx) => {
            ctx.save();
            ctx.strokeStyle = el.strokeColor;
            ctx.lineWidth = el.strokeWidth;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            if (dash) ctx.setLineDash(dash);
            rough.drawRoughDrawable(ctx._context, drawable);
            ctx.restore();
          }}
          hitFunc={(ctx, shape) => {
            if (pts.length < 4) return;
            ctx.beginPath();
            ctx.moveTo(pts[0], pts[1]);
            for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
            ctx.strokeShape(shape);
          }}
        />
      );
    }

    if (drawable && rough && el.type === 'arrow' && pts.length >= 4) {
      const x1 = pts[pts.length - 4];
      const y1 = pts[pts.length - 3];
      const x2 = pts[pts.length - 2];
      const y2 = pts[pts.length - 1];
      const headAngle = Math.atan2(y2 - y1, x2 - x1);
      const headLen = Math.max(10, el.strokeWidth * 4);
      const ax1 = x2 - headLen * Math.cos(headAngle - Math.PI / 6);
      const ay1 = y2 - headLen * Math.sin(headAngle - Math.PI / 6);
      const ax2 = x2 - headLen * Math.cos(headAngle + Math.PI / 6);
      const ay2 = y2 - headLen * Math.sin(headAngle + Math.PI / 6);

      return (
        <Group
          {...common}
          width={el.width}
          height={el.height}
          offsetX={el.width / 2}
          offsetY={el.height / 2}
        >
          <Shape
            width={el.width}
            height={el.height}
            stroke={el.strokeColor}
            strokeWidth={el.strokeWidth}
            hitStrokeWidth={hitStrokeWidth}
            perfectDrawEnabled={false}
            shadowForStrokeEnabled={false}
            sceneFunc={(ctx) => {
              ctx.save();
              ctx.strokeStyle = el.strokeColor;
              ctx.lineWidth = el.strokeWidth;
              ctx.lineCap = 'round';
              ctx.lineJoin = 'round';
              if (dash) ctx.setLineDash(dash);
              rough.drawRoughDrawable(ctx._context, drawable);
              ctx.restore();
            }}
            hitFunc={(ctx, shape) => {
              ctx.beginPath();
              ctx.moveTo(pts[0], pts[1]);
              for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
              ctx.strokeShape(shape);
            }}
          />
          <Line
            points={[ax1, ay1, x2, y2, ax2, ay2]}
            stroke={el.strokeColor}
            strokeWidth={el.strokeWidth}
            lineCap="round"
            lineJoin="round"
            perfectDrawEnabled={false}
            shadowForStrokeEnabled={false}
            listening={false}
          />
        </Group>
      );
    }

    if (el.type === 'arrow') {
      return (
        <Arrow
          {...common}
          points={pts}
          width={el.width}
          height={el.height}
          offsetX={el.width / 2}
          offsetY={el.height / 2}
          stroke={el.strokeColor}
          fill={el.strokeColor}
          strokeWidth={el.strokeWidth}
          dash={dash}
          pointerLength={Math.max(10, el.strokeWidth * 3.5)}
          pointerWidth={Math.max(8, el.strokeWidth * 2.8)}
          lineCap="round"
          lineJoin="round"
          hitStrokeWidth={hitStrokeWidth}
        />
      );
    }

    return (
      <Line
        {...common}
        points={pts}
        width={el.width}
        height={el.height}
        offsetX={el.width / 2}
        offsetY={el.height / 2}
        stroke={el.strokeColor}
        strokeWidth={el.strokeWidth}
        dash={dash}
        lineCap="round"
        lineJoin="round"
        hitStrokeWidth={hitStrokeWidth}
      />
    );
  }

  // Geometric shapes: rectangle, ellipse, diamond
  if (rough && el.roughness > 0) {
    const drawable = rough.getRoughDrawable(el);
    if (drawable) {
      return (
        <Shape
          {...common}
          width={el.width}
          height={el.height}
          offsetX={el.width / 2}
          offsetY={el.height / 2}
          stroke={el.strokeColor}
          strokeWidth={el.strokeWidth}
          fill={fill}
          hitStrokeWidth={hitStrokeWidth}
          sceneFunc={(ctx) => {
            ctx.save();
            ctx.strokeStyle = el.strokeColor;
            ctx.fillStyle = el.fillColor === 'transparent' ? 'rgba(0,0,0,0)' : el.fillColor;
            ctx.lineWidth = el.strokeWidth;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            if (dash) ctx.setLineDash(dash);
            rough.drawRoughDrawable(ctx._context, drawable);
            ctx.restore();
          }}
          hitFunc={(ctx, shape) => {
            ctx.beginPath();
            if (el.type === 'ellipse') {
              ctx.ellipse(
                el.width / 2,
                el.height / 2,
                el.width / 2,
                el.height / 2,
                0,
                0,
                Math.PI * 2,
              );
            } else if (el.type === 'diamond') {
              ctx.moveTo(el.width / 2, 0);
              ctx.lineTo(el.width, el.height / 2);
              ctx.lineTo(el.width / 2, el.height);
              ctx.lineTo(0, el.height / 2);
              ctx.closePath();
            } else {
              ctx.rect(0, 0, el.width, el.height);
            }
            ctx.fillStrokeShape(shape);
          }}
        />
      );
    }
  }

  if (el.type === 'ellipse') {
    return (
      <Ellipse
        {...common}
        radiusX={el.width / 2}
        radiusY={el.height / 2}
        stroke={el.strokeColor}
        strokeWidth={el.strokeWidth}
        dash={dash}
        fill={fill}
        hitStrokeWidth={hitStrokeWidth}
      />
    );
  }

  if (el.type === 'diamond') {
    return (
      <Line
        {...common}
        points={[
          el.width / 2,
          0,
          el.width,
          el.height / 2,
          el.width / 2,
          el.height,
          0,
          el.height / 2,
        ]}
        closed
        width={el.width}
        height={el.height}
        offsetX={el.width / 2}
        offsetY={el.height / 2}
        stroke={el.strokeColor}
        strokeWidth={el.strokeWidth}
        dash={dash}
        fill={fill}
        lineJoin="round"
        hitStrokeWidth={hitStrokeWidth}
      />
    );
  }

  return (
    <Rect
      {...common}
      width={el.width}
      height={el.height}
      offsetX={el.width / 2}
      offsetY={el.height / 2}
      cornerRadius={2}
      stroke={el.strokeColor}
      strokeWidth={el.strokeWidth}
      dash={dash}
      fill={fill}
      hitStrokeWidth={hitStrokeWidth}
    />
  );
});
