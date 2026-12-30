import type { Point, TileCandidate } from './types';

interface Ellipse extends Point {
  size: number;
  xx: number;
  xy: number;
  yy: number;
}

/** Measure local distortion using compact ink components. Reuse the bar
 * detector's queue and consume the mask in place to bound peak memory. */
export function measureEllipses(mask: Uint8Array, width: number, queue: Int32Array): Ellipse[] {
  const samples: Ellipse[] = [];
  function add(i: number, end: number) {
    if (mask[i]) {
      queue[end++] = i;
      mask[i] = 0;
    }
    return end;
  }
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    let n = add(i, 0);
    let sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0;
    for (let j = 0; j < n; j++) {
      const pos = queue[j];
      const x = pos % width;
      const y = (pos - x) / width;
      sx += x;
      sy += y;
      sxx += x * x;
      sxy += x * y;
      syy += y * y;
      if (x > 0) n = add(pos - 1, n);
      if (x + 1 < width) n = add(pos + 1, n);
      n = add(pos - width, n);
      n = add(pos + width, n);
    }
    if (n < 12) continue;
    const x = sx / n, y = sy / n;
    const xx = sxx / n - x * x;
    const xy = sxy / n - x * y;
    const yy = syy / n - y * y;
    const scale = Math.sqrt(xx * yy - xy * xy);
    // A filled ellipse has area 4*pi*sqrt(det(covariance)). Reject thin
    // dividers, shadows, irregular texture and chains of merged pips.
    if (!(scale > 0) || xx + yy > 2.8 * scale || n < 0.86 * 4 * Math.PI * scale) continue;
    samples.push({ x, y, size: Math.sqrt(n), xx: xx / scale, xy: xy / scale, yy: yy / scale });
  }
  return samples;
}

/** Each circular pip projects to an ellipse whose covariance is proportional
 * to A A^T for the local camera transform A. Normalizing its determinant
 * removes pip radius and zoom. Applied to the divider's image normal this
 * recovers the projected long axis in units of the projected short side. */
export function rectifyTile(tile: TileCandidate, samples: Ellipse[]): TileCandidate {
  const { center, height, width, angle } = tile;
  const nearby: Array<{ d: number; sample: Ellipse }> = [];
  for (const sample of samples) {
    if (sample.size < height * 0.09 || sample.size > height * 0.36) continue;
    const d = (sample.x - center.x) ** 2 + (sample.y - center.y) ** 2;
    if (d < (height * 3.5) ** 2) nearby.push({ d, sample });
  }
  if (nearby.length < 5) return tile;
  const local = nearby.sort((a, b) => a.d - b.d).slice(0, 24);
  function median(key: 'xx' | 'xy' | 'yy') {
    const a = local.map(p => p.sample[key]).sort((a, b) => a - b);
    return (a[a.length >> 1] + a[(a.length - 1) >> 1]) / 2;
  }
  const xx = median('xx'), xy = median('xy'), yy = median('yy');
  const scale = Math.sqrt(xx * yy - xy * xy);
  if (!(scale > 0) || (xx + yy) / scale > 2.65) return tile;
  const nx = Math.cos(angle), ny = Math.sin(angle);
  // A small, foreshortened divider loses proportionally more length to
  // blur and thresholding. Smoothly compensate for the subpixel end loss.
  const stretching = (xx * nx * nx + 2 * xy * nx * ny + yy * ny * ny) / scale;
  const extension = stretching > 1.1 ? 1 + Math.min(0.1, Math.max(0, (54 - height) * 0.004)) : 1;
  const ux = (xx * nx + xy * ny) / scale * extension;
  const uy = (xy * nx + yy * ny) / scale * extension;
  if (Math.hypot(ux - nx, uy - ny) < 0.045) return tile;

  const corner = (s: number, t: number) => ({
    x: center.x + 0.5 * (s * width * ux - t * height * ny),
    y: center.y + 0.5 * (s * width * uy + t * height * nx),
  });
  return {
    ...tile,
    angle: Math.atan2(uy, ux),
    width: width * Math.hypot(ux, uy),
    corners: [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)],
    areaRatio: tile.areaRatio * (nx * ux + ny * uy),
  };
}
