import { createElement } from './elements';
import type { SketchElement } from './types';

const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_DIMENSION = 1600;
const INITIAL_DISPLAY_MAX = 420;

export function isAllowedImageFile(file: File): boolean {
  return ALLOWED_IMAGE_TYPES.has(file.type);
}

/**
 * Validate, decode with createImageBitmap, optionally downscale, and convert a
 * dropped/pasted raster image into a SketchElement centered at (centerX, centerY).
 * SVG uploads are rejected to prevent script injection.
 */
export async function imageFileToElement(
  file: File,
  centerX: number,
  centerY: number,
): Promise<SketchElement> {
  if (!isAllowedImageFile(file)) {
    throw new Error('Only PNG, JPEG, and WebP images are supported.');
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error('Image is too large (max 5 MB).');
  }

  if (typeof createImageBitmap !== 'function') {
    throw new Error('This browser cannot safely decode dropped images (createImageBitmap missing).');
  }

  let naturalW: number;
  let naturalH: number;
  let finalSrc: string;

  const bitmap = await createImageBitmap(file);
  try {
    const srcW = Math.max(1, bitmap.width);
    const srcH = Math.max(1, bitmap.height);
    const ratio = Math.min(1, MAX_DIMENSION / Math.max(srcW, srcH));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(srcW * ratio));
    canvas.height = Math.max(1, Math.round(srcH * ratio));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context is unavailable.');
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    naturalW = canvas.width;
    naturalH = canvas.height;
    finalSrc = canvas.toDataURL('image/webp', 0.85);
  } finally {
    bitmap.close();
  }

  const displayScale = Math.min(1, INITIAL_DISPLAY_MAX / Math.max(naturalW, naturalH));
  const width = Math.max(40, Math.round(naturalW * displayScale));
  const height = Math.max(40, Math.round(naturalH * displayScale));

  return createElement(
    'image',
    {
      x: centerX - width / 2,
      y: centerY - height / 2,
      width,
      height,
    },
    {
      src: finalSrc,
      strokeColor: 'transparent',
      fillColor: 'transparent',
      roughness: 0,
    },
  );
}
