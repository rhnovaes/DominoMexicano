import { Point, TileCandidate } from './types';

export interface OverlapMetrics {
  /** Exact area of the intersection polygon between oriented rectangles A and B. */
  intersectionArea: number;
  areaA: number;
  areaB: number;
  /** Fraction of A covered by B (0..1). */
  covA: number;
  /** Fraction of B covered by A (0..1). */
  covB: number;
  /** intersectionArea / min(areaA, areaB). Catches duplicates and smaller phantom tiles. */
  minCoverage: number;
  /** Standard Intersection over Union (0..1). */
  iou: number;
}

/** Signed polygon area (positive for CCW or CW after Math.abs). */
export function polygonArea(poly: ReadonlyArray<Point>): number {
  const n = poly.length;
  if (n < 3) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % n];
    sum += p.x * q.y - q.x * p.y;
  }
  return Math.abs(sum) * 0.5;
}

function cross(a: Point, b: Point, p: Point): number {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
}

function lineIntersect(p1: Point, p2: Point, a: Point, b: Point): Point {
  const dx1 = p2.x - p1.x;
  const dy1 = p2.y - p1.y;
  const dx2 = b.x - a.x;
  const dy2 = b.y - a.y;
  const denom = dx1 * dy2 - dy1 * dx2;
  if (Math.abs(denom) < 1e-9) {
    return { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };
  }
  const t = ((a.x - p1.x) * dy2 - (a.y - p1.y) * dx2) / denom;
  return {
    x: p1.x + t * dx1,
    y: p1.y + t * dy1,
  };
}

/**
 * Ensures vertices are ordered consistently counter-clockwise for Sutherland-Hodgman
 * clipping (works whether image Y points down or up).
 */
function ensurePositiveOrientation(poly: ReadonlyArray<Point>): Point[] {
  let signed = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    signed += p.x * q.y - q.x * p.y;
  }
  if (signed >= 0) return poly.map((p) => ({ x: p.x, y: p.y }));
  const out: Point[] = [];
  for (let i = poly.length - 1; i >= 0; i--) {
    out.push({ x: poly[i].x, y: poly[i].y });
  }
  return out;
}

/**
 * Exact intersection area between two convex polygons using Sutherland-Hodgman clipping.
 */
export function convexPolygonIntersectionArea(
  polyA: ReadonlyArray<Point>,
  polyB: ReadonlyArray<Point>
): number {
  let output = ensurePositiveOrientation(polyA);
  const clip = ensurePositiveOrientation(polyB);
  if (output.length < 3 || clip.length < 3) return 0;

  for (let i = 0; i < clip.length; i++) {
    const a = clip[i];
    const b = clip[(i + 1) % clip.length];
    const input = output;
    output = [];
    if (input.length === 0) break;

    let prev = input[input.length - 1];
    let prevIn = cross(a, b, prev) >= 0;

    for (let j = 0; j < input.length; j++) {
      const cur = input[j];
      const curIn = cross(a, b, cur) >= 0;

      if (curIn) {
        if (!prevIn) {
          output.push(lineIntersect(prev, cur, a, b));
        }
        output.push(cur);
      } else if (prevIn) {
        output.push(lineIntersect(prev, cur, a, b));
      }

      prev = cur;
      prevIn = curIn;
    }
  }

  return polygonArea(output);
}

/** Quick AABB rejection before exact polygon clipping. */
function aabbDisjoint(a: ReadonlyArray<Point>, b: ReadonlyArray<Point>): boolean {
  let minAx = Infinity;
  let maxAx = -Infinity;
  let minAy = Infinity;
  let maxAy = -Infinity;
  for (const p of a) {
    if (p.x < minAx) minAx = p.x;
    if (p.x > maxAx) maxAx = p.x;
    if (p.y < minAy) minAy = p.y;
    if (p.y > maxAy) maxAy = p.y;
  }

  let minBx = Infinity;
  let maxBx = -Infinity;
  let minBy = Infinity;
  let maxBy = -Infinity;
  for (const p of b) {
    if (p.x < minBx) minBx = p.x;
    if (p.x > maxBx) maxBx = p.x;
    if (p.y < minBy) minBy = p.y;
    if (p.y > maxBy) maxBy = p.y;
  }

  return maxAx <= minBx || maxBx <= minAx || maxAy <= minBy || maxBy <= minAy;
}

/**
 * Computes exact overlap metrics between two oriented domino bounding boxes.
 */
export function computeObbOverlap(a: TileCandidate, b: TileCandidate): OverlapMetrics {
  const areaA = Math.max(1e-6, polygonArea(a.corners));
  const areaB = Math.max(1e-6, polygonArea(b.corners));

  if (aabbDisjoint(a.corners, b.corners)) {
    return {
      intersectionArea: 0,
      areaA,
      areaB,
      covA: 0,
      covB: 0,
      minCoverage: 0,
      iou: 0,
    };
  }

  const intersectionArea = convexPolygonIntersectionArea(a.corners, b.corners);
  const covA = intersectionArea / areaA;
  const covB = intersectionArea / areaB;
  const minCoverage = intersectionArea / Math.min(areaA, areaB);
  const unionArea = Math.max(1e-6, areaA + areaB - intersectionArea);
  const iou = intersectionArea / unionArea;

  return {
    intersectionArea,
    areaA,
    areaB,
    covA,
    covB,
    minCoverage,
    iou,
  };
}

