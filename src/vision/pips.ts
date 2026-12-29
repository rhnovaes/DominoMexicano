import {
  PipBlob,
  PixelBuffer,
  Point,
  TileCandidate,
  VisionConfig,
} from './types';

export const CANONICAL_PATCH_W = 160;
export const CANONICAL_PATCH_H = 80;

interface HalfROI {
  x0: number;
  x1: number; // inclusive
  y0: number;
  y1: number; // inclusive
}

// Excludes ~7px outer border bevel and center band x in [73..86] (divider groove + brass spinner pin)
const HALF_A_ROI: HalfROI = { x0: 7, x1: 72, y0: 7, y1: 72 };
const HALF_B_ROI: HalfROI = { x0: 87, x1: 152, y0: 7, y1: 72 };

export interface HalfAnalysis {
  count: number;
  blobs: PipBlob[];
  dots: Point[];
  confidence: number;
  isUncertain: boolean;
  dominantColor?: string;
}

export interface TilePipAnalysis {
  sideA: number;
  sideB: number;
  pipDotsA: Point[];
  pipDotsB: Point[];
  blobsA: PipBlob[];
  blobsB: PipBlob[];
  confidence: number;
  isUncertain: boolean;
  dominantColorA?: string;
  dominantColorB?: string;
  dividerStrength: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : 0.5 * (sorted[mid - 1] + sorted[mid]);
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Maps normalized canonical patch coordinates (u, v in [0, 1]) back to image space
 * using bilinear interpolation across the candidate's ordered corners [TL, TR, BR, BL].
 */
export function patchToImagePoint(
  px: number,
  py: number,
  corners: [Point, Point, Point, Point]
): Point {
  const u = (px + 0.5) / CANONICAL_PATCH_W;
  const v = (py + 0.5) / CANONICAL_PATCH_H;
  const [tl, tr, br, bl] = corners;

  const tx = tl.x + u * (tr.x - tl.x);
  const ty = tl.y + u * (tr.y - tl.y);
  const bx = bl.x + u * (br.x - bl.x);
  const by = bl.y + u * (br.y - bl.y);

  return {
    x: tx + v * (bx - tx),
    y: ty + v * (by - ty),
  };
}

/**
 * Samples a candidate tile from the source PixelBuffer into a canonical 160x80 RGBA
 * buffer using bilinear interpolation.
 */
export function extractCanonicalPatch(
  buf: PixelBuffer,
  corners: [Point, Point, Point, Point]
): Uint8ClampedArray {
  const patch = new Uint8ClampedArray(CANONICAL_PATCH_W * CANONICAL_PATCH_H * 4);
  const { data, width, height } = buf;
  const [tl, tr, br, bl] = corners;
  const maxX = width - 1;
  const maxY = height - 1;

  for (let py = 0; py < CANONICAL_PATCH_H; py++) {
    const v = (py + 0.5) / CANONICAL_PATCH_H;
    const lx = tl.x + v * (bl.x - tl.x);
    const ly = tl.y + v * (bl.y - tl.y);
    const rx = tr.x + v * (br.x - tr.x);
    const ry = tr.y + v * (br.y - tr.y);
    const dx = (rx - lx) / CANONICAL_PATCH_W;
    const dy = (ry - ly) / CANONICAL_PATCH_W;
    let sx = lx + 0.5 * dx;
    let sy = ly + 0.5 * dy;

    const rowOut = py * CANONICAL_PATCH_W * 4;

    for (let px = 0; px < CANONICAL_PATCH_W; px++) {
      const cx = sx < 0 ? 0 : sx > maxX ? maxX : sx;
      const cy = sy < 0 ? 0 : sy > maxY ? maxY : sy;
      const x0 = cx | 0;
      const y0 = cy | 0;
      const x1 = x0 < maxX ? x0 + 1 : maxX;
      const y1 = y0 < maxY ? y0 + 1 : maxY;
      const fx = cx - x0;
      const fy = cy - y0;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const i00 = (y0 * width + x0) * 4;
      const i10 = (y0 * width + x1) * 4;
      const i01 = (y1 * width + x0) * 4;
      const i11 = (y1 * width + x1) * 4;

      const oi = rowOut + px * 4;
      patch[oi] = data[i00] * w00 + data[i10] * w10 + data[i01] * w01 + data[i11] * w11;
      patch[oi + 1] =
        data[i00 + 1] * w00 + data[i10 + 1] * w10 + data[i01 + 1] * w01 + data[i11 + 1] * w11;
      patch[oi + 2] =
        data[i00 + 2] * w00 + data[i10 + 2] * w10 + data[i01 + 2] * w01 + data[i11 + 2] * w11;
      patch[oi + 3] = 255;

      sx += dx;
      sy += dy;
    }
  }

  return patch;
}

interface RawBlob {
  area: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  sumX: number;
  sumY: number;
  sumXX: number;
  sumYY: number;
  sumXY: number;
  sumR: number;
  sumG: number;
  sumB: number;
  sumScore: number;
}

/**
 * Estimates whether the center band x in [77..83] contains a darker divider groove
 * or spinner pin compared to adjacent ivory bands. Returns strength in [0, 1].
 */
function measureDividerStrength(patch: Uint8ClampedArray): number {
  let centerSum = 0;
  let centerCount = 0;
  let sideSum = 0;
  let sideCount = 0;

  for (let y = 12; y < CANONICAL_PATCH_H - 12; y += 2) {
    const row = y * CANONICAL_PATCH_W * 4;
    for (let x = 78; x <= 81; x++) {
      const i = row + x * 4;
      centerSum += 0.299 * patch[i] + 0.587 * patch[i + 1] + 0.114 * patch[i + 2];
      centerCount++;
    }
    for (const x of [68, 69, 90, 91]) {
      const i = row + x * 4;
      sideSum += 0.299 * patch[i] + 0.587 * patch[i + 1] + 0.114 * patch[i + 2];
      sideCount++;
    }
  }

  if (centerCount === 0 || sideCount === 0) return 0;
  const diff = sideSum / sideCount - centerSum / centerCount;
  return clamp(diff / 55, 0, 1);
}

/**
 * Counts pips inside a single half ROI of the canonical patch.
 * Combines RGB Euclidean distance, chroma/saturation boost (critical for pale
 * yellow 6s), and luminance drop (critical for navy/black pips).
 */
function analyzeHalf(
  patch: Uint8ClampedArray,
  roi: HalfROI,
  corners: [Point, Point, Point, Point],
  sensitivity: number
): HalfAnalysis {
  const rw = roi.x1 - roi.x0 + 1;
  const rh = roi.y1 - roi.y0 + 1;
  const total = rw * rh;

  const rArr = new Float32Array(total);
  const gArr = new Float32Array(total);
  const bArr = new Float32Array(total);
  const lumArr = new Float32Array(total);
  const chromaArr = new Float32Array(total);
  const satArr = new Float32Array(total);
  const sortedLum: number[] = new Array(total);

  let k = 0;
  let lumSum = 0;
  let lumSqSum = 0;

  for (let ly = 0; ly < rh; ly++) {
    const py = roi.y0 + ly;
    const row = py * CANONICAL_PATCH_W * 4;
    for (let lx = 0; lx < rw; lx++) {
      const px = roi.x0 + lx;
      const i = row + px * 4;
      const r = patch[i];
      const g = patch[i + 1];
      const b = patch[i + 2];

      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const mx = r > g ? (r > b ? r : b) : g > b ? g : b;
      const mn = r < g ? (r < b ? r : b) : g < b ? g : b;
      const chroma = mx - mn;
      const sat = mx > 10 ? chroma / mx : 0;

      rArr[k] = r;
      gArr[k] = g;
      bArr[k] = b;
      lumArr[k] = lum;
      chromaArr[k] = chroma;
      satArr[k] = sat;
      sortedLum[k] = lum;

      lumSum += lum;
      lumSqSum += lum * lum;
      k++;
    }
  }

  sortedLum.sort((a, b) => a - b);
  const p55 = sortedLum[Math.floor(total * 0.55)];
  const p92 = sortedLum[Math.floor(total * 0.92)];

  // Gather likely ivory background pixels (bright enough to exclude dense 12-pip ink,
  // below clipped specular glare) and pick lowest-chroma subset to prevent yellow pip bias.
  const bgIndices: number[] = [];
  for (let i = 0; i < total; i++) {
    if (lumArr[i] >= p55 && lumArr[i] <= p92) {
      bgIndices.push(i);
    }
  }

  let bgR: number;
  let bgG: number;
  let bgB: number;

  if (bgIndices.length >= 24) {
    bgIndices.sort((a, b) => chromaArr[a] - chromaArr[b]);
    const take = Math.max(12, Math.floor(bgIndices.length * 0.6));
    const rs: number[] = new Array(take);
    const gs: number[] = new Array(take);
    const bs: number[] = new Array(take);
    for (let i = 0; i < take; i++) {
      const idx = bgIndices[i];
      rs[i] = rArr[idx];
      gs[i] = gArr[idx];
      bs[i] = bArr[idx];
    }
    bgR = median(rs);
    bgG = median(gs);
    bgB = median(bs);
  } else {
    const q75 = Math.floor(total * 0.75);
    bgR = sortedLum[q75];
    bgG = sortedLum[q75];
    bgB = sortedLum[q75];
  }

  const bgLum = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;
  const bgMx = Math.max(bgR, bgG, bgB);
  const bgMn = Math.min(bgR, bgG, bgB);
  const bgChroma = bgMx - bgMn;
  const bgSat = bgMx > 10 ? bgChroma / bgMx : 0;

  const sens = clamp(sensitivity, 0, 1);
  const baseThresh = 95 - sens * 50; // 0.5 -> 70
  const contrastScale = clamp(bgLum / 220, 0.58, 1.08);
  const threshold = Math.max(36, baseThresh * contrastScale);

  const scoreArr = new Float32Array(total);
  const mask = new Uint8Array(total);
  let glarePixels = 0;

  for (let i = 0; i < total; i++) {
    const r = rArr[i];
    const g = gArr[i];
    const b = bArr[i];
    const lum = lumArr[i];
    const chroma = chromaArr[i];
    const sat = satArr[i];

    const dr = r - bgR;
    const dg = g - bgG;
    const db = b - bgB;
    const rgbDist = Math.sqrt(dr * dr + dg * dg + db * db);
    const lumDrop = bgLum > lum ? bgLum - lum : 0;
    const chromaDiff = chroma > bgChroma ? chroma - bgChroma : 0;
    const satDiff = sat > bgSat ? sat - bgSat : 0;

    // Specular sheen/glare highlight: brighter than ivory with low chroma difference.
    // Only extreme blown-out highlights count toward glare uncertainty.
    if (lum > bgLum + 10 && chromaDiff < 18) {
      if (lum >= 252 || lum > bgLum + 32) {
        glarePixels++;
      }
      scoreArr[i] = 0;
      continue;
    }
    if (lum >= 253 && chroma < 16) {
      glarePixels++;
    }

    const s = 0.5 * rgbDist + 0.65 * chromaDiff + 0.45 * lumDrop + 45 * satDiff;
    scoreArr[i] = s;
    if (s >= threshold) {
      mask[i] = 1;
    }
  }

  // 8-connected components on pip mask
  const visited = new Uint8Array(total);
  const stack = new Int32Array(total);
  const rawBlobs: RawBlob[] = [];

  for (let start = 0; start < total; start++) {
    if (mask[start] === 0 || visited[start] === 1) continue;

    let top = 0;
    stack[top++] = start;
    visited[start] = 1;

    let area = 0;
    let minX = rw;
    let maxX = 0;
    let minY = rh;
    let maxY = 0;
    let sumX = 0;
    let sumY = 0;
    let sumXX = 0;
    let sumYY = 0;
    let sumXY = 0;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let sumScore = 0;

    while (top > 0) {
      const idx = stack[--top];
      const lx = idx % rw;
      const ly = (idx - lx) / rw;

      area++;
      if (lx < minX) minX = lx;
      if (lx > maxX) maxX = lx;
      if (ly < minY) minY = ly;
      if (ly > maxY) maxY = ly;

      sumX += lx;
      sumY += ly;
      sumXX += lx * lx;
      sumYY += ly * ly;
      sumXY += lx * ly;
      sumR += rArr[idx];
      sumG += gArr[idx];
      sumB += bArr[idx];
      sumScore += scoreArr[idx];

      // 8-connected neighbors
      for (let dy = -1; dy <= 1; dy++) {
        const ny = ly + dy;
        if (ny < 0 || ny >= rh) continue;
        const nRow = ny * rw;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = lx + dx;
          if (nx < 0 || nx >= rw) continue;
          const nIdx = nRow + nx;
          if (mask[nIdx] === 1 && visited[nIdx] === 0) {
            visited[nIdx] = 1;
            stack[top++] = nIdx;
          }
        }
      }
    }

    // Filter obvious noise and huge background/shadow artifacts
    if (area < 10 || area > 520) continue;

    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    const aspect = Math.max(bw, bh) / Math.max(1, Math.min(bw, bh));
    const fillRatio = area / Math.max(1, bw * bh);
    const touchesEdge = minX === 0 || maxX === rw - 1 || minY === 0 || maxY === rh - 1;

    // Reject thin border/shadow slivers & divider leaks
    if (touchesEdge && (aspect > 2.4 || Math.max(bw, bh) > 30)) continue;
    if (aspect > 3.6 && fillRatio < 0.55) continue;
    if (fillRatio < 0.32) continue;

    rawBlobs.push({
      area,
      minX,
      maxX,
      minY,
      maxY,
      sumX,
      sumY,
      sumXX,
      sumYY,
      sumXY,
      sumR,
      sumG,
      sumB,
      sumScore,
    });
  }

