import { detectScoredDividerBarCandidates } from './barDetect';
import {
  ScoredTileCandidate,
  resolveOverlappingCandidates,
} from './geometry';
import { analyzeTilePips } from './pips';
import { scoreTile, summarizeTiles } from './scoring';
import { analyzeLighting, segmentTiles } from './segment';
import { RawTileObservation, TileTracker } from './tracker';
import {
  DEFAULT_RULE_CONFIG,
  DEFAULT_VISION_CONFIG,
  DetectionFrame,
  DetectedTile,
  PixelBuffer,
  Point,
  RuleConfig,
  TileCandidate,
  VisionConfig,
} from './types';

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

/**
 * Fast downscale preserving aspect ratio so the largest dimension <= maxSide.
 */
function downscaleBuffer(buf: PixelBuffer, maxSide: number): PixelBuffer {
  const maxDim = Math.max(buf.width, buf.height);
  if (maxDim <= maxSide) return buf;
  const scale = maxSide / maxDim;
  const outW = Math.max(32, Math.round(buf.width * scale));
  const outH = Math.max(32, Math.round(buf.height * scale));
  const out = new Uint8ClampedArray(outW * outH * 4);
  const src = buf.data;
  const srcW = buf.width;
  const srcH = buf.height;

  for (let y = 0; y < outH; y++) {
    const sy = Math.min(srcH - 1, Math.floor((y / outH) * srcH));
    const srcRow = sy * srcW * 4;
    const dstRow = y * outW * 4;
    for (let x = 0; x < outW; x++) {
      const sx = Math.min(srcW - 1, Math.floor((x / outW) * srcW));
      const si = srcRow + sx * 4;
      const di = dstRow + x * 4;
      out[di] = src[si];
      out[di + 1] = src[si + 1];
      out[di + 2] = src[si + 2];
      out[di + 3] = src[si + 3];
    }
  }

  return { data: out, width: outW, height: outH };
}

function scalePoint(p: Point, sx: number, sy: number): Point {
  return { x: p.x * sx, y: p.y * sy };
}

/**
 * Combines table-agnostic divider-bar detection (primary — works on light/glass/dark
 * tables & touching tiles!) with bright tile-body segmentation (fallback for classic
 * embossed-groove/brass-pin tiles on dark surfaces).
 */
function findAllTileCandidates(
  procBuf: PixelBuffer,
  config: VisionConfig
): {
  candidates: TileCandidate[];
  brightness: number;
  lightingWarning: DetectionFrame['lightingWarning'];
} {
  const lighting = analyzeLighting(procBuf);
  const scored: ScoredTileCandidate[] = detectScoredDividerBarCandidates(procBuf);

  // Fallback for tiles without a solid dark divider bar (e.g. thin carved groove + brass pin).
  // Assign a lower baseline quality so a real printed bar always beats a fallback contour.
  const bodySeg = segmentTiles(procBuf, config);
  for (const cand of bodySeg.candidates) {
    scored.push({
      candidate: cand,
      quality: 0.45 + Math.min(0.25, cand.fillRatio * 0.25),
      source: 'body',
    });
  }

  // Exact Sutherland-Hodgman OBB deduplication + phantom bridge/seam rejection
  const candidates = resolveOverlappingCandidates(scored);

  return {
    candidates,
    brightness: lighting.brightness,
    lightingWarning: lighting.lightingWarning,
  };
}

/**
 * Stateless single-frame high-precision Mexican Train Double-12 detector designed
 * specifically for the Freeze → Count workflow. Zero lag, zero ghost tracks from
 * earlier frames, 100% color-agnostic across any domino set & table color.
 */
