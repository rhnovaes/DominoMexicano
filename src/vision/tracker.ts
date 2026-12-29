import { scoreTile } from './scoring';
import {
  DEFAULT_RULE_CONFIG,
  DetectedTile,
  Point,
  RuleConfig,
} from './types';

export interface RawTileObservation {
  center: Point;
  width: number;
  height: number;
  angle: number;
  corners: [Point, Point, Point, Point];
  sideA: number;
  sideB: number;
  confidence: number;
  isUncertain: boolean;
  pipDotsA: Point[];
  pipDotsB: Point[];
  dominantColorA?: string;
  dominantColorB?: string;
}

interface InternalTrack {
  id: number;
  center: Point;
  width: number;
  height: number;
  angle: number;
  corners: [Point, Point, Point, Point];
  sideAHistory: number[];
  sideBHistory: number[];
  stableSideA: number;
  stableSideB: number;
  stableFrames: number;
  lastPipDotsA: Point[];
  lastPipDotsB: Point[];
  lastConfidence: number;
  lastUncertain: boolean;
  lastDominantColorA?: string;
  lastDominantColorB?: string;
  misses: number;
  manualOverride?: { sideA: number; sideB: number };
}

function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function lerp(a: number, b: number, alpha: number): number {
  return a + (b - a) * alpha;
}

function lerpAngle(current: number, target: number, alpha: number): number {
  const delta = normalizeAngle(target - current);
  return normalizeAngle(current + alpha * delta);
}

/**
 * Returns the statistical mode of a rolling history window.
 * Ties are broken in favor of the most recent reading so updates feel responsive.
 */
function rollingMode(history: number[]): number {
  if (history.length === 0) return 0;
  const counts = new Map<number, number>();
  for (let i = 0; i < history.length; i++) {
    const v = history[i];
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }

  let bestVal = history[history.length - 1];
  let bestCount = -1;
  // Walk backward so ties favor newer observations
  for (let i = history.length - 1; i >= 0; i--) {
    const v = history[i];
    const c = counts.get(v) ?? 0;
    if (c > bestCount) {
      bestCount = c;
      bestVal = v;
    }
  }
  return bestVal;
}

function buildCornersFromPose(
  center: Point,
  width: number,
  height: number,
  angle: number
): [Point, Point, Point, Point] {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const vx = -uy;
  const vy = ux;
  return [
    { x: center.x - ux * hw - vx * hh, y: center.y - uy * hw - vy * hh },
    { x: center.x + ux * hw - vx * hh, y: center.y + uy * hw - vy * hh },
    { x: center.x + ux * hw + vx * hh, y: center.y + uy * hw + vy * hh },
    { x: center.x - ux * hw + vx * hh, y: center.y - uy * hw + vy * hh },
  ];
}

export interface TileTrackerOptions {
  /** Number of recent frames used for mode stabilization of (sideA, sideB). */
  historyWindow?: number;
  /** Maximum consecutive missed frames before a track is dropped. */
  maxMisses?: number;
}

/**
 * Multi-frame tile tracker that pairs detections by centroid proximity & size,
 * stabilizes pip counts using a rolling mode window, smoothly filters pose with
 * wraparound-safe EMA, and supports user manual overrides.
 */
export class TileTracker {
  private tracks: InternalTrack[] = [];
  private nextId = 1;
  private readonly historyWindow: number;
  private readonly maxMisses: number;

  constructor(options: TileTrackerOptions = {}) {
    this.historyWindow = options.historyWindow ?? 7;
    this.maxMisses = options.maxMisses ?? 4;
  }

