import { PixelBuffer, PipBlob, Point, TileCandidate, VisionConfig } from './types';

export const CANONICAL_PATCH_W = 240;
export const CANONICAL_PATCH_H = 120;

export interface HalfAnalysis {
  count: number;
  blobs: PipBlob[];
  pipDots: Point[];
  dominantColor?: string;
  backgroundRgb: [number, number, number];
  backgroundLum: number;
  isCleanBlank: boolean;
  confidence: number;
}

export interface TilePipAnalysis {
  sideA: number;
  sideB: number;
  confidence: number;
  isUncertain: boolean;
  pipDotsA: Point[];
  pipDotsB: Point[];
  dominantColorA?: string;
  dominantColorB?: string;
  dividerStrength: number;
  halfA: HalfAnalysis;
  halfB: HalfAnalysis;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function luminance(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function toHexColor(rgb: [number, number, number]): string {
  const r = clamp(Math.round(rgb[0]), 0, 255).toString(16).padStart(2, '0');
  const g = clamp(Math.round(rgb[1]), 0, 255).toString(16).padStart(2, '0');
  const b = clamp(Math.round(rgb[2]), 0, 255).toString(16).padStart(2, '0');
  return `#${r}${g}${b}`;
}

function getTileAxes(cand: TileCandidate): {
  ux: number;
  uy: number;
  vx: number;
  vy: number;
} {
  const [a, b, , d] = cand.corners;
  const ux = (b.x - a.x) / cand.width;
  const uy = (b.y - a.y) / cand.width;
  const vx = (d.x - a.x) / cand.height;
  const vy = (d.y - a.y) / cand.height;
  return { ux, uy, vx, vy };
}

/**
 * Maps a point from canonical patch space ([0, CANONICAL_PATCH_W] x [0, CANONICAL_PATCH_H])
 * back into source image coordinates.
 */
export function patchToImagePoint(
  cand: TileCandidate,
  px: number,
  py: number,
  patchW = CANONICAL_PATCH_W,
  patchH = CANONICAL_PATCH_H
): Point {
  const { ux, uy, vx, vy } = getTileAxes(cand);
  const localX = (px / patchW - 0.5) * cand.width;
  const localY = (py / patchH - 0.5) * cand.height;
  return {
    x: cand.center.x + localX * ux + localY * vx,
    y: cand.center.y + localX * uy + localY * vy,
  };
}

function sampleBilinear(
  buf: PixelBuffer,
  fx: number,
  fy: number,
  out: Float32Array,
  outIdx: number
): void {
  const { width, height, data } = buf;
  const cx = clamp(fx, 0, width - 1.001);
  const cy = clamp(fy, 0, height - 1.001);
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

  out[outIdx] = data[i00] * w00 + data[i10] * w10 + data[i01] * w01 + data[i11] * w11;
  out[outIdx + 1] =
    data[i00 + 1] * w00 + data[i10 + 1] * w10 + data[i01 + 1] * w01 + data[i11 + 1] * w11;
  out[outIdx + 2] =
    data[i00 + 2] * w00 + data[i10 + 2] * w10 + data[i01 + 2] * w01 + data[i11 + 2] * w11;
}

/**
 * Rectifies a rotated tile candidate into a canonical RGB float buffer
 * (`patchW * patchH * 3`).
 */
export function extractCanonicalPatch(
  buf: PixelBuffer,
  cand: TileCandidate,
  patchW = CANONICAL_PATCH_W,
  patchH = CANONICAL_PATCH_H
): Float32Array {
  const patch = new Float32Array(patchW * patchH * 3);
  const { ux, uy, vx, vy } = getTileAxes(cand);
  const halfW = cand.width * 0.5;
  const halfH = cand.height * 0.5;

  for (let py = 0; py < patchH; py++) {
    const localY = ((py + 0.5) / patchH - 0.5) * 2 * halfH;
    const baseY = cand.center.y + localY * vy;
    const baseX = cand.center.x + localY * vx;
    for (let px = 0; px < patchW; px++) {
      const localX = ((px + 0.5) / patchW - 0.5) * 2 * halfW;
      sampleBilinear(
        buf,
        baseX + localX * ux,
        baseY + localX * uy,
        patch,
        (py * patchW + px) * 3
      );
    }
  }

  return patch;
}

interface RawBlob {
  indices: number[];
  area: number;
  cx: number;
  cy: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  w: number;
  h: number;
  meanScore: number;
  meanRgb: [number, number, number];
}

function extractConnectedBlobs(
  mask: Uint8Array,
  gw: number,
  gh: number,
  scores: Float32Array,
  patch: Float32Array,
  patchW: number,
  x0: number,
  y0: number,
  minArea: number
): RawBlob[] {
  const total = gw * gh;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  const blobs: RawBlob[] = [];

  for (let sy = 0; sy < gh; sy++) {
    for (let sx = 0; sx < gw; sx++) {
      const start = sy * gw + sx;
      if (!mask[start] || visited[start]) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      visited[start] = 1;

      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % gw;
        const cy = (cur - cx) / gw;
        if (cx + 1 < gw && mask[cur + 1] && !visited[cur + 1]) {
          visited[cur + 1] = 1;
          queue[tail++] = cur + 1;
        }
        if (cx > 0 && mask[cur - 1] && !visited[cur - 1]) {
          visited[cur - 1] = 1;
          queue[tail++] = cur - 1;
        }
        if (cy + 1 < gh && mask[cur + gw] && !visited[cur + gw]) {
          visited[cur + gw] = 1;
          queue[tail++] = cur + gw;
        }
        if (cy > 0 && mask[cur - gw] && !visited[cur - gw]) {
          visited[cur - gw] = 1;
          queue[tail++] = cur - gw;
        }
      }

      if (tail < minArea) continue;

      let sumX = 0;
      let sumY = 0;
      let sumSc = 0;
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let minX = gw;
      let maxX = 0;
      let minY = gh;
      let maxY = 0;
      const indices: number[] = new Array(tail);

      for (let i = 0; i < tail; i++) {
        const idx = queue[i];
        indices[i] = idx;
        const x = idx % gw;
        const y = (idx - x) / gw;
        sumX += x;
        sumY += y;
        sumSc += scores[idx];
        const pi = ((y0 + y) * patchW + (x0 + x)) * 3;
        sumR += patch[pi];
        sumG += patch[pi + 1];
        sumB += patch[pi + 2];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }

      blobs.push({
        indices,
        area: tail,
        cx: sumX / tail,
        cy: sumY / tail,
        minX,
        maxX,
        minY,
        maxY,
        w: maxX - minX + 1,
        h: maxY - minY + 1,
        meanScore: sumSc / tail,
        meanRgb: [sumR / tail, sumG / tail, sumB / tail],
      });
    }
  }

  return blobs;
}

/**
 * Fills small internal white holes inside glossy domed pips (specular highlights)
 * WITHOUT filling large gaps between distinct circular pips in a ring like 8 or 10.
 */
function fillSmallSpecularHoles(
  mask: Uint8Array,
  gw: number,
  gh: number,
  maxHoleArea: number
): void {
  const n = gw * gh;
  const external = new Uint8Array(n);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;

  const pushExt = (idx: number) => {
    if (!mask[idx] && !external[idx]) {
      external[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < gw; x++) {
    pushExt(x);
    pushExt((gh - 1) * gw + x);
  }
  for (let y = 0; y < gh; y++) {
    pushExt(y * gw);
    pushExt(y * gw + (gw - 1));
  }

  while (head < tail) {
    const cur = queue[head++];
    const cx = cur % gw;
    const cy = (cur - cx) / gw;
    if (cx + 1 < gw) pushExt(cur + 1);
    if (cx > 0) pushExt(cur - 1);
    if (cy + 1 < gh) pushExt(cur + gw);
    if (cy > 0) pushExt(cur - gw);
  }

  const holeVis = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (mask[i] || external[i] || holeVis[i]) continue;
    let hHead = 0;
    let hTail = 0;
    queue[hTail++] = i;
    holeVis[i] = 1;

    while (hHead < hTail) {
      const cur = queue[hHead++];
      const cx = cur % gw;
      const cy = (cur - cx) / gw;
      if (cx + 1 < gw && !mask[cur + 1] && !external[cur + 1] && !holeVis[cur + 1]) {
        holeVis[cur + 1] = 1;
        queue[hTail++] = cur + 1;
      }
      if (cx > 0 && !mask[cur - 1] && !external[cur - 1] && !holeVis[cur - 1]) {
        holeVis[cur - 1] = 1;
        queue[hTail++] = cur - 1;
      }
      if (cy + 1 < gh && !mask[cur + gw] && !external[cur + gw] && !holeVis[cur + gw]) {
        holeVis[cur + gw] = 1;
        queue[hTail++] = cur + gw;
      }
      if (cy > 0 && !mask[cur - gw] && !external[cur - gw] && !holeVis[cur - gw]) {
        holeVis[cur - gw] = 1;
        queue[hTail++] = cur - gw;
      }
    }

    if (hTail <= maxHoleArea) {
      for (let k = 0; k < hTail; k++) {
        mask[queue[k]] = 1;
      }
    }
  }
}

/**
 * Splits a merged cluster of touching circular pips (e.g., yellow 6 chains or
 * orange 10 U-shaped rings) completely color-agnostically by:
 * 1) Finding interior peaks using Chamfer (3-4) distance transform on the blob mask,
 *    OR adaptive higher perceptual score threshold separating dome centers from pinched necks.
 * 2) Falling back to geometric chain estimation (major / minor) when a chain of circles
 *    is completely fused.
 */
function splitMergedBlob(
  blob: RawBlob,
  gw: number,
  gh: number,
  scores: Float32Array,
  patch: Float32Array,
  patchW: number,
  x0: number,
  y0: number,
  baseThresh: number,
  refSingleArea: number | null
): Array<{ x: number; y: number; area: number; radius: number; rgb: [number, number, number]; score: number }> {
  const major = Math.max(blob.w, blob.h);
  const minor = Math.max(1, Math.min(blob.w, blob.h));
  const aspect = major / minor;
  const fill = blob.area / Math.max(1, blob.w * blob.h);

  const isMerged =
    aspect >= 1.5 ||
    (fill < 0.5 && blob.area > 600) ||
    (refSingleArea !== null && blob.area > refSingleArea * 1.58) ||
    (refSingleArea === null && blob.area > 1050);

  if (!isMerged) {
    return [
      {
        x: x0 + blob.cx + 0.5,
        y: y0 + blob.cy + 0.5,
        area: blob.area,
        radius: Math.sqrt(blob.area / Math.PI),
        rgb: blob.meanRgb,
        score: blob.meanScore,
      },
    ];
  }

  // Strategy A: try raising the perceptual contrast threshold inside ONLY this merged blob.
  // Glossy metallic domes (yellow 6, orange 10) have distinctly weaker rims/necks where they touch!
  let bestParts: RawBlob[] | null = null;
  let bestScore = -1;

  for (const mult of [1.22, 1.4, 1.58, 1.78, 1.98, 2.2]) {
    const subT = baseThresh * mult;
    const subMask = new Uint8Array(gw * gh);
    let kept = 0;
    for (let i = 0; i < blob.indices.length; i++) {
      const idx = blob.indices[i];
      if (scores[idx] >= subT) {
        subMask[idx] = 1;
        kept++;
      }
    }
    if (kept < blob.area * 0.22) break;
    fillSmallSpecularHoles(subMask, gw, gh, 90);
    const parts = extractConnectedBlobs(
      subMask,
      gw,
      gh,
      scores,
      patch,
      patchW,
      x0,
      y0,
      60
    );
    if (parts.length >= 2) {
      // Check that the split parts look compact and well-balanced (not tiny dust)
      const okParts = parts.filter((p) => {
        const pmaj = Math.max(p.w, p.h);
        const pmin = Math.max(1, Math.min(p.w, p.h));
        return pmaj / pmin <= 1.7 && p.area >= 70 && p.area <= 1200;
      });
      // A partial split would discard any still-connected pair in the
      // middle of a row. Keep the entire blob for the distance transform.
      if (okParts.length === parts.length && okParts.length > bestScore) {
        bestScore = okParts.length;
        bestParts = okParts;
      }
    }
  }

  if (bestParts && bestParts.length >= 2) {
    // Recursively check if any resulting sub-blob is still a fused pair/chain
    const finalOut: Array<{
      x: number;
      y: number;
      area: number;
      radius: number;
      rgb: [number, number, number];
      score: number;
    }> = [];
    for (const part of bestParts) {
      const pmaj = Math.max(part.w, part.h);
      const pmin = Math.max(1, Math.min(part.w, part.h));
      if (pmaj / pmin >= 1.55 && pmin >= 10 && pmin <= 42) {
        const est = Math.max(2, Math.round(pmaj / pmin));
        for (let k = 0; k < est; k++) {
          const frac = (k + 0.5) / est;
          finalOut.push({
            x: x0 + (part.w >= part.h ? part.minX + frac * part.w : part.cx) + 0.5,
            y: y0 + (part.h > part.w ? part.minY + frac * part.h : part.cy) + 0.5,
            area: part.area / est,
            radius: Math.sqrt(part.area / est / Math.PI),
            rgb: part.meanRgb,
            score: part.meanScore,
          });
        }
      } else {
        finalOut.push({
          x: x0 + part.cx + 0.5,
          y: y0 + part.cy + 0.5,
          area: part.area,
          radius: Math.sqrt(part.area / Math.PI),
          rgb: part.meanRgb,
          score: part.meanScore,
        });
      }
    }
    return finalOut;
  }

  // Strategy B: Distance Transform peak estimation for completely fused chains / clusters
  const bw = blob.w + 2;
  const bh = blob.h + 2;
  const localMask = new Uint8Array(bw * bh);
  for (let i = 0; i < blob.indices.length; i++) {
    const idx = blob.indices[i];
    const x = idx % gw;
    const y = (idx - x) / gw;
    localMask[(y - blob.minY + 1) * bw + (x - blob.minX + 1)] = 1;
  }
  const dist = new Float32Array(bw * bh);
  const INF = 1e6;
  for (let i = 0; i < bw * bh; i++) dist[i] = localMask[i] ? INF : 0;
  // Forward pass (Chamfer 3-4)
  for (let y = 1; y < bh - 1; y++) {
    for (let x = 1; x < bw - 1; x++) {
      const i = y * bw + x;
      if (!localMask[i]) continue;
      let d = dist[i];
      d = Math.min(d, dist[i - 1] + 3);
      d = Math.min(d, dist[i - bw] + 3);
      d = Math.min(d, dist[i - bw - 1] + 4);
      d = Math.min(d, dist[i - bw + 1] + 4);
      dist[i] = d;
    }
  }
  // Backward pass
  for (let y = bh - 2; y >= 1; y--) {
    for (let x = bw - 2; x >= 1; x--) {
      const i = y * bw + x;
      if (!localMask[i]) continue;
      let d = dist[i];
      d = Math.min(d, dist[i + 1] + 3);
      d = Math.min(d, dist[i + bw] + 3);
      d = Math.min(d, dist[i + bw + 1] + 4);
      d = Math.min(d, dist[i + bw - 1] + 4);
      dist[i] = d;
    }
  }

  let maxDist = 0;
  for (let i = 0; i < bw * bh; i++) {
    if (dist[i] > maxDist && dist[i] < INF) maxDist = dist[i];
  }

  // Smooth distance slightly to suppress flat-plateau double peaks
  const smoothDist = new Float32Array(bw * bh);
  for (let y = 1; y < bh - 1; y++) {
    for (let x = 1; x < bw - 1; x++) {
      const i = y * bw + x;
      if (!localMask[i]) continue;
      smoothDist[i] =
        (dist[i] * 4 +
          dist[i - 1] +
          dist[i + 1] +
          dist[i - bw] +
          dist[i + bw]) /
        8;
    }
  }

  const minPeak = Math.max(15, maxDist * 0.52);
  const rawPeaks: Array<{ x: number; y: number; d: number }> = [];
  for (let y = 1; y < bh - 1; y++) {
    for (let x = 1; x < bw - 1; x++) {
      const i = y * bw + x;
      const val = smoothDist[i];
      if (val < minPeak) continue;
      if (
        val >= smoothDist[i - 1] &&
        val >= smoothDist[i + 1] &&
        val >= smoothDist[i - bw] &&
        val >= smoothDist[i + bw] &&
        val >= smoothDist[i - bw - 1] &&
        val >= smoothDist[i - bw + 1] &&
        val >= smoothDist[i + bw - 1] &&
        val >= smoothDist[i + bw + 1]
      ) {
        rawPeaks.push({ x, y, d: val });
      }
    }
  }
  rawPeaks.sort((a, b) => b.d - a.d);

  // Non-maximum suppression: pips must be separated by ~1.35 * estimated radius
  const minSep = Math.max(14, (maxDist / 3) * 1.35);
  const chosen: Array<{ x: number; y: number; d: number }> = [];
  for (const p of rawPeaks) {
    if (chosen.every((c) => Math.hypot(p.x - c.x, p.y - c.y) >= minSep)) {
      chosen.push(p);
    }
  }

  if (chosen.length >= 2) {
    return chosen.map((p) => ({
      x: x0 + blob.minX + (p.x - 1) + 0.5,
      y: y0 + blob.minY + (p.y - 1) + 0.5,
      area: blob.area / chosen.length,
      radius: Math.max(6, p.d / 3),
      rgb: blob.meanRgb,
      score: blob.meanScore,
    }));
  }

  // Strategy C: geometric chain fallback (e.g. solid horizontal/vertical bar of 2 or 3 fused pips)
  let estCount = 1;
  if (aspect >= 1.55 && minor >= 12 && minor <= 44) {
    estCount = Math.max(2, Math.round(major / minor));
  } else if (refSingleArea !== null && blob.area > refSingleArea * 1.58) {
    estCount = Math.max(2, Math.round(blob.area / refSingleArea));
  } else if (blob.area > 1050) {
    estCount = Math.max(2, Math.round(blob.area / 650));
  }

  const out: Array<{
    x: number;
    y: number;
    area: number;
    radius: number;
    rgb: [number, number, number];
    score: number;
  }> = [];
  for (let k = 0; k < estCount; k++) {
    const frac = (k + 0.5) / estCount;
    out.push({
      x: x0 + (blob.w >= blob.h ? blob.minX + frac * blob.w : blob.cx) + 0.5,
      y: y0 + (blob.h > blob.w ? blob.minY + frac * blob.h : blob.cy) + 0.5,
      area: blob.area / estCount,
      radius: Math.sqrt(blob.area / estCount / Math.PI),
      rgb: blob.meanRgb,
      score: blob.meanScore,
    });
  }
  return out;
}

// Each half has fewer than 12,000 samples. Histograms avoid sorting
// thousands of floating-point values four times per half on mobile.
function valueAtRank(histogram: Uint16Array, rank: number): number {
  for (let i = 0; i < histogram.length; i++) {
    rank -= histogram[i];
    if (rank < 0) return i;
  }
  return 255;
}

function analyzeHalf(
  patch: Float32Array,
  patchW: number,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  sensitivity: number
): HalfAnalysis {
  const gw = x1 - x0;
  const gh = y1 - y0;
  const countPx = gw * gh;

  // 1. Estimate ivory background RGB robustly from the brightest low-chroma pixels
  const lums = new Float32Array(countPx);
  const histogram = new Uint16Array(256);
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const pi = ((y0 + y) * patchW + (x0 + x)) * 3;
      const lum = luminance(patch[pi], patch[pi + 1], patch[pi + 2]);
      lums[y * gw + x] = lum;
      histogram[Math.floor(lum)]++;
    }
  }
  const brightCut = valueAtRank(histogram, Math.floor(countPx * 0.65));
  const red = new Uint16Array(256);
  const green = new Uint16Array(256);
  const blue = new Uint16Array(256);
  let brightCount = 0;
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      if (lums[y * gw + x] < brightCut) continue;
      const pi = ((y0 + y) * patchW + (x0 + x)) * 3;
      red[Math.round(patch[pi])]++;
      green[Math.round(patch[pi + 1])]++;
      blue[Math.round(patch[pi + 2])]++;
      brightCount++;
    }
  }
  const mid = brightCount >> 1;
  const bg: [number, number, number] = [
    valueAtRank(red, mid), valueAtRank(green, mid), valueAtRank(blue, mid),
  ];
  const bgLum = luminance(bg[0], bg[1], bg[2]);
  const bgSat = Math.max(bg[0], bg[1], bg[2]) - Math.min(bg[0], bg[1], bg[2]);

  // Adapt thresholds smoothly with local face brightness and sensitivity [0..1]
  const lumScale = clamp(bgLum / 185, 0.52, 1.25);
  const sensScale = clamp(1.22 - sensitivity * 0.44, 0.78, 1.22);
  const scoreThresh = 86 * lumScale * sensScale;
  const darkThresh = 60 * lumScale * sensScale;
  const satThresh = 58 * lumScale * sensScale;

  // 2. Color-agnostic perceptual pip contrast score
  const scores = new Float32Array(countPx);
  const mask = new Uint8Array(countPx);

  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const idx = y * gw + x;
      const pi = ((y0 + y) * patchW + (x0 + x)) * 3;
      const r = patch[pi];
      const g = patch[pi + 1];
      const b = patch[pi + 2];

      const dl = Math.max(0, bgLum - lums[idx]);
      const dr = r - bg[0];
      const dg = g - bg[1];
      const db = b - bg[2];
      const dist = Math.sqrt(dr * dr + dg * dg + db * db);
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      const dsat = Math.max(0, sat - bgSat);

      const sc = dl * 0.85 + dist * 0.55 + dsat * 0.9;
      scores[idx] = sc;

      if (sc > scoreThresh || dl > darkThresh || dsat > satThresh) {
        mask[idx] = 1;
      }
    }
  }

  // 3. Fill tiny internal specular highlight holes inside glossy domes
  fillSmallSpecularHoles(mask, gw, gh, 160);

  // 4. Connected components + border sliver / thin edge shadow rejection
  const rawBlobs = extractConnectedBlobs(
    mask,
    gw,
    gh,
    scores,
    patch,
    patchW,
    x0,
    y0,
    80
  ).filter((b) => {
    if (b.meanScore < scoreThresh * 0.82) return false;
    const minor = Math.min(b.w, b.h);
    const major = Math.max(b.w, b.h);
    if (minor < 11) return false;
    // Thin, curved border fragments have very little ink in their box.
    const touchesEdge =
      b.minX === 0 || b.maxX === gw - 1 || b.minY === 0 || b.maxY === gh - 1;
    if (
      touchesEdge &&
      (b.area < b.w * b.h * 0.25 || minor < 13 || (b.area < 500 && major / minor > 2.2) || b.area < 220)
    ) {
      return false;
    }
    return true;
  });

  // Reference single-pip area from compact unmerged circular blobs
  const singleAreas = rawBlobs
    .filter((b) => Math.max(b.w, b.h) / Math.max(1, Math.min(b.w, b.h)) < 1.5 && b.area <= 1050)
    .map((b) => b.area)
    .sort((a, b) => a - b);
  const refSingleArea =
    singleAreas.length > 0 ? singleAreas[singleAreas.length >> 1] : null;

  // 5. Split any merged chains / clusters (yellow 6, orange 10, touching 11/12)
  const blobs: PipBlob[] = [];
  const pipDots: Point[] = [];
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;

  for (const b of rawBlobs) {
    const splits = splitMergedBlob(
      b,
      gw,
      gh,
      scores,
      patch,
      patchW,
      x0,
      y0,
      scoreThresh,
      refSingleArea
    );
    for (const s of splits) {
      // A bevel or cast shadow can split into a row of false peaks. A real
      // pip must have room for its center inside the face after rectification.
      const edgeX = Math.min(s.x, patchW - s.x);
      const edgeY = Math.min(s.y, CANONICAL_PATCH_H - s.y);
      if (edgeX < 15 || edgeY < 15 || (edgeX < 18 && edgeY < 20 && s.score < bgLum * 0.9) || s.radius < 5) continue;
      blobs.push({
        x: s.x,
        y: s.y,
        radius: s.radius,
        area: s.area,
        rgb: s.rgb,
        score: s.score,
      });
      pipDots.push({ x: s.x, y: s.y });
      rSum += s.rgb[0];
      gSum += s.rgb[1];
      bSum += s.rgb[2];
    }
  }

  const count = blobs.length;
  const isCleanBlank = count === 0 && bgLum >= 95;
  let confidence = 0.94;
  if (count > 12) {
    confidence = 0.35;
  } else if (count === 0) {
    confidence = isCleanBlank ? 0.93 : 0.45;
  } else {
    const avgScore = blobs.reduce((acc, b) => acc + b.score, 0) / count;
    confidence = clamp(avgScore / 150, 0.55, 0.99);
  }

  const dominantColor =
    count > 0
      ? toHexColor([rSum / count, gSum / count, bSum / count])
      : undefined;

  return {
    count,
    blobs,
    pipDots,
    dominantColor,
    backgroundRgb: bg,
    backgroundLum: bgLum,
    isCleanBlank,
    confidence,
  };
}