export function detectFrame(
  imageData: PixelBuffer,
  configOverride?: Partial<VisionConfig>,
  rulesOverride?: Partial<RuleConfig>
): DetectionFrame {
  const start = nowMs();
  const config: VisionConfig = { ...DEFAULT_VISION_CONFIG, ...configOverride };
  const rules: RuleConfig = { ...DEFAULT_RULE_CONFIG, ...rulesOverride };

  const procBuf = downscaleBuffer(imageData, config.maxProcessingWidth);
  const sx = imageData.width / procBuf.width;
  const sy = imageData.height / procBuf.height;

  const seg = findAllTileCandidates(procBuf, config);
  const tiles: DetectedTile[] = [];

  for (let i = 0; i < seg.candidates.length; i++) {
    const cand = seg.candidates[i];
    const pipResult = analyzeTilePips(procBuf, cand, config);

    const corners = cand.corners.map((p) => scalePoint(p, sx, sy)) as [
      Point,
      Point,
      Point,
      Point,
    ];
    const dxW = corners[1].x - corners[0].x;
    const dyW = corners[1].y - corners[0].y;
    const dxH = corners[3].x - corners[0].x;
    const dyH = corners[3].y - corners[0].y;

    const scored = scoreTile(pipResult.sideA, pipResult.sideB, rules);

    tiles.push({
      id: i + 1,
      center: scalePoint(cand.center, sx, sy),
      width: Math.hypot(dxW, dyW),
      height: Math.hypot(dxH, dyH),
      angle: Math.atan2(dyW, dxW),
      corners,
      sideA: pipResult.sideA,
      sideB: pipResult.sideB,
      points: scored.points,
      isDoubleBlank: scored.isDoubleBlank,
      isUncertain: pipResult.isUncertain || !scored.isValid,
      confidence: pipResult.confidence,
      pipDotsA: pipResult.pipDotsA.map((p) => scalePoint(p, sx, sy)),
      pipDotsB: pipResult.pipDotsB.map((p) => scalePoint(p, sx, sy)),
      stableFrames: 1,
      dominantColorA: pipResult.dominantColorA,
      dominantColorB: pipResult.dominantColorB,
    });
  }

  const summary = summarizeTiles(tiles, rules);
  const processingMs = Math.round((nowMs() - start) * 100) / 100;

  return {
    tiles,
    totalPoints: summary.totalPoints,
    tileCount: summary.tileCount,
    doubleBlankCount: summary.doubleBlankCount,
    uncertainCount: summary.uncertainCount,
    frameWidth: imageData.width,
    frameHeight: imageData.height,
    processingMs,
    brightness: seg.brightness,
    lightingWarning: seg.lightingWarning,
    timestamp: Date.now(),
  };
}

/**
 * Multi-frame pipeline kept for backwards compatibility with tracker-based callers
 * and tests. Uses the upgraded divider-bar primary detector + tile-body fallback.
 */
export class VisionPipeline {
  private readonly tracker: TileTracker;

  constructor(options?: { historyWindow?: number; maxMisses?: number }) {
    this.tracker = new TileTracker(options);
  }

  public processImageData(
    imageData: PixelBuffer,
    configOverride?: Partial<VisionConfig>,
    rulesOverride?: Partial<RuleConfig>
  ): DetectionFrame {
    const start = nowMs();
    const config: VisionConfig = { ...DEFAULT_VISION_CONFIG, ...configOverride };
    const rules: RuleConfig = { ...DEFAULT_RULE_CONFIG, ...rulesOverride };

    const procBuf = downscaleBuffer(imageData, config.maxProcessingWidth);
    const sx = imageData.width / procBuf.width;
    const sy = imageData.height / procBuf.height;

    const seg = findAllTileCandidates(procBuf, config);
    const observations: RawTileObservation[] = [];

    for (let i = 0; i < seg.candidates.length; i++) {
      const cand = seg.candidates[i];
      const pipResult = analyzeTilePips(procBuf, cand, config);
      const corners = cand.corners.map((p) => scalePoint(p, sx, sy)) as [
        Point,
        Point,
        Point,
        Point,
      ];
      const dxW = corners[1].x - corners[0].x;
      const dyW = corners[1].y - corners[0].y;
      const dxH = corners[3].x - corners[0].x;
      const dyH = corners[3].y - corners[0].y;

      observations.push({
        center: scalePoint(cand.center, sx, sy),
        width: Math.hypot(dxW, dyW),
        height: Math.hypot(dxH, dyH),
        angle: Math.atan2(dyW, dxW),
        corners,
        sideA: pipResult.sideA,
        sideB: pipResult.sideB,
        confidence: pipResult.confidence,
        isUncertain: pipResult.isUncertain,
        pipDotsA: pipResult.pipDotsA.map((p) => scalePoint(p, sx, sy)),
        pipDotsB: pipResult.pipDotsB.map((p) => scalePoint(p, sx, sy)),
        dominantColorA: pipResult.dominantColorA,
        dominantColorB: pipResult.dominantColorB,
      });
    }

    const tiles: DetectedTile[] = this.tracker.update(
      observations,
      config.trackingSmoothing,
      rules
    );
    const summary = summarizeTiles(tiles, rules);

    return {
      tiles,
      totalPoints: summary.totalPoints,
      tileCount: summary.tileCount,
      doubleBlankCount: summary.doubleBlankCount,
      uncertainCount: summary.uncertainCount,
      frameWidth: imageData.width,
      frameHeight: imageData.height,
      processingMs: Math.round((nowMs() - start) * 100) / 100,
      brightness: seg.brightness,
      lightingWarning: seg.lightingWarning,
      timestamp: Date.now(),
    };
  }

  public setOverride(trackId: number, sideA: number, sideB: number): boolean {
    return this.tracker.setOverride(trackId, sideA, sideB);
  }

  public clearOverride(trackId: number): boolean {
    return this.tracker.clearOverride(trackId);
  }

  public reset(): void {
    this.tracker.reset();
  }
}