/**
 * Returns true if point `p` lies inside the oriented bounding box `box`
 * (optionally shrunk or expanded by `marginRatio` of each half-extent).
 */
export function pointInObb(p: Point, box: Pick<TileCandidate, 'center' | 'corners'>, marginRatio = 0): boolean {
  const dx = p.x - box.center.x;
  const dy = p.y - box.center.y;
  const [a, b, , d] = box.corners;
  const ux = b.x - a.x, uy = b.y - a.y;
  const vx = d.x - a.x, vy = d.y - a.y;
  const limit = Math.abs(ux * vy - uy * vx) * 0.5 * (1 + marginRatio);
  return limit > 0 && Math.abs(dx * vy - dy * vx) <= limit && Math.abs(dy * ux - dx * uy) <= limit;
}

export interface ScoredTileCandidate {
  candidate: TileCandidate;
  /** Physical likelihood that this candidate is a real domino tile (higher = better). */
  quality: number;
  /** Optional divider-bar endpoints for cross-intrusion checks. */
  barStart?: Point;
  barEnd?: Point;
  /** Origin tag for tie-breaking ('bar' strongly preferred over fallback 'body'). */
  source: 'bar' | 'body';
}

function barIntrudesIntoTile(barCandidate: ScoredTileCandidate, other: TileCandidate): boolean {
  if (!barCandidate.barStart || !barCandidate.barEnd) return false;
  // Shrink slightly so a tile simply touching edge-to-edge never triggers a false intrusion
  const samples: Point[] = [
    barCandidate.barStart,
    barCandidate.candidate.center,
    barCandidate.barEnd,
  ];
  let insideCount = 0;
  for (const pt of samples) {
    if (pointInObb(pt, other, -0.14)) {
      insideCount++;
    }
  }
  return insideCount >= 1;
}

/**
 * Resolves ALL overlapping candidate dominoes using exact oriented-rectangle geometry:
 *
 * 1. **Duplicate Suppression**: removes duplicate detections of the same physical tile
 *    (e.g., split divider bars or bar + fallback overlap), keeping the higher-quality box.
 * 2. **Seam / Bridge Tile Rejection**: removes phantom perpendicular tiles formed by a
 *    dark shadow gap between two touching real tiles (such as a phantom `8|0` straddling
 *    `3|9` and `4|0`). A seam tile overlaps >= 2 mutually disjoint real tiles simultaneously,
 *    with a large fraction of its area covered by those real tiles — or contains a real
 *    tile's divider bar intruding inside its own interior.
 * 3. **Remaining Conflict NMS**: resolves any remaining significant overlap (>= 18% of the
 *    smaller box's area) by keeping the higher-quality candidate.
 */
