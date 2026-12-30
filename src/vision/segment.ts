import {
  LightingWarning,
  PixelBuffer,
  Point,
  TileCandidate,
  VisionConfig,
} from './types';

export interface SegmentationResult {
  candidates: TileCandidate[];
  brightness: number;
  lightingWarning: LightingWarning;
}

const MAX_SEG_WIDTH = 400;
const MIN_SINGLE_ASPECT = 1.45;
const MAX_SINGLE_ASPECT = 2.85;
const MIN_FILL_RATIO = 0.68;

/**
 * Computes average frame brightness and lighting warnings using a fast stride.
 */
export function analyzeLighting(buf: PixelBuffer): {
  brightness: number;
  lightingWarning: LightingWarning;
} {
  const { data, width, height } = buf;
  const stepX = Math.max(1, Math.floor(width / 80));
  const stepY = Math.max(1, Math.floor(height / 45));

  let sumLum = 0;
  let clipped = 0;
  let count = 0;

  for (let y = 0; y < height; y += stepY) {
    const rowOff = y * width * 4;
    for (let x = 0; x < width; x += stepX) {
      const i = rowOff + x * 4;
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      sumLum += lum;
      if (lum >= 250) clipped++;
      count++;
    }
  }

  const brightness = count > 0 ? sumLum / count : 0;
  const clippedRatio = count > 0 ? clipped / count : 0;

  let lightingWarning: LightingWarning = 'none';
  if (brightness < 55) {
    lightingWarning = 'too-dark';
  } else if (brightness > 225) {
    lightingWarning = 'too-bright';
  } else if (clippedRatio > 0.12) {
    lightingWarning = 'glare';
  }

  return {
    brightness: Math.round(brightness * 10) / 10,
    lightingWarning,
  };
}

/**
 * Computes Otsu's threshold from a 256-bin luminance histogram.
 */
function computeOtsuThreshold(hist: Uint32Array, total: number): number {
  let sumAll = 0;
  for (let i = 0; i < 256; i++) sumAll += i * hist[i];

  let sumB = 0;
  let weightB = 0;
  let maxVar = -1;
  let bestThresh = 140;

  for (let t = 0; t < 256; t++) {
    weightB += hist[t];
    if (weightB === 0) continue;
    const weightF = total - weightB;
    if (weightF === 0) break;

    sumB += t * hist[t];
    const meanB = sumB / weightB;
    const meanF = (sumAll - sumB) / weightF;
    const diff = meanB - meanF;
    const betweenVar = weightB * weightF * diff * diff;

    if (betweenVar > maxVar) {
      maxVar = betweenVar;
      bestThresh = t;
    }
  }

  return bestThresh;
}

/**
 * Fast 3x3 binary dilation on a 0/1 Uint8Array mask.
 */
function dilate3x3(src: Uint8Array, w: number, h: number): Uint8Array {
  const dst = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = row + x;
      if (
        src[idx] |
        src[idx - 1] |
        src[idx + 1] |
        src[idx - w] |
        src[idx + w] |
        src[idx - w - 1] |
        src[idx - w + 1] |
        src[idx + w - 1] |
        src[idx + w + 1]
      ) {
        dst[idx] = 1;
      }
    }
  }
  return dst;
}

/**
 * Fast 3x3 binary erosion on a 0/1 Uint8Array mask.
 */
function erode3x3(src: Uint8Array, w: number, h: number): Uint8Array {
  const dst = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = row + x;
      if (
        src[idx] &
        src[idx - 1] &
        src[idx + 1] &
        src[idx - w] &
        src[idx + w] &
        src[idx - w - 1] &
        src[idx - w + 1] &
        src[idx + w - 1] &
        src[idx + w + 1]
      ) {
        dst[idx] = 1;
      }
    }
  }
  return dst;
}

/**
 * Fills all interior holes (e.g., colored or black pips and center spinner pins)
 * by flood-filling exterior background from the image borders.
 */