function measureDividerStrength(
  patch: Float32Array,
  patchW: number,
  patchH: number
): number {
  const midX0 = Math.round(patchW * 0.47);
  const midX1 = Math.round(patchW * 0.53);
  const flankL0 = Math.round(patchW * 0.38);
  const flankL1 = Math.round(patchW * 0.44);
  const flankR0 = Math.round(patchW * 0.56);
  const flankR1 = Math.round(patchW * 0.62);
  const y0 = Math.round(patchH * 0.16);
  const y1 = Math.round(patchH * 0.84);

  let minBar = 255;
  for (let x = midX0; x < midX1; x++) {
    let sum = 0;
    let cnt = 0;
    for (let y = y0; y < y1; y++) {
      const pi = (y * patchW + x) * 3;
      sum += luminance(patch[pi], patch[pi + 1], patch[pi + 2]);
      cnt++;
    }
    const mean = sum / Math.max(1, cnt);
    if (mean < minBar) minBar = mean;
  }

  let flankSum = 0;
  let flankCnt = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = flankL0; x < flankL1; x++) {
      const pi = (y * patchW + x) * 3;
      flankSum += luminance(patch[pi], patch[pi + 1], patch[pi + 2]);
      flankCnt++;
    }
    for (let x = flankR0; x < flankR1; x++) {
      const pi = (y * patchW + x) * 3;
      flankSum += luminance(patch[pi], patch[pi + 1], patch[pi + 2]);
      flankCnt++;
    }
  }
  const flankMean = flankSum / Math.max(1, flankCnt);
  return clamp((flankMean - minBar) / 140, 0, 1);
}