  // Estimate expected single-pip area from well-shaped compact blobs
  const singleAreas: number[] = [];
  for (let i = 0; i < rawBlobs.length; i++) {
    const b = rawBlobs[i];
    const bw = b.maxX - b.minX + 1;
    const bh = b.maxY - b.minY + 1;
    const aspect = Math.max(bw, bh) / Math.max(1, Math.min(bw, bh));
    const fill = b.area / Math.max(1, bw * bh);
    if (b.area >= 14 && b.area <= 185 && aspect <= 1.85 && fill >= 0.44) {
      singleAreas.push(b.area);
    }
  }
  const refArea = singleAreas.length > 0 ? median(singleAreas) : 88;

  // Build final pip list, splitting merged oversized blobs along their major PCA axis
  const blobs: PipBlob[] = [];
  const dots: Point[] = [];
  let totR = 0;
  let totG = 0;
  let totB = 0;
  let totPx = 0;
  let scoreQualitySum = 0;

  for (let i = 0; i < rawBlobs.length; i++) {
    const b = rawBlobs[i];
    const mx = b.sumX / b.area;
    const my = b.sumY / b.area;
    const meanR = b.sumR / b.area;
    const meanG = b.sumG / b.area;
    const meanB = b.sumB / b.area;
    const meanScore = b.sumScore / b.area;

    totR += b.sumR;
    totG += b.sumG;
    totB += b.sumB;
    totPx += b.area;
    scoreQualitySum += clamp((meanScore - threshold * 0.7) / 90, 0, 1);

    // Check if blob looks like 2–4 merged pips (e.g. dense 10/11/12 layouts)
    const bw = b.maxX - b.minX + 1;
    const bh = b.maxY - b.minY + 1;
    const aspect = Math.max(bw, bh) / Math.max(1, Math.min(bw, bh));
    const looksMerged =
      (b.area > refArea * 1.65 && (aspect >= 1.35 || b.area > refArea * 2.1)) ||
      (singleAreas.length === 0 && b.area > 185 && aspect >= 1.45);

    if (looksMerged) {
      const splitCount = clamp(Math.round(b.area / refArea), 2, 4);
      const cxx = b.sumXX / b.area - mx * mx;
      const cyy = b.sumYY / b.area - my * my;
      const cxy = b.sumXY / b.area - mx * my;
      const theta = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
      const ux = Math.cos(theta);
      const uy = Math.sin(theta);
      const span = Math.max(bw, bh) * 0.58;
      const subArea = b.area / splitCount;
      const subRadius = Math.sqrt(subArea / Math.PI);

      for (let s = 0; s < splitCount; s++) {
        const offset = ((s + 0.5) / splitCount - 0.5) * span;
        const px = roi.x0 + mx + ux * offset;
        const py = roi.y0 + my + uy * offset;
        blobs.push({
          x: px,
          y: py,
          radius: subRadius,
          area: subArea,
          rgb: [meanR, meanG, meanB],
          score: meanScore,
        });
        dots.push(patchToImagePoint(px, py, corners));
      }
    } else {
      const px = roi.x0 + mx;
      const py = roi.y0 + my;
      blobs.push({
        x: px,
        y: py,
        radius: Math.sqrt(b.area / Math.PI),
        area: b.area,
        rgb: [meanR, meanG, meanB],
        score: meanScore,
      });
      dots.push(patchToImagePoint(px, py, corners));
    }
  }

