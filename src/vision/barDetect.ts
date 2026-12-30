import { measureEllipses, rectifyTile } from './perspective';
import {
  ScoredTileCandidate,
  computeObbOverlap,
} from './geometry';
import { PixelBuffer, Point, TileCandidate } from './types';

function luminance(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function sampleRGBBilinear(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  fx: number,
  fy: number
): [number, number, number] {
  const cx = Math.max(0, Math.min(width - 1.001, fx));
  const cy = Math.max(0, Math.min(height - 1.001, fy));
  const x0 = cx | 0;
  const y0 = cy | 0;
  const tx = cx - x0;
  const ty = cy - y0;
  const row0 = y0 * width * 4;
  const row1 = (y0 + 1) * width * 4;
  const i00 = row0 + x0 * 4;
  const i10 = i00 + 4;
  const i01 = row1 + x0 * 4;
  const i11 = i01 + 4;

  const w00 = (1 - tx) * (1 - ty);
  const w10 = tx * (1 - ty);
  const w01 = (1 - tx) * ty;
  const w11 = tx * ty;

  return [
    data[i00] * w00 + data[i10] * w10 + data[i01] * w01 + data[i11] * w11,
    data[i00 + 1] * w00 + data[i10 + 1] * w10 + data[i01 + 1] * w01 + data[i11 + 1] * w11,
    data[i00 + 2] * w00 + data[i10 + 2] * w10 + data[i01 + 2] * w01 + data[i11 + 2] * w11,
  ];
}

function normalizeBarAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI / 2) a -= Math.PI;
  while (a < -Math.PI / 2) a += Math.PI;
  return a;
}

/**
 * Checks whether two oriented rectangles overlap substantially using exact
 * Sutherland-Hodgman polygon intersection (not just centroid distance).
 */
export function boxesOverlap(a: TileCandidate, b: TileCandidate): boolean {
  const m = computeObbOverlap(a, b);
  return m.minCoverage >= 0.16 || m.iou >= 0.12;
}

interface RawBarRecord {
  candidate: TileCandidate;
  barStart: Point;
  barEnd: Point;
  baseQuality: number;
  scale: number;
}

/**
 * Primary table-agnostic Mexican Train domino detector anchored on each tile's
 * high-contrast straight dark center divider bar, returning scored candidates with
 * exact bar endpoints so conflict-aware overlap suppression can remove any phantom
 * shadow-gap/seam tiles between touching dominoes as well as duplicate detections.
 */