export function resolveOverlappingCandidates(
  items: ScoredTileCandidate[]
): TileCandidate[] {
  if (items.length <= 1) return items.map((x) => x.candidate);

  // Clone and add intrusion penalties when another candidate's bar clearly cuts inside
  const alive = items.map((item) => ({ ...item, effectiveQuality: item.quality }));
  const active = new Array<boolean>(alive.length).fill(true);

  const overlapMat: OverlapMetrics[][] = Array.from({ length: alive.length }, () => []);
  for (let i = 0; i < alive.length; i++) {
    for (let j = i; j < alive.length; j++) {
      const m =
        i === j
          ? {
              intersectionArea: 0,
              areaA: 1,
              areaB: 1,
              covA: 0,
              covB: 0,
              minCoverage: 0,
              iou: 0,
            }
          : computeObbOverlap(alive[i].candidate, alive[j].candidate);
      overlapMat[i][j] = m;
      overlapMat[j][i] = {
        intersectionArea: m.intersectionArea,
        areaA: m.areaB,
        areaB: m.areaA,
        covA: m.covB,
        covB: m.covA,
        minCoverage: m.minCoverage,
        iou: m.iou,
      };
    }
  }

  // Helper: smallest angular difference between two tile orientations in [0, pi/2]
  const acuteAngleDiff = (a: number, b: number): number => {
    let d = Math.abs(a - b) % Math.PI;
    if (d > Math.PI * 0.5) d = Math.PI - d;
    return d;
  };

  // Step 1: Duplicate suppression — same physical tile detected twice.
  // Restrict to matching orientation (or very high IoU) so a perpendicular phantom seam
  // tile straddling two real tiles is NEVER misclassified as a duplicate before Step 2!
  const sortedIndices = alive
    .map((_, i) => i)
    .sort((a, b) => alive[b].effectiveQuality - alive[a].effectiveQuality);

  for (let si = 0; si < sortedIndices.length; si++) {
    const i = sortedIndices[si];
    if (!active[i]) continue;
    for (let sj = si + 1; sj < sortedIndices.length; sj++) {
      const j = sortedIndices[sj];
      if (!active[j]) continue;
      const m = overlapMat[i][j];
      const angDiff = acuteAngleDiff(
        alive[i].candidate.angle,
        alive[j].candidate.angle
      );
      const dist = Math.hypot(
        alive[i].candidate.center.x - alive[j].candidate.center.x,
        alive[i].candidate.center.y - alive[j].candidate.center.y
      );
      const minH = Math.min(alive[i].candidate.height, alive[j].candidate.height);
      const sameOrientation = angDiff <= 0.44; // ~25 degrees
      const isDuplicate =
        m.iou >= 0.42 ||
        (sameOrientation && (m.iou >= 0.32 || m.minCoverage >= 0.48 || dist < minH * 0.55));
      if (isDuplicate) {
        active[j] = false;
      }
    }
  }

  // Step 2: Seam / Bridge tile rejection — phantom tile straddling >= 2 real tiles
  // (e.g., shadow gap between 3|9 and 4|0 creating a perpendicular 8|0 tile!)
  let removedAny = true;
  while (removedAny) {
    removedAny = false;
    let worstIdx = -1;
    let worstBridgeScore = 0;

    for (let i = 0; i < alive.length; i++) {
      if (!active[i]) continue;

      // Find all other active candidates substantially overlapping i
      const neighbors: number[] = [];
      let totalCovOfI = 0;
      let intrudingBars = 0;

      for (let j = 0; j < alive.length; j++) {
        if (i === j || !active[j]) continue;
        const m = overlapMat[i][j];
        if (m.minCoverage >= 0.14 || m.covA >= 0.12) {
          neighbors.push(j);
          totalCovOfI += m.covA;
          if (barIntrudesIntoTile(alive[j], alive[i].candidate)) {
            intrudingBars++;
          }
        }
      }

      if (neighbors.length < 2) continue;

      // Verify at least 2 of i's overlapping neighbors are mutually disjoint real tiles!
      let disjointPairs = 0;
      for (let a = 0; a < neighbors.length; a++) {
        for (let b = a + 1; b < neighbors.length; b++) {
          if (overlapMat[neighbors[a]][neighbors[b]].minCoverage < 0.15) {
            disjointPairs++;
          }
        }
      }

      if (disjointPairs === 0) continue;

      // A phantom seam tile physically bridges 2 disjoint tiles and gets heavily covered
      // (typically 45%..95% of its area lies inside the 2 real tiles!).
      const isStrongBridge = totalCovOfI >= 0.28 || intrudingBars >= 1;
      if (!isStrongBridge) continue;

      // Higher score = MORE obviously a phantom bridge tile to remove first!
      const bridgeScore =
        totalCovOfI * 2.0 +
        disjointPairs * 1.2 +
        intrudingBars * 1.5 -
        alive[i].effectiveQuality * 0.6;

      if (bridgeScore > worstBridgeScore) {
        worstBridgeScore = bridgeScore;
        worstIdx = i;
      }
    }

    if (worstIdx !== -1) {
      active[worstIdx] = false;
      removedAny = true;
    }
  }

  // Step 3: Final pairwise overlap NMS for any remaining significant conflict
  // (e.g., seam overlapping 1 tile strongly, or slight offset duplicate).
  let hadConflict = true;
  while (hadConflict) {
    hadConflict = false;
    let bestI = -1;
    let bestJ = -1;
    let maxCov = 0;

    for (let i = 0; i < alive.length; i++) {
      if (!active[i]) continue;
      for (let j = i + 1; j < alive.length; j++) {
        if (!active[j]) continue;
        const m = overlapMat[i][j];
        if (m.minCoverage >= 0.18 && m.minCoverage > maxCov) {
          maxCov = m.minCoverage;
          bestI = i;
          bestJ = j;
        }
      }
    }

    if (bestI !== -1 && bestJ !== -1) {
      // Penalize any candidate whose interior contains the other's bar!
      const jIntrudesI = barIntrudesIntoTile(alive[bestJ], alive[bestI].candidate);
      const iIntrudesJ = barIntrudesIntoTile(alive[bestI], alive[bestJ].candidate);
      const scoreI = alive[bestI].effectiveQuality - (jIntrudesI ? 0.35 : 0);
      const scoreJ = alive[bestJ].effectiveQuality - (iIntrudesJ ? 0.35 : 0);

      if (scoreI >= scoreJ) {
        active[bestJ] = false;
      } else {
        active[bestI] = false;
      }
      hadConflict = true;
    }
  }

  const out: TileCandidate[] = [];
  for (let i = 0; i < alive.length; i++) {
    if (active[i]) out.push(alive[i].candidate);
  }
  return out;
}