  const count = blobs.length;
  const meanLum = lumSum / total;
  const variance = Math.max(0, lumSqSum / total - meanLum * meanLum);
  const stdLum = Math.sqrt(variance);
  const glareRatio = glarePixels / total;

  let confidence = 0.5;
  let isUncertain = false;

  if (count === 0) {
    // Verify blank half is genuinely clean ivory, not dark noise or blown-out glare
    const isCleanIvory = bgLum >= 95 && stdLum <= 28 && glareRatio <= 0.35;
    if (isCleanIvory) {
      const smoothness = clamp(1 - stdLum / 45, 0, 1);
      confidence = clamp(0.84 + smoothness * 0.12 - glareRatio * 0.25, 0.72, 0.96);
    } else {
      confidence = 0.4;
      isUncertain = true;
    }
  } else if (count >= 1 && count <= 12) {
    const avgQuality = rawBlobs.length > 0 ? scoreQualitySum / rawBlobs.length : 0.5;
    confidence = clamp(0.62 + avgQuality * 0.32 - glareRatio * 0.25, 0.35, 0.97);
    if (confidence < 0.58) isUncertain = true;
  } else {
    // > 12 blobs indicates glare/noise fragments
    confidence = 0.25;
    isUncertain = true;
  }

  const dominantColor =
    count > 0 && totPx > 0
      ? rgbToHex(totR / totPx, totG / totPx, totB / totPx)
      : undefined;