export function detectScoredDividerBarCandidates(
  buf: PixelBuffer
): ScoredTileCandidate[] {
  const { width: w, height: h, data } = buf;
  const n = w * h;
  const minSide = Math.min(w, h);
  if (minSide < 80) return [];

  // 1. Grayscale luminance + integral image for fast local adaptive mean
  const lum = new Float32Array(n);
  const stride = w + 1;
  const integral = new Float64Array((w + 1) * (h + 1));

  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    const rowOff = y * w;
    const intRow = (y + 1) * stride;
    const prevIntRow = y * stride;
    for (let x = 0; x < w; x++) {
      const idx = (rowOff + x) * 4;
      const l = luminance(data[idx], data[idx + 1], data[idx + 2]);
      lum[rowOff + x] = l;
      rowSum += l;
      integral[intRow + x + 1] = integral[prevIntRow + x + 1] + rowSum;
    }
  }

  const rad = Math.max(12, Math.round(minSide * 0.034));
  const ink = new Uint8Array(n);
  const darkMask = new Uint8Array(n);

  // Relative dark mask: resilient across dim and bright exposures
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - rad);
    const y1 = Math.min(h, y + rad + 1);
    const r0 = y0 * stride;
    const r1 = y1 * stride;
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - rad);
      const x1 = Math.min(w, x + rad + 1);
      const area = (x1 - x0) * (y1 - y0);
      const localMean =
        (integral[r1 + x1] - integral[r0 + x1] - integral[r1 + x0] + integral[r0 + x0]) /
        area;
      const l = lum[rowOff + x];
      const rgb = (rowOff + x) * 4;
      // A single dark channel also captures bright colored pips.
      if (Math.min(data[rgb], data[rgb + 1], data[rgb + 2]) < localMean * 0.79) {
        ink[rowOff + x] = 1;
      }
      if (l < 115 && l < localMean * 0.64 && l < localMean - 26) {
        darkMask[rowOff + x] = 1;
      }
    }
  }

  // 2. Connected components for elongated straight divider bars
  const visited = new Uint8Array(n);
  const queue = new Int32Array(n);
  const minArea = Math.max(32, Math.round(minSide * minSide * 0.00006));
  const maxArea = Math.round(n * 0.025);
  const minBarLen = Math.max(18, minSide * 0.029);
  const minProjectedLength = Math.max(14, minSide * 0.02);
  const maxBarLen = minSide * 0.44;

  const rawRecords: RawBarRecord[] = [];

  for (let sy = 0; sy < h; sy++) {
    for (let sx = 0; sx < w; sx++) {
      const startIdx = sy * w + sx;
      if (!darkMask[startIdx] || visited[startIdx]) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = startIdx;
      visited[startIdx] = 1;

      let sumX = 0;
      let sumY = 0;
      let sumXX = 0;
      let sumYY = 0;
      let sumXY = 0;
      let sumBarLum = 0;

      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % w;
        const cy = (cur - cx) / w;
        sumX += cx;
        sumY += cy;
        sumXX += cx * cx;
        sumYY += cy * cy;
        sumXY += cx * cy;
        sumBarLum += lum[cur];

        if (cx + 1 < w) {
          const ni = cur + 1;
          if (darkMask[ni] && !visited[ni]) {
            visited[ni] = 1;
            queue[tail++] = ni;
          }
        }
        if (cx > 0) {
          const ni = cur - 1;
          if (darkMask[ni] && !visited[ni]) {
            visited[ni] = 1;
            queue[tail++] = ni;
          }
        }
        if (cy + 1 < h) {
          const ni = cur + w;
          if (darkMask[ni] && !visited[ni]) {
            visited[ni] = 1;
            queue[tail++] = ni;
          }
        }
        if (cy > 0) {
          const ni = cur - w;
          if (darkMask[ni] && !visited[ni]) {
            visited[ni] = 1;
            queue[tail++] = ni;
          }
        }
      }

      const area = tail;
      if (area < minArea || area > maxArea) continue;

      const mx = sumX / area;
      const my = sumY / area;
      const barMeanLum = sumBarLum / area;
      const cxx = sumXX / area - mx * mx;
      const cyy = sumYY / area - my * my;
      const cxy = sumXY / area - mx * my;

      // PCA major axis = along the black divider bar
      const barAngle = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
      const ux = Math.cos(barAngle);
      const uy = Math.sin(barAngle);
      // Perpendicular axis = along the domino tile length (major tile axis)
      const vx = -uy;
      const vy = ux;

      let minU = Infinity;
      let maxU = -Infinity;
      let minV = Infinity;
      let maxV = -Infinity;
      for (let i = 0; i < area; i++) {
        const idx = queue[i];
        const px = idx % w;
        const py = (idx - px) / w;
        const dx = px - mx;
        const dy = py - my;
        const u = dx * ux + dy * uy;
        const v = dx * vx + dy * vy;
        if (u < minU) minU = u;
        if (u > maxU) maxU = u;
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
      }

      const barLen = maxU - minU + 1;
      const barWid = maxV - minV + 1;
      const aspect = barLen / Math.max(1, barWid);
      const fill = area / Math.max(1, barLen * barWid);

      // Straight crisp rectangular bar check (rejects curved shadows, dots, noise)
      if (aspect < 3.8 || aspect > 30 || fill < 0.58) continue;
      if (barLen < minProjectedLength || barLen > maxBarLen) continue;

      // Local mean brightness around bar center for relative ivory flank verification
      const ix = Math.max(0, Math.min(w - 1, Math.round(mx)));
      const iy = Math.max(0, Math.min(h - 1, Math.round(my)));
      const lx0 = Math.max(0, ix - rad);
      const lx1 = Math.min(w, ix + rad + 1);
      const ly0 = Math.max(0, iy - rad);
      const ly1 = Math.min(h, iy + rad + 1);
      const localMean =
        (integral[ly1 * stride + lx1] -
          integral[ly0 * stride + lx1] -
          integral[ly1 * stride + lx0] +
          integral[ly0 * stride + lx0]) /
        ((lx1 - lx0) * (ly1 - ly0));

      // Verify bright low-saturation neutral tile faces immediately flanking BOTH sides
      let flankOk = 0;
      let flankTotal = 0;
      let flankLumSum = 0;
      let flankLumNeg = 0;
      let flankLumPos = 0;
      let flankNegCnt = 0;
      let flankPosCnt = 0;
      // Stay in the narrow ivory strip between the bar and the nearest pips.
      // A fixed 4 px margin lands on the dots of small, crowded tiles. Area
      // per unit length is less sensitive to a stray edge pixel than the box.
      const sampleDist = (area / barLen) * 0.5 + Math.max(1.35, barLen * 0.042);
      for (const t of [-0.35, -0.15, 0, 0.15, 0.35]) {
        for (const s of [-1, 1]) {
          const fx = mx + t * barLen * ux + s * sampleDist * vx;
          const fy = my + t * barLen * uy + s * sampleDist * vy;
          if (fx < 1 || fx >= w - 1 || fy < 1 || fy >= h - 1) continue;
          const [fr, fg, fb] = sampleRGBBilinear(data, w, h, fx, fy);
          const fl = luminance(fr, fg, fb);
          const fmax = Math.max(fr, fg, fb);
          const fmin = Math.min(fr, fg, fb);
          const sat = fmax > 0 ? (fmax - fmin) / fmax : 0;
          flankTotal++;
          flankLumSum += fl;
          if (s < 0) {
            flankLumNeg += fl;
            flankNegCnt++;
          } else {
            flankLumPos += fl;
            flankPosCnt++;
          }
          if (sat < 0.34 && fl > localMean * 0.82 && fl > 65) {
            flankOk++;
          }
        }
      }

      if (flankTotal < 6 || flankOk < flankTotal * 0.68) continue;

      const avgFlankLum = flankLumSum / flankTotal;
      // Reject weak grooves/shadows where bar isn't distinctly darker than adjacent ivory face
      const contrast = avgFlankLum - barMeanLum;
      if (contrast < 42) continue;

      // Also measure clean ivory margins just beyond both bar ends (real printed bars
      // stop cleanly inside the tile; gap shadows between touching tiles often leak dark).
      let endClean = 0;
      let endTotal = 0;
      for (const s of [-1, 1]) {
        const ex = mx + s * (barLen * 0.5 + Math.max(3, barLen * 0.055)) * ux;
        const ey = my + s * (barLen * 0.5 + Math.max(3, barLen * 0.055)) * uy;
        if (ex < 1 || ex >= w - 1 || ey < 1 || ey >= h - 1) continue;
        const [er, eg, eb] = sampleRGBBilinear(data, w, h, ex, ey);
        const el = luminance(er, eg, eb);
        const emax = Math.max(er, eg, eb);
        const emin = Math.min(er, eg, eb);
        const esat = emax > 0 ? (emax - emin) / emax : 0;
        endTotal++;
        if (esat < 0.32 && el > avgFlankLum * 0.72) {
          endClean++;
        }
      }
      const endCleanRatio = endTotal > 0 ? endClean / endTotal : 0.5;

      // Flank symmetry between both sides of the bar
      const negMean = flankNegCnt > 0 ? flankLumNeg / flankNegCnt : avgFlankLum;
      const posMean = flankPosCnt > 0 ? flankLumPos / flankPosCnt : avgFlankLum;
      const flankSym = 1 - clamp(Math.abs(negMean - posMean) / Math.max(30, avgFlankLum), 0, 1);

      // Physical bar quality score (0.35..1.45 range)
      const contrastScore = clamp(contrast / 160, 0, 1);
      const fillScore = clamp((fill - 0.55) / 0.38, 0, 1);
      const aspectDist = Math.abs(Math.log(aspect / 7.6));
      const aspectScore = clamp(1 - aspectDist / 1.2, 0, 1);
      const flankRatio = flankOk / flankTotal;

      const baseQuality =
        0.35 +
        contrastScore * 0.32 +
        fillScore * 0.28 +
        aspectScore * 0.18 +
        flankRatio * 0.12 +
        flankSym * 0.08 +
        endCleanRatio * 0.12;

      // Derive domino outer oriented box directly from divider bar geometry
      // Standard Mexican Train tiles: bar length ~ 0.81 * tileWidth, tileLength ~ 2.02 * tileWidth
      const tileH = barLen / 0.81; // minor axis (along bar)
      const tileW = tileH * 2.02; // major axis (perpendicular to bar)
      const tileAngle = normalizeBarAngle(Math.atan2(vy, vx));

      // Reconstruct unit axes aligned with normalized major axis `tileAngle`
      const majX = Math.cos(tileAngle);
      const majY = Math.sin(tileAngle);
      const minX = -majY;
      const minY = majX;

      const hw = tileW * 0.5;
      const hh = tileH * 0.5;
      const corners: [Point, Point, Point, Point] = [
        { x: mx - hw * majX - hh * minX, y: my - hw * majY - hh * minY },
        { x: mx + hw * majX - hh * minX, y: my + hw * majY - hh * minY },
        { x: mx + hw * majX + hh * minX, y: my + hw * majY + hh * minY },
        { x: mx - hw * majX + hh * minX, y: my - hw * majY + hh * minY },
      ];

      // Endpoints slightly shrunk (0.82) so touching tiles never trip bar-intrusion
      const barStart: Point = {
        x: mx + minU * 0.82 * ux,
        y: my + minU * 0.82 * uy,
      };
      const barEnd: Point = {
        x: mx + maxU * 0.82 * ux,
        y: my + maxU * 0.82 * uy,
      };

      rawRecords.push({
        candidate: {
          center: { x: mx, y: my },
          width: tileW,
          height: tileH,
          angle: tileAngle,
          corners,
          fillRatio: fill,
          areaRatio: (tileW * tileH) / n,
        },
        barStart,
        barEnd,
        baseQuality,
        scale: barLen,
      });
    }
  }

  if (rawRecords.length === 0) return [];

  const samples = measureEllipses(ink, w, queue);
  const supported: RawBarRecord[] = [];
  for (const record of rawRecords) {
    const tile = rectifyTile(record.candidate, samples);
    // Accept a shorter divider only with independent evidence that the
    // short axis was compressed and other full dividers support the scene.
    if (record.scale < minBarLen && (rawRecords.length < 3 || tile.width < 2.3 * tile.height)) continue;
    record.candidate = tile;
    supported.push(record);
    // Projected area varies with distance but is independent of rotation
    // on the table. Divider length alone foreshortens at steep angles.
    record.scale = Math.sqrt(record.candidate.areaRatio * n);
  }

  // Filter extreme scale outliers and reward bars matching the dominant table tile scale
  let filtered = supported;
  if (supported.length >= 3) {
    const scales = supported.map((r) => r.scale).sort((a, b) => a - b);
    const medianScale = scales[scales.length >> 1];
    filtered = supported.filter(
      (r) => r.scale >= medianScale * 0.55 && r.scale <= medianScale * 1.72
    );
    return filtered.map((r) => {
      const scaleDiff = Math.abs(Math.log(r.scale / medianScale));
      const scaleBonus = clamp(1 - scaleDiff / 0.55, 0, 1) * 0.18;
      return {
        candidate: r.candidate,
        quality: r.baseQuality + scaleBonus,
        barStart: r.barStart,
        barEnd: r.barEnd,
        source: 'bar' as const,
      };
    });
  }

  return filtered.map((r) => ({
    candidate: r.candidate,
    quality: r.baseQuality,
    barStart: r.barStart,
    barEnd: r.barEnd,
    source: 'bar' as const,
  }));
}

/**
 * Convenience wrapper returning filtered divider-bar TileCandidates.
 */
export function detectTilesByDividerBar(buf: PixelBuffer): TileCandidate[] {
  return detectScoredDividerBarCandidates(buf).map((x) => x.candidate);
}