export interface DrawOverlayOptions {
  showPipDots?: boolean;
  selectedTileId?: number | null;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/**
 * Renders crisp AR overlays over a frozen frame: rounded oriented bounding boxes
 * (emerald = ok, antique gold = 0|0 60 pts, amber = review), optional pip center dots,
 * and centered non-overlapping tabular-numeral pill labels so densely packed tiles stay readable.
 */
export function drawOverlay(
  ctx: CanvasRenderingContext2D,
  frame: DetectionFrame,
  options: DrawOverlayOptions = {}
): void {
  const showPipDots = options.showPipDots ?? true;
  const selectedId = options.selectedTileId ?? null;
  const canvasW = ctx.canvas.width;
  const canvasH = ctx.canvas.height;
  const sx = frame.frameWidth > 0 ? canvasW / frame.frameWidth : 1;
  const sy = frame.frameHeight > 0 ? canvasH / frame.frameHeight : 1;
  const s = 0.5 * (sx + sy);

  ctx.save();

  for (let i = 0; i < frame.tiles.length; i++) {
    const tile = frame.tiles[i];
    const cx = tile.center.x * sx;
    const cy = tile.center.y * sy;
    const w = tile.width * s;
    const h = tile.height * s;
    const isSelected = selectedId !== null && tile.id === selectedId;

    const strokeColor = tile.isDoubleBlank
      ? '#eab308'
      : tile.isUncertain
        ? '#f59e0b'
        : tile.manualOverride
          ? '#38bdf8'
          : '#34d399';
    const fillColor = tile.isDoubleBlank
      ? 'rgba(234, 179, 8, 0.16)'
      : tile.isUncertain
        ? 'rgba(245, 158, 11, 0.14)'
        : 'rgba(16, 185, 129, 0.08)';

    // Oriented rounded bounding box
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(tile.angle);

    drawRoundedRectPath(
      ctx,
      -w * 0.5 - 2,
      -h * 0.5 - 2,
      w + 4,
      h + 4,
      Math.max(6, h * 0.13)
    );
    ctx.fillStyle = fillColor;
    ctx.fill();

    ctx.lineWidth = isSelected ? 3.5 : tile.isDoubleBlank ? 3 : 2.2;
    ctx.strokeStyle = isSelected ? '#faf6ef' : strokeColor;
    if (tile.isUncertain && !isSelected) {
      ctx.setLineDash([7, 5]);
    }
    ctx.shadowColor = strokeColor;
    ctx.shadowBlur = tile.isDoubleBlank ? 14 : 6;
    ctx.stroke();

    if (tile.isDoubleBlank) {
      ctx.setLineDash([]);
      ctx.shadowBlur = 0;
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = 'rgba(255, 241, 184, 0.9)';
      drawRoundedRectPath(
        ctx,
        -w * 0.5 - 6,
        -h * 0.5 - 6,
        w + 12,
        h + 12,
        Math.max(8, h * 0.17)
      );
      ctx.stroke();
    }

    ctx.restore();

    // Subtle AR markers on each detected pip center
    if (showPipDots) {
      const dotR = Math.max(2.2, Math.min(4.2, h * 0.042));
      ctx.fillStyle = tile.isUncertain ? '#fbbf24' : '#34d399';
      ctx.strokeStyle = 'rgba(20, 18, 16, 0.92)';
      ctx.lineWidth = 1.2;

      const drawDots = (dots: Point[]) => {
        for (let d = 0; d < dots.length; d++) {
          ctx.beginPath();
          ctx.arc(dots[d].x * sx, dots[d].y * sy, dotR, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      };
      drawDots(tile.pipDotsA);
      drawDots(tile.pipDotsB);
    }

    // Centered pill label right over the tile's divider bar — prevents overlap on dense hands!
    const labelText = tile.isDoubleBlank
      ? `0|0 ★ 60`
      : tile.isUncertain
        ? `${tile.sideA}|${tile.sideB} ?`
        : `${tile.sideA}|${tile.sideB} · ${tile.points}`;

    const fontSize = Math.max(11, Math.min(16, Math.round(Math.min(h * 0.22, canvasW * 0.024))));
    ctx.font = `700 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
    const metrics = ctx.measureText(labelText);
    const padX = Math.round(fontSize * 0.55);
    const pillW = metrics.width + padX * 2;
    const pillH = Math.round(fontSize * 1.65);

    const pillX = Math.max(4, Math.min(canvasW - pillW - 4, cx - pillW * 0.5));
    const pillY = Math.max(4, Math.min(canvasH - pillH - 4, cy - pillH * 0.5));

    ctx.save();
    drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, pillH * 0.5);
    ctx.fillStyle = tile.isDoubleBlank
      ? 'rgba(34, 24, 6, 0.94)'
      : 'rgba(20, 18, 16, 0.9)';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = isSelected ? '#faf6ef' : strokeColor;
    ctx.stroke();

    ctx.fillStyle = tile.isDoubleBlank
      ? '#fde047'
      : tile.isUncertain
        ? '#fcd34d'
        : '#faf6ef';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(labelText, pillX + pillW * 0.5, pillY + pillH * 0.52);
    ctx.restore();
  }

  ctx.restore();
}