  return {
    count,
    blobs,
    dots,
    confidence,
    isUncertain,
    dominantColor,
  };
}

/**
 * Extracts a canonical rectified patch for a segmented tile candidate and counts
 * pips on both halves (0..12), returning confidence and back-projected pip dots.
 */
export function analyzeTilePips(
  buf: PixelBuffer,
  candidate: TileCandidate,
  config: VisionConfig
): TilePipAnalysis {
  const patch = extractCanonicalPatch(buf, candidate.corners);
  const dividerStrength = measureDividerStrength(patch);

  const halfA = analyzeHalf(patch, HALF_A_ROI, candidate.corners, config.sensitivity);
  const halfB = analyzeHalf(patch, HALF_B_ROI, candidate.corners, config.sensitivity);

  const aspect = candidate.width / Math.max(1, candidate.height);
  const aspectPenalty = Math.abs(aspect - 2.0) > 0.55 ? 0.08 : 0;
  const dividerBonus = dividerStrength * 0.05;

  const confidence = clamp(
    0.5 * (halfA.confidence + halfB.confidence) + dividerBonus - aspectPenalty,
    0.1,
    0.99
  );
  const isUncertain =
    halfA.isUncertain ||
    halfB.isUncertain ||
    halfA.count > 12 ||
    halfB.count > 12 ||
    confidence < 0.56;

  return {
    sideA: halfA.count,
    sideB: halfB.count,
    pipDotsA: halfA.dots,
    pipDotsB: halfB.dots,
    blobsA: halfA.blobs,
    blobsB: halfB.blobs,
    confidence,
    isUncertain,
    dominantColorA: halfA.dominantColor,
    dominantColorB: halfB.dominantColor,
    dividerStrength,
  };
}