/**
 * Extracts a canonical rectified patch for a candidate tile, counts color-agnostic
 * pips on both halves (0..12+), rejects edge slivers, splits touching glossy domes,
 * and maps detected pip centers back to image coordinates.
 */
export function analyzeTilePips(
  buf: PixelBuffer,
  cand: TileCandidate,
  config: Pick<VisionConfig, 'sensitivity'>
): TilePipAnalysis {
  const patch = extractCanonicalPatch(buf, cand, CANONICAL_PATCH_W, CANONICAL_PATCH_H);
  const dividerStrength = measureDividerStrength(
    patch,
    CANONICAL_PATCH_W,
    CANONICAL_PATCH_H
  );

  // Exclude outer border bevel (~7px) and center divider bar band (x in [108..132])
  const halfA = analyzeHalf(
    patch,
    CANONICAL_PATCH_W,
    7,
    108,
    7,
    113,
    config.sensitivity
  );
  const halfB = analyzeHalf(
    patch,
    CANONICAL_PATCH_W,
    132,
    233,
    7,
    113,
    config.sensitivity
  );

  const pipDotsA = halfA.pipDots.map((p) =>
    patchToImagePoint(cand, p.x, p.y, CANONICAL_PATCH_W, CANONICAL_PATCH_H)
  );
  const pipDotsB = halfB.pipDots.map((p) =>
    patchToImagePoint(cand, p.x, p.y, CANONICAL_PATCH_W, CANONICAL_PATCH_H)
  );

  const validRange = halfA.count <= 12 && halfB.count <= 12;
  const bothCleanBlank =
    halfA.count === 0 && halfB.count === 0 && halfA.isCleanBlank && halfB.isCleanBlank;
  const rawConf = 0.5 * (halfA.confidence + halfB.confidence);
  const confidence = clamp(rawConf + dividerStrength * 0.08, 0.1, 0.99);
  const isUncertain =
    !validRange ||
    confidence < 0.58 ||
    (halfA.count === 0 && halfB.count === 0 && !bothCleanBlank);

  return {
    sideA: halfA.count,
    sideB: halfB.count,
    confidence,
    isUncertain,
    pipDotsA,
    pipDotsB,
    dominantColorA: halfA.dominantColor,
    dominantColorB: halfB.dominantColor,
    dividerStrength,
    halfA,
    halfB,
  };
}