  public update(
    observations: RawTileObservation[],
    smoothing: number,
    rules: RuleConfig = DEFAULT_RULE_CONFIG
  ): DetectedTile[] {
    const alpha = Math.max(0.05, Math.min(1, smoothing));

    // Build candidate (track, observation) pairs sorted by matching cost
    interface MatchPair {
      ti: number;
      oi: number;
      cost: number;
    }
    const pairs: MatchPair[] = [];

    for (let ti = 0; ti < this.tracks.length; ti++) {
      const tr = this.tracks[ti];
      const maxDist = 0.85 * Math.max(tr.width, 40);

      for (let oi = 0; oi < observations.length; oi++) {
        const ob = observations[oi];
        const dist = Math.hypot(ob.center.x - tr.center.x, ob.center.y - tr.center.y);
        if (dist > Math.max(maxDist, 0.85 * ob.width)) continue;

        const sizeRatio = Math.max(tr.width, ob.width) / Math.max(1, Math.min(tr.width, ob.width));
        if (sizeRatio > 1.75) continue;

        const cost = dist / Math.max(20, tr.width) + (sizeRatio - 1) * 0.6;
        pairs.push({ ti, oi, cost });
      }
    }

    pairs.sort((a, b) => a.cost - b.cost);

    const matchedTracks = new Set<number>();
    const matchedObs = new Set<number>();

    for (let i = 0; i < pairs.length; i++) {
      const { ti, oi } = pairs[i];
      if (matchedTracks.has(ti) || matchedObs.has(oi)) continue;
      matchedTracks.add(ti);
      matchedObs.add(oi);

      const tr = this.tracks[ti];
      const ob = observations[oi];

      // Handle 180-degree orientation flips cleanly so sideA/sideB stay anchored
      const angleDiff = Math.abs(normalizeAngle(ob.angle - tr.angle));
      const flipped = angleDiff > Math.PI * 0.5;

      const obsAngle = flipped ? normalizeAngle(ob.angle + Math.PI) : ob.angle;
      const obsSideA = flipped ? ob.sideB : ob.sideA;
      const obsSideB = flipped ? ob.sideA : ob.sideB;
      const obsDotsA = flipped ? ob.pipDotsB : ob.pipDotsA;
      const obsDotsB = flipped ? ob.pipDotsA : ob.pipDotsB;
      const obsColorA = flipped ? ob.dominantColorB : ob.dominantColorA;
      const obsColorB = flipped ? ob.dominantColorA : ob.dominantColorB;

      tr.center = {
        x: lerp(tr.center.x, ob.center.x, alpha),
        y: lerp(tr.center.y, ob.center.y, alpha),
      };
      tr.width = lerp(tr.width, ob.width, alpha);
      tr.height = lerp(tr.height, ob.height, alpha);
      tr.angle = lerpAngle(tr.angle, obsAngle, alpha);
      tr.corners = buildCornersFromPose(tr.center, tr.width, tr.height, tr.angle);

      tr.sideAHistory.push(obsSideA);
      tr.sideBHistory.push(obsSideB);
      if (tr.sideAHistory.length > this.historyWindow) tr.sideAHistory.shift();
      if (tr.sideBHistory.length > this.historyWindow) tr.sideBHistory.shift();

      const nextA = rollingMode(tr.sideAHistory);
      const nextB = rollingMode(tr.sideBHistory);
      if (nextA === tr.stableSideA && nextB === tr.stableSideB) {
        tr.stableFrames++;
      } else {
        tr.stableSideA = nextA;
        tr.stableSideB = nextB;
        tr.stableFrames = 1;
      }

      tr.lastPipDotsA = obsDotsA;
      tr.lastPipDotsB = obsDotsB;
      tr.lastConfidence = lerp(tr.lastConfidence, ob.confidence, 0.45);
      tr.lastUncertain = ob.isUncertain;
      tr.lastDominantColorA = obsColorA;
      tr.lastDominantColorB = obsColorB;
      tr.misses = 0;
    }

    // Increment miss count for unmatched tracks and drop stale ones
    for (let ti = this.tracks.length - 1; ti >= 0; ti--) {
      if (!matchedTracks.has(ti)) {
        this.tracks[ti].misses++;
        if (this.tracks[ti].misses > this.maxMisses) {
          this.tracks.splice(ti, 1);
        }
      }
    }

    // Spawn new tracks for unmatched observations
    for (let oi = 0; oi < observations.length; oi++) {
      if (matchedObs.has(oi)) continue;
      const ob = observations[oi];
      this.tracks.push({
        id: this.nextId++,
        center: { ...ob.center },
        width: ob.width,
        height: ob.height,
        angle: ob.angle,
        corners: ob.corners.map((p) => ({ ...p })) as [Point, Point, Point, Point],
        sideAHistory: [ob.sideA],
        sideBHistory: [ob.sideB],
        stableSideA: ob.sideA,
        stableSideB: ob.sideB,
        stableFrames: 1,
        lastPipDotsA: ob.pipDotsA,
        lastPipDotsB: ob.pipDotsB,
        lastConfidence: ob.confidence,
        lastUncertain: ob.isUncertain,
        lastDominantColorA: ob.dominantColorA,
        lastDominantColorB: ob.dominantColorB,
        misses: 0,
      });
    }

    // Return active tracks sorted left-to-right for stable UI listing
    const output: DetectedTile[] = [];
    for (let i = 0; i < this.tracks.length; i++) {
      const tr = this.tracks[i];
      const hasOverride = tr.manualOverride !== undefined;
      const sideA = hasOverride ? tr.manualOverride!.sideA : tr.stableSideA;
      const sideB = hasOverride ? tr.manualOverride!.sideB : tr.stableSideB;
      const scored = scoreTile(sideA, sideB, rules);

      output.push({
        id: tr.id,
        center: { ...tr.center },
        width: tr.width,
        height: tr.height,
        angle: tr.angle,
        corners: tr.corners.map((p) => ({ ...p })) as [Point, Point, Point, Point],
        sideA,
        sideB,
        points: scored.points,
        isDoubleBlank: scored.isDoubleBlank,
        isUncertain: hasOverride ? false : tr.lastUncertain || !scored.isValid,
        confidence: hasOverride ? 1 : Math.round(tr.lastConfidence * 100) / 100,
        pipDotsA: tr.lastPipDotsA,
        pipDotsB: tr.lastPipDotsB,
        stableFrames: tr.stableFrames,
        dominantColorA: tr.lastDominantColorA,
        dominantColorB: tr.lastDominantColorB,
        manualOverride: hasOverride ? true : undefined,
      });
    }

    output.sort((a, b) => a.center.x - b.center.x || a.center.y - b.center.y);
    return output;
  }

  /**
   * Locks a tracked tile to a user-corrected (sideA, sideB) pip pair.
   */
  public setOverride(trackId: number, sideA: number, sideB: number): boolean {
    const tr = this.tracks.find((t) => t.id === trackId);
    if (!tr) return false;
    tr.manualOverride = { sideA, sideB };
    tr.stableSideA = sideA;
    tr.stableSideB = sideB;
    return true;
  }

  /**
   * Clears a previously applied manual override on a tracked tile.
   */
  public clearOverride(trackId: number): boolean {
    const tr = this.tracks.find((t) => t.id === trackId);
    if (!tr) return false;
    tr.manualOverride = undefined;
    return true;
  }

  /**
   * Removes all active tracks and resets IDs.
   */
  public reset(): void {
    this.tracks = [];
    this.nextId = 1;
  }
}
