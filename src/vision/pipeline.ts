import { analyzeTilePips } from './pips';
import { summarizeTiles } from './scoring';
import { segmentTiles } from './segment';
import { RawTileObservation, TileTracker } from './tracker';
import {
  DEFAULT_RULE_CONFIG,
  DEFAULT_VISION_CONFIG,
  DetectionFrame,
  DetectedTile,
  PixelBuffer,
  Point,
  RuleConfig,
  VisionConfig,
} from './types';

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

/**
 * Fast bilinear downscale of an RGBA PixelBuffer when width exceeds maxWidth.
 */
function downscaleBuffer(buf: PixelBuffer, maxWidth: number): PixelBuffer {
  if (buf.width <= maxWidth) return buf;
  const scale = maxWidth / buf.width;
  const outW = Math.max(16, Math.round(buf.width * scale));
  const outH = Math.max(16, Math.round(buf.height * scale));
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
 * End-to-end pure TypeScript computer vision pipeline for Mexican Train Double-12
 * domino detection, pip counting, tracking, and scoring.
 */
export class VisionPipeline {
  private readonly tracker: TileTracker;
  private workCanvas: HTMLCanvasElement | null = null;
  private workCtx: CanvasRenderingContext2D | null = null;

  constructor(options?: { historyWindow?: number; maxMisses?: number }) {
    this.tracker = new TileTracker(options);
  }

  /**
   * Processes a raw RGBA PixelBuffer (browser ImageData or Node buffer) and returns
   * tracked, scored tiles plus lighting diagnostics and timing.
   */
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

    const seg = segmentTiles(procBuf, config);
    const observations: RawTileObservation[] = [];

    for (let i = 0; i < seg.candidates.length; i++) {
      const cand = seg.candidates[i];
      const pipResult = analyzeTilePips(procBuf, cand, config);

      // Scale coordinates back into original imageData space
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
   * Browser convenience helper that captures a frame from an HTMLVideoElement (or
   * HTMLCanvasElement), processes it at `maxProcessingWidth`, and returns the frame.
   */
  public processVideoFrame(
    source: HTMLVideoElement | HTMLCanvasElement,
    overlayCanvas?: HTMLCanvasElement | null,
    configOverride?: Partial<VisionConfig>,
    rulesOverride?: Partial<RuleConfig>
  ): DetectionFrame | null {
    const config: VisionConfig = { ...DEFAULT_VISION_CONFIG, ...configOverride };
    const srcW =
      source instanceof HTMLVideoElement ? source.videoWidth : source.width;
    const srcH =
      source instanceof HTMLVideoElement ? source.videoHeight : source.height;
    if (!srcW || !srcH) return null;

    if (typeof document === 'undefined') return null;
    if (!this.workCanvas) {
      this.workCanvas = document.createElement('canvas');
      this.workCtx = this.workCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (!this.workCtx) return null;

    const scale = srcW > config.maxProcessingWidth ? config.maxProcessingWidth / srcW : 1;
    const w = Math.max(16, Math.round(srcW * scale));
    const h = Math.max(16, Math.round(srcH * scale));
    if (this.workCanvas.width !== w || this.workCanvas.height !== h) {
      this.workCanvas.width = w;
      this.workCanvas.height = h;
    }

    this.workCtx.drawImage(source, 0, 0, w, h);
    const imgData = this.workCtx.getImageData(0, 0, w, h);
    const frame = this.processImageData(imgData, configOverride, rulesOverride);

    if (overlayCanvas) {
      const ctx = overlayCanvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
        drawOverlay(ctx, frame, { showPipDots: config.showDebugPipDots });
      }
    }

    return frame;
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
  doubleBlankWorth60?: boolean;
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
 * Renders sleek AR overlays (rounded oriented bounding boxes, optional pip dots,
 * and floating tabular-numeral pill labels) onto a CanvasRenderingContext2D.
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
          : '#10b981';
    const fillColor = tile.isDoubleBlank
      ? 'rgba(234, 179, 8, 0.14)'
      : tile.isUncertain
        ? 'rgba(245, 158, 11, 0.12)'
        : 'rgba(16, 185, 129, 0.08)';

    // Oriented rounded bounding box
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(tile.angle);

    drawRoundedRectPath(ctx, -w * 0.5 - 2, -h * 0.5 - 2, w + 4, h + 4, Math.max(6, h * 0.14));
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
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = 'rgba(255, 241, 184, 0.85)';
      drawRoundedRectPath(ctx, -w * 0.5 - 6, -h * 0.5 - 6, w + 12, h + 12, Math.max(8, h * 0.18));
      ctx.stroke();
    }

    ctx.restore();

    // Subtle AR dots on each detected pip
    if (showPipDots) {
      const dotR = Math.max(2.2, Math.min(4.2, h * 0.045));
      ctx.fillStyle = tile.isUncertain ? '#fbbf24' : '#34d399';
      ctx.strokeStyle = 'rgba(20, 18, 16, 0.85)';
      ctx.lineWidth = 1;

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

    // Upright floating pill label above the tile
    const labelText = tile.isDoubleBlank
      ? `0|0 · ${tile.points} pts ★`
      : tile.isUncertain
        ? `${tile.sideA}|${tile.sideB} ?`
        : `${tile.sideA}|${tile.sideB} · ${tile.points}`;

    const fontSize = Math.max(12, Math.min(16, Math.round(canvasW * 0.02)));
    ctx.font = `700 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
    const metrics = ctx.measureText(labelText);
    const padX = Math.round(fontSize * 0.62);
    const pillW = metrics.width + padX * 2;
    const pillH = Math.round(fontSize * 1.72);

    // Place pill slightly above the tile's topmost corner
    const minY = Math.min(...tile.corners.map((c) => c.y * sy));
    const pillX = Math.max(6, Math.min(canvasW - pillW - 6, cx - pillW * 0.5));
    const pillY = Math.max(6, Math.min(canvasH - pillH - 6, minY - pillH - 8));

    ctx.save();
    drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, pillH * 0.5);
    ctx.fillStyle = tile.isDoubleBlank
      ? 'rgba(34, 24, 6, 0.92)'
      : 'rgba(20, 18, 16, 0.86)';
    ctx.fill();
    ctx.lineWidth = 1.5;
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
