import getStroke from 'perfect-freehand';

/**
 * Convert a flat [x0, y0, x1, y1, ...] array into a smooth SVG path string
 * using perfect-freehand's variable-width outline polygon.
 */
export function getFreehandPath(
  points: number[],
  strokeWidth: number,
  pressures?: number[],
): string {
  if (points.length < 2) return '';

  const input: { x: number; y: number; pressure?: number }[] = [];
  for (let i = 0; i < points.length; i += 2) {
    const pressure = pressures?.[i / 2];
    input.push(
      pressure !== undefined
        ? { x: points[i], y: points[i + 1], pressure }
        : { x: points[i], y: points[i + 1] },
    );
  }

  const hasPressure = Boolean(pressures && pressures.some((p) => p > 0 && p !== 0.5));
  const outline = getStroke(input, {
    size: Math.max(2, strokeWidth * 2.2),
    thinning: hasPressure ? 0.65 : 0.45,
    smoothing: 0.5,
    streamline: 0.5,
    simulatePressure: !hasPressure,
    last: true,
  });

  if (outline.length === 0) return '';

  const d: string[] = [`M ${outline[0][0].toFixed(2)} ${outline[0][1].toFixed(2)}`];
  for (let i = 0; i < outline.length; i++) {
    const [x0, y0] = outline[i];
    const [x1, y1] = outline[(i + 1) % outline.length];
    d.push(`Q ${x0.toFixed(2)} ${y0.toFixed(2)} ${((x0 + x1) / 2).toFixed(2)} ${((y0 + y1) / 2).toFixed(2)}`);
  }
  d.push('Z');
  return d.join(' ');
}