function fillHoles(mask: Uint8Array, w: number, h: number): Uint8Array {
  const total = w * h;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const pushIfBg = (idx: number) => {
    if (mask[idx] === 0 && visited[idx] === 0) {
      visited[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < w; x++) {
    pushIfBg(x);
    pushIfBg((h - 1) * w + x);
  }
  for (let y = 1; y < h - 1; y++) {
    pushIfBg(y * w);
    pushIfBg(y * w + (w - 1));
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % w;
    const y = (idx - x) / w;

    if (x > 0) pushIfBg(idx - 1);
    if (x < w - 1) pushIfBg(idx + 1);
    if (y > 0) pushIfBg(idx - w);
    if (y < h - 1) pushIfBg(idx + w);
  }

  const out = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    out[i] = visited[i] === 1 ? 0 : 1;
  }
  return out;
}

interface RawBoxStats {
  center: Point;
  width: number;
  height: number;
  angle: number;
  ux: number;
  uy: number;
  vx: number;
  vy: number;
  uMin: number;
  uMax: number;
  vMin: number;
  vMax: number;
  fillRatio: number;
  area: number;
}

/**
 * Computes PCA oriented bounding box from a list of pixel indices.
 */
function computeOBB(
  pixels: Int32Array | number[],
  count: number,
  w: number
): RawBoxStats {
  let sumX = 0;
  let sumY = 0;
  let sumXX = 0;
  let sumYY = 0;
  let sumXY = 0;

  for (let i = 0; i < count; i++) {
    const idx = pixels[i];
    const x = idx % w;
    const y = (idx - x) / w;
    sumX += x;
    sumY += y;
    sumXX += x * x;
    sumYY += y * y;
    sumXY += x * y;
  }

  const mx = sumX / count;
  const my = sumY / count;
  const cxx = sumXX / count - mx * mx;
  const cyy = sumYY / count - my * my;
  const cxy = sumXY / count - mx * my;

  let theta = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
  let ux = Math.cos(theta);
  let uy = Math.sin(theta);
  let vx = -uy;
  let vy = ux;

  let uMin = Infinity;
  let uMax = -Infinity;
  let vMin = Infinity;
  let vMax = -Infinity;

  for (let i = 0; i < count; i++) {
    const idx = pixels[i];
    const dx = (idx % w) - mx;
    const dy = Math.floor(idx / w) - my;
    const u = dx * ux + dy * uy;
    const v = dx * vx + dy * vy;
    if (u < uMin) uMin = u;
    if (u > uMax) uMax = u;
    if (v < vMin) vMin = v;
    if (v > vMax) vMax = v;
  }

  let width = uMax - uMin + 1;
  let height = vMax - vMin + 1;

  // Enforce major axis >= minor axis
  if (height > width) {
    const tmpU = ux;
    const tmpV = uy;
    ux = vx;
    uy = vy;
    vx = -tmpU;
    vy = -tmpV;

    const oldUMin = uMin;
    const oldUMax = uMax;
    uMin = vMin;
    uMax = vMax;
    vMin = -oldUMax;
    vMax = -oldUMin;

    width = uMax - uMin + 1;
    height = vMax - vMin + 1;
    theta = Math.atan2(uy, ux);
  }

  // Normalize major axis direction so angle stays in [-pi/2, pi/2]
  if (ux < 0 || (Math.abs(ux) < 1e-4 && uy < 0)) {
    ux = -ux;
    uy = -uy;
    vx = -vx;
    vy = -vy;

    const oldUMin = uMin;
    uMin = -uMax;
    uMax = -oldUMin;
    const oldVMin = vMin;
    vMin = -vMax;
    vMax = -oldVMin;
    theta = Math.atan2(uy, ux);
  }

  const uMid = 0.5 * (uMin + uMax);
  const vMid = 0.5 * (vMin + vMax);
  const center: Point = {
    x: mx + uMid * ux + vMid * vx,
    y: my + uMid * uy + vMid * vy,
  };

  const boxArea = Math.max(1, width * height);
  const fillRatio = count / boxArea;

  return {
    center,
    width,
    height,
    angle: theta,
    ux,
    uy,
    vx,
    vy,
    uMin,
    uMax,
    vMin,
    vMax,
    fillRatio,
    area: count,
  };
}

function statsToCandidate(
  stats: RawBoxStats,
  scaleX: number,
  scaleY: number,
  frameArea: number
): TileCandidate {
  const hw = stats.width * 0.5;
  const hh = stats.height * 0.5;
  const { center, ux, uy, vx, vy } = stats;

  // Ordered [TL, TR, BR, BL] in canonical frame
  const rawCorners: [Point, Point, Point, Point] = [
    { x: center.x - ux * hw - vx * hh, y: center.y - uy * hw - vy * hh },
    { x: center.x + ux * hw - vx * hh, y: center.y + uy * hw - vy * hh },
    { x: center.x + ux * hw + vx * hh, y: center.y + uy * hw + vy * hh },
    { x: center.x - ux * hw + vx * hh, y: center.y - uy * hw + vy * hh },
  ];

  const corners: [Point, Point, Point, Point] = [
    { x: rawCorners[0].x * scaleX, y: rawCorners[0].y * scaleY },
    { x: rawCorners[1].x * scaleX, y: rawCorners[1].y * scaleY },
    { x: rawCorners[2].x * scaleX, y: rawCorners[2].y * scaleY },
    { x: rawCorners[3].x * scaleX, y: rawCorners[3].y * scaleY },
  ];

  const dxW = corners[1].x - corners[0].x;
  const dyW = corners[1].y - corners[0].y;
  const dxH = corners[3].x - corners[0].x;
  const dyH = corners[3].y - corners[0].y;

  const fullW = Math.hypot(dxW, dyW);
  const fullH = Math.hypot(dxH, dyH);
  const fullAngle = Math.atan2(dyW, dxW);

  return {
    center: { x: center.x * scaleX, y: center.y * scaleY },
    width: fullW,
    height: fullH,
    angle: fullAngle,
    corners,
    fillRatio: Math.min(1, stats.fillRatio),
    areaRatio: (stats.area * scaleX * scaleY) / frameArea,
  };
}

function isValidSingleStats(
  stats: RawBoxStats,
  minAreaSeg: number,
  maxAreaSeg: number
): boolean {
  if (stats.area < minAreaSeg || stats.area > maxAreaSeg) return false;
  if (stats.height < 10 || stats.width < 18) return false;
  const aspect = stats.width / stats.height;
  if (aspect < MIN_SINGLE_ASPECT || aspect > MAX_SINGLE_ASPECT) return false;
  if (stats.fillRatio < MIN_FILL_RATIO) return false;
  return true;
}

/**
 * Attempts to split a merged two-tile component along a central seam valley
 * (either minimum luminance or narrowest mask cross-section).
 */
function trySplitMergedComponent(
  pixels: number[],
  stats: RawBoxStats,
  axis: 'u' | 'v',
  lum: Float32Array,
  rawMask: Uint8Array,
  w: number,
  minAreaSeg: number,
  maxAreaSeg: number
): [RawBoxStats, RawBoxStats] | null {
  const span = axis === 'u' ? stats.width : stats.height;
  // Use ~1px bins so narrow 1–2px dark seams between touching tiles stand out sharply
  // rather than being averaged with adjacent ivory edges (which would favor wide pip columns).
  const bins = Math.max(16, Math.min(256, Math.round(span)));
  const binLumSum = new Float32Array(bins);
  const binMaskCount = new Float32Array(bins);
  const binTotal = new Float32Array(bins);

  const ax = axis === 'u' ? stats.ux : stats.vx;
  const ay = axis === 'u' ? stats.uy : stats.vy;
  const tMin = axis === 'u' ? stats.uMin : stats.vMin;
  const tMax = axis === 'u' ? stats.uMax : stats.vMax;
  const tRange = Math.max(1e-3, tMax - tMin);

  for (let i = 0; i < pixels.length; i++) {
    const idx = pixels[i];
    const x = idx % w;
    const y = (idx - x) / w;
    const t = (x - stats.center.x) * ax + (y - stats.center.y) * ay + 0.5 * (tMin + tMax);
    const b = Math.max(0, Math.min(bins - 1, Math.floor(((t - tMin) / tRange) * bins)));
    binLumSum[b] += lum[idx];
    binMaskCount[b] += rawMask[idx];
    binTotal[b] += 1;
  }

  // Search only near the middle band [35%, 65%]
  const lo = Math.floor(bins * 0.35);
  const hi = Math.ceil(bins * 0.65);
  let bestBin = Math.floor(bins * 0.5);
  let bestScore = Infinity;

  for (let b = lo; b <= hi; b++) {
    const total = Math.max(1, binTotal[b]);
    const avgLum = binLumSum[b] / total;
    const fillFrac = binMaskCount[b] / total;
    // Penalize distance from center gently in normalized units so the algorithm stays scale-invariant
    const centerDist = Math.abs(b / bins - 0.5) * 140;
    const seamScore = avgLum * 0.55 + fillFrac * 340 + centerDist;
    if (seamScore < bestScore) {
      bestScore = seamScore;
      bestBin = b;
    }
  }

  // A uniform square may be just one blank half, not two dominoes.
  // Only cut where the original mask actually has a gap.
  if (binTotal[bestBin] > 0 && binMaskCount[bestBin] > binTotal[bestBin] * 0.85) {
    return null;
  }

  const splitT = tMin + ((bestBin + 0.5) / bins) * tRange;
  const left: number[] = [];
  const right: number[] = [];

  for (let i = 0; i < pixels.length; i++) {
    const idx = pixels[i];
    const x = idx % w;
    const y = (idx - x) / w;
    const t = (x - stats.center.x) * ax + (y - stats.center.y) * ay + 0.5 * (tMin + tMax);
    if (t < splitT) {
      left.push(idx);
    } else {
      right.push(idx);
    }
  }

  if (left.length < minAreaSeg * 0.8 || right.length < minAreaSeg * 0.8) {
    return null;
  }

  const leftStats = computeOBB(left, left.length, w);
  const rightStats = computeOBB(right, right.length, w);

  if (
    isValidSingleStats(leftStats, minAreaSeg, maxAreaSeg) &&
    isValidSingleStats(rightStats, minAreaSeg, maxAreaSeg)
  ) {
    return [leftStats, rightStats];
  }

  return null;
}

/**
 * Segments bright ivory domino tiles from arbitrary backgrounds (walnut wood,
 * green felt, dark stone, slate, patterned cloth). Uses luminance + local adaptive
 * thresholding + low-saturation tile-body mask, morphological closing, and flood-fill
 * hole filling so dense 12|12 pip layouts stay a single solid component.
 */
export function segmentTiles(
  buf: PixelBuffer,
  config: VisionConfig
): SegmentationResult {
  const { brightness, lightingWarning } = analyzeLighting(buf);

  const srcW = buf.width;
  const srcH = buf.height;
  const srcData = buf.data;

  // Downscale for rapid segmentation while preserving clean tile seams
  const segScale = srcW > MAX_SEG_WIDTH ? MAX_SEG_WIDTH / srcW : 1;
  const w = Math.max(32, Math.round(srcW * segScale));
  const h = Math.max(32, Math.round(srcH * segScale));
  const scaleX = srcW / w;
  const scaleY = srcH / h;
  const total = w * h;

  const lum = new Float32Array(total);
  const sat = new Float32Array(total);
  const hist = new Uint32Array(256);

  // Integral image for fast O(1) local mean computation
  const stride = w + 1;
  const integral = new Float64Array(stride * (h + 1));

  for (let y = 0; y < h; y++) {
    const sy = Math.min(srcH - 1, Math.floor(y * scaleY));
    const srcRow = sy * srcW * 4;
    const rowOff = y * w;
    let rowSum = 0;
    const intRow = (y + 1) * stride;
    const prevIntRow = y * stride;

    for (let x = 0; x < w; x++) {
      const sx = Math.min(srcW - 1, Math.floor(x * scaleX));
      const si = srcRow + sx * 4;
      const r = srcData[si];
      const g = srcData[si + 1];
      const b = srcData[si + 2];

      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      const mx = r > g ? (r > b ? r : b) : g > b ? g : b;
      const mn = r < g ? (r < b ? r : b) : g < b ? g : b;
      const s = mx > 12 ? (mx - mn) / mx : 0;

      const idx = rowOff + x;
      lum[idx] = l;
      sat[idx] = s;
      const bin = l < 0 ? 0 : l > 255 ? 255 : Math.round(l);
      hist[bin]++;

      rowSum += l;
      integral[intRow + x + 1] = integral[prevIntRow + x + 1] + rowSum;
    }
  }

  const otsu = computeOtsuThreshold(hist, total);
  // Estimate median (p50) and robust bright peak (p98) luminance so scenes where
  // bright tiles cover <15% of the frame or sit on light cloth are segmented cleanly.
  let cum = 0;
  let p50 = 90;
  let p98 = 225;
  let got50 = false;
  const target50 = total * 0.5;
  const target98 = total * 0.98;
  for (let i = 0; i < 256; i++) {
    cum += hist[i];
    if (!got50 && cum >= target50) {
      p50 = i;
      got50 = true;
    }
    if (cum >= target98) {
      p98 = i;
      break;
    }
  }

  const sens = Math.max(0, Math.min(1, config.sensitivity));
  const sceneContrast = p98 - p50;
  const globalLow =
    sceneContrast < 30
      ? Math.min(245, p50 + 32)
      : Math.max(
          72,
          Math.min(212, Math.max(otsu + 4 - sens * 10, p98 - 68 - sens * 16))
        );
  const satMax = 0.30 + sens * 0.10;
  const localWinRadius = Math.max(12, Math.round(w * 0.08));
  const localBias = 20 - sens * 8;

  const rawMask = new Uint8Array(total);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - localWinRadius);
    const y1 = Math.min(h - 1, y + localWinRadius);
    const rowOff = y * w;
    const intY0 = y0 * stride;
    const intY1 = (y1 + 1) * stride;

    for (let x = 0; x < w; x++) {
      const idx = rowOff + x;
      const s = sat[idx];
      if (s > satMax + 0.08) continue;

      const l = lum[idx];
      const x0 = Math.max(0, x - localWinRadius);
      const x1 = Math.min(w - 1, x + localWinRadius);
      const boxSum =
        integral[intY1 + x1 + 1] -
        integral[intY0 + x1 + 1] -
        integral[intY1 + x0] +
        integral[intY0 + x0];
      const boxArea = (x1 - x0 + 1) * (y1 - y0 + 1);
      const localMean = boxSum / boxArea;

      const passGlobal = l >= globalLow && s <= satMax;
      const passLocal = l >= localMean + localBias && l >= Math.max(60, globalLow - 28) && s <= satMax + 0.05;

      if (passGlobal || passLocal) {
        rawMask[idx] = 1;
      }
    }
  }

  // Close gaps up to four pixels so an edge-to-edge divider does not turn
  // a double blank into two separate squares. Keep rawMask for seam checks.
  const expanded = dilate3x3(dilate3x3(rawMask, w, h), w, h);
  const filled = fillHoles(expanded, w, h);
  const closed = erode3x3(erode3x3(filled, w, h), w, h);

  const visited = new Uint8Array(total);
  const stack = new Int32Array(total);
  const minAreaSeg = Math.max(80, total * config.minTileAreaRatio);
  const maxAreaSeg = total * config.maxTileAreaRatio;
  const frameArea = srcW * srcH;

  const candidates: TileCandidate[] = [];

  for (let start = 0; start < total; start++) {
    if (closed[start] === 0 || visited[start] === 1) continue;

    let top = 0;
    stack[top++] = start;
    visited[start] = 1;
    const pixels: number[] = [];

    while (top > 0) {
      const idx = stack[--top];
      pixels.push(idx);
      const x = idx % w;
      const y = (idx - x) / w;

      if (x > 0 && closed[idx - 1] === 1 && visited[idx - 1] === 0) {
        visited[idx - 1] = 1;
        stack[top++] = idx - 1;
      }
      if (x < w - 1 && closed[idx + 1] === 1 && visited[idx + 1] === 0) {
        visited[idx + 1] = 1;
        stack[top++] = idx + 1;
      }
      if (y > 0 && closed[idx - w] === 1 && visited[idx - w] === 0) {
        visited[idx - w] = 1;
        stack[top++] = idx - w;
      }
      if (y < h - 1 && closed[idx + w] === 1 && visited[idx + w] === 0) {
        visited[idx + w] = 1;
        stack[top++] = idx + w;
      }
    }

    if (pixels.length < minAreaSeg * 0.75) continue;

    const stats = computeOBB(pixels, pixels.length, w);
    const aspect = stats.width / Math.max(1, stats.height);

    // Direct valid single domino
    if (isValidSingleStats(stats, minAreaSeg, maxAreaSeg)) {
      candidates.push(statsToCandidate(stats, scaleX, scaleY, frameArea));
      continue;
    }

    // Heuristic split 1: two tiles touching end-to-end (aspect > 3.1)
    if (aspect > 3.1 && aspect <= 5.4 && stats.area >= minAreaSeg * 1.65) {
      const split = trySplitMergedComponent(
        pixels,
        stats,
        'u',
        lum,
        rawMask,
        w,
        minAreaSeg,
        maxAreaSeg
      );
      if (split) {
        candidates.push(statsToCandidate(split[0], scaleX, scaleY, frameArea));
        candidates.push(statsToCandidate(split[1], scaleX, scaleY, frameArea));
        continue;
      }
    }

    // Heuristic split 2: two tiles touching side-by-side (~square shape, double area)
    if (aspect < 1.38 && stats.area >= minAreaSeg * 1.65 && stats.fillRatio >= 0.65) {
      const splitV = trySplitMergedComponent(
        pixels,
        stats,
        'v',
        lum,
        rawMask,
        w,
        minAreaSeg,
        maxAreaSeg
      );
      if (splitV) {
        candidates.push(statsToCandidate(splitV[0], scaleX, scaleY, frameArea));
        candidates.push(statsToCandidate(splitV[1], scaleX, scaleY, frameArea));
        continue;
      }
      const splitU = trySplitMergedComponent(
        pixels,
        stats,
        'u',
        lum,
        rawMask,
        w,
        minAreaSeg,
        maxAreaSeg
      );
      if (splitU) {
        candidates.push(statsToCandidate(splitU[0], scaleX, scaleY, frameArea));
        candidates.push(statsToCandidate(splitU[1], scaleX, scaleY, frameArea));
        continue;
      }
    }
  }

  return { candidates, brightness, lightingWarning };
}
