import rough from 'roughjs';
import type { Drawable, Options } from 'roughjs/bin/core';
import { dashForStyle } from './elements';
import type { SketchElement } from './types';

const generator = rough.generator();

interface CacheEntry {
  version: number;
  drawable: Drawable;
}

const cache = new Map<string, CacheEntry>();

function buildOptions(el: SketchElement): Options {
  const dash = dashForStyle(el.strokeStyle, el.strokeWidth);
  return {
    seed: el.seed,
    roughness: el.roughness === 2 ? 2.1 : 1.05,
    bowing: el.roughness === 2 ? 1.8 : 0.9,
    stroke: el.strokeColor,
    strokeWidth: el.strokeWidth,
    fill: el.fillColor === 'transparent' ? undefined : el.fillColor,
    fillStyle: el.roughness === 2 ? 'hachure' : 'solid',
    fillWeight: Math.max(0.8, el.strokeWidth * 0.55),
    hachureGap: Math.max(4, el.strokeWidth * 3),
    strokeLineDash: dash,
  };
}

/**
 * Generate and cache a rough.js Drawable per element (id + version).
 * Panning and zooming reuse the cached drawable with zero regeneration.
 */
export function getRoughDrawable(el: SketchElement): Drawable | null {
  const hit = cache.get(el.id);
  if (hit && hit.version === el.version) return hit.drawable;

  const opts = buildOptions(el);
  let drawable: Drawable | null = null;

  if (el.type === 'rectangle') {
    drawable = generator.rectangle(0, 0, el.width, el.height, opts);
  } else if (el.type === 'ellipse') {
    drawable = generator.ellipse(el.width / 2, el.height / 2, el.width, el.height, opts);
  } else if (el.type === 'diamond') {
    drawable = generator.polygon(
      [
        [el.width / 2, 0],
        [el.width, el.height / 2],
        [el.width / 2, el.height],
        [0, el.height / 2],
      ],
      opts,
    );
  } else if (el.type === 'line' || el.type === 'arrow') {
    const pts = el.points ?? [0, 0, el.width, el.height];
    if (pts.length >= 4) {
      const pairs: [number, number][] = [];
      for (let i = 0; i < pts.length; i += 2) pairs.push([pts[i], pts[i + 1]]);
      drawable = generator.linearPath(pairs, { ...opts, fill: undefined });
    }
  }

  if (drawable) {
    // Keep cache bounded for long sessions.
    if (cache.size > 2000) cache.clear();
    cache.set(el.id, { version: el.version, drawable });
  }
  return drawable;
}

/** Draw a cached rough.js Drawable onto a Konva canvas context. */
export function drawRoughDrawable(ctx: CanvasRenderingContext2D, drawable: Drawable): void {
  for (const set of drawable.sets) {
    ctx.beginPath();
    for (const item of set.ops) {
      const data = item.data;
      if (item.op === 'move') ctx.moveTo(data[0], data[1]);
      else if (item.op === 'bcurveTo') {
        ctx.bezierCurveTo(data[0], data[1], data[2], data[3], data[4], data[5]);
      } else if (item.op === 'lineTo') ctx.lineTo(data[0], data[1]);
    }
    if (set.type === 'path') {
      ctx.stroke();
    } else if (set.type === 'fillPath') {
      ctx.fill();
    } else if (set.type === 'fillSketch') {
      ctx.stroke();
    }
  }
}

export function clearRoughCache(): void {
  cache.clear();
}

