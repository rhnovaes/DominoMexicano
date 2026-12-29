import { describe, expect, it } from 'vitest';
import {
  CLASSIC_BLACK_PIP_COLOR,
  DEFAULT_RULE_CONFIG,
  DEFAULT_VISION_CONFIG,
  DEMO_SCENARIOS,
  DemoScenario,
  MEXICAN_TRAIN_PIP_COLORS,
  PIP_LAYOUTS,
  PixelBuffer,
  VisionPipeline,
  scoreTile,
  summarizeTiles,
  validatePipCount,
} from '../index';

type RGB = [number, number, number];

function hexToRgb(hex: string): RGB {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function createBuffer(width: number, height: number, bgFn: (x: number, y: number) => RGB): PixelBuffer {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = bgFn(x, y);
      const i = (y * width + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  return { data, width, height };
}

function blendPixel(buf: PixelBuffer, x: number, y: number, rgb: RGB, alpha = 1): void {
  if (x < 0 || x >= buf.width || y < 0 || y >= buf.height) return;
  const i = (y * buf.width + x) * 4;
  const inv = 1 - alpha;
  buf.data[i] = buf.data[i] * inv + rgb[0] * alpha;
  buf.data[i + 1] = buf.data[i + 1] * inv + rgb[1] * alpha;
  buf.data[i + 2] = buf.data[i + 2] * inv + rgb[2] * alpha;
  buf.data[i + 3] = 255;
}

interface SyntheticTileOptions {
  cx: number;
  cy: number;
  width: number;
  height: number;
  angleDeg: number;
  sideA: number;
  sideB: number;
  classicBlack?: boolean;
  overridePipColorA?: RGB;
  overridePipColorB?: RGB;
  ivoryRgb?: RGB;
  withGlare?: boolean;
  withBrassPin?: boolean;
  withDivider?: boolean;
  withShadow?: boolean;
  pipScale?: number;
}

/**
 * Software rasterizer for realistic rounded beveled domino tiles with soft shadows,
 * recessed center grooves, brass spinner pins, glossy specular glare, and exact pip layouts.
 */
function drawSyntheticTile(buf: PixelBuffer, opt: SyntheticTileOptions): void {
  const hw = opt.width * 0.5;
  const hh = opt.height * 0.5;
  const cornerR = opt.height * 0.13;
  const rad = (opt.angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const ivory: RGB = opt.ivoryRgb ?? [243, 236, 222];
  const withShadow = opt.withShadow ?? true;
  const withDivider = opt.withDivider ?? true;
  const withBrassPin = opt.withBrassPin ?? true;
  const withGlare = opt.withGlare ?? true;

  const pipColorA: RGB =
    opt.overridePipColorA ??
    hexToRgb(opt.classicBlack ? CLASSIC_BLACK_PIP_COLOR : MEXICAN_TRAIN_PIP_COLORS[opt.sideA] ?? CLASSIC_BLACK_PIP_COLOR);
  const pipColorB: RGB =
    opt.overridePipColorB ??
    hexToRgb(opt.classicBlack ? CLASSIC_BLACK_PIP_COLOR : MEXICAN_TRAIN_PIP_COLORS[opt.sideB] ?? CLASSIC_BLACK_PIP_COLOR);

  const halfPad = opt.height * 0.11;
  const innerSpan = hh * 2 - halfPad * 2;
  const pipScale = opt.pipScale ?? 1;
  const pipRA = (opt.sideA >= 10 ? opt.height * 0.056 : opt.height * 0.068) * pipScale;
  const pipRB = (opt.sideB >= 10 ? opt.height * 0.056 : opt.height * 0.068) * pipScale;

  const pipsA = (PIP_LAYOUTS[opt.sideA] ?? []).map(([nx, ny]) => ({
    lx: -hw * 0.5 - hh + halfPad + nx * innerSpan,
    ly: -hh + halfPad + ny * innerSpan,
  }));
  const pipsB = (PIP_LAYOUTS[opt.sideB] ?? []).map(([nx, ny]) => ({
    lx: hw * 0.5 - hh + halfPad + nx * innerSpan,
    ly: -hh + halfPad + ny * innerSpan,
  }));

  const maxSpan = Math.ceil(Math.hypot(hw, hh) + 12);
  const x0 = Math.max(0, Math.floor(opt.cx - maxSpan));
  const x1 = Math.min(buf.width - 1, Math.ceil(opt.cx + maxSpan));
  const y0 = Math.max(0, Math.floor(opt.cy - maxSpan));
  const y1 = Math.min(buf.height - 1, Math.ceil(opt.cy + maxSpan));

  const signedRoundRect = (lx: number, ly: number) => {
    const qx = Math.abs(lx) - (hw - cornerR);
    const qy = Math.abs(ly) - (hh - cornerR);
    const outX = Math.max(qx, 0);
    const outY = Math.max(qy, 0);
    return Math.hypot(outX, outY) + Math.min(Math.max(qx, qy), 0) - cornerR;
  };

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x - opt.cx;
      const dy = y - opt.cy;
      const lx = dx * cos + dy * sin;
      const ly = -dx * sin + dy * cos;

      // Soft contact shadow slightly offset
      if (withShadow) {
        const sd = signedRoundRect(lx - 3, ly - 5);
        if (sd < 7 && sd > -2) {
          const sa = Math.max(0, 1 - Math.max(0, sd) / 7) * 0.42;
          blendPixel(buf, x, y, [8, 5, 3], sa);
        }
      }

      const d = signedRoundRect(lx, ly);
      if (d > 0.8) continue;
      const cov = d <= -0.6 ? 1 : Math.max(0, (0.8 - d) / 1.4);

      // Base warm ivory tile gradient
      const gradShift = (-lx / hw) * 4 + (-ly / hh) * 5;
      let r = ivory[0] + gradShift;
      let g = ivory[1] + gradShift;
      let b = ivory[2] + gradShift - 2;

      // Subtle glare band across part of tile
      if (withGlare) {
        const sheen = Math.exp(-Math.pow((lx + ly * 0.5 - hw * 0.25) / (opt.height * 0.35), 2));
        r += sheen * 24;
        g += sheen * 23;
        b += sheen * 20;
      }

      // Recessed center divider groove
      if (withDivider && Math.abs(lx) < Math.max(1.0, opt.height * 0.016) && Math.abs(ly) < opt.height * 0.42) {
        r = 74;
        g = 67;
        b = 57;
      }

      // Gleaming brass spinner pin at center
      const pinR = opt.height * 0.058;
      const pinD = Math.hypot(lx, ly);
      if (withBrassPin && pinD <= pinR) {
        const t = pinD / pinR;
        r = 250 - t * 90;
        g = 224 - t * 95;
        b = 110 - t * 65;
      }

      // Side A pips
      for (let i = 0; i < pipsA.length; i++) {
        const pd = Math.hypot(lx - pipsA[i].lx, ly - pipsA[i].ly);
        if (pd <= pipRA + 0.6) {
          const pc = pd <= pipRA - 0.5 ? 1 : (pipRA + 0.6 - pd) / 1.1;
          r = r * (1 - pc) + pipColorA[0] * pc;
          g = g * (1 - pc) + pipColorA[1] * pc;
          b = b * (1 - pc) + pipColorA[2] * pc;
        }
      }

      // Side B pips
      for (let i = 0; i < pipsB.length; i++) {
        const pd = Math.hypot(lx - pipsB[i].lx, ly - pipsB[i].ly);
        if (pd <= pipRB + 0.6) {
          const pc = pd <= pipRB - 0.5 ? 1 : (pipRB + 0.6 - pd) / 1.1;
          r = r * (1 - pc) + pipColorB[0] * pc;
          g = g * (1 - pc) + pipColorB[1] * pc;
          b = b * (1 - pc) + pipColorB[2] * pc;
        }
      }

      blendPixel(buf, x, y, [r, g, b], cov);
    }
  }
}

function renderWalnutScenarioBuffer(scenario: DemoScenario, width = 640, height = 360): PixelBuffer {
  const buf = createBuffer(width, height, (x, y) => {
    const grain = Math.sin(x * 0.03 + Math.sin(y * 0.08) * 2) * 8;
    const plank = Math.floor(y / (height / 5)) % 2 === 0 ? 6 : -5;
    return [72 + grain + plank, 46 + grain * 0.6 + plank * 0.7, 29 + grain * 0.4];
  });

  const baseTileW = Math.min(width * 0.28, height * 0.34);
  for (const t of scenario.tiles) {
    const scale = t.scale ?? 1;
    const tileW = baseTileW * scale;
    drawSyntheticTile(buf, {
      cx: t.nx * width,
      cy: t.ny * height,
      width: tileW,
      height: tileW * 0.5,
      angleDeg: t.angleDeg,
      sideA: t.sideA,
      sideB: t.sideB,
      classicBlack: scenario.classicBlack,
    });
  }
  return buf;
}

function sortedPairs(tiles: { sideA: number; sideB: number }[]): string[] {
  return tiles
    .map((t) => {
      const a = Math.min(t.sideA, t.sideB);
      const b = Math.max(t.sideA, t.sideB);
      return `${a}|${b}`;
    })
    .sort();
}

describe('scoring engine', () => {
  it('scores standard tiles, double-blank 60pt rule, and invalid counts', () => {
    expect(validatePipCount(0)).toBe(true);
    expect(validatePipCount(12)).toBe(true);
    expect(validatePipCount(-1)).toBe(false);
    expect(validatePipCount(13)).toBe(false);
    expect(validatePipCount(2.5)).toBe(false);

    expect(scoreTile(0, 0, { doubleBlankWorth60: true })).toEqual({
      points: 60,
      isDoubleBlank: true,
      isValid: true,
    });
    expect(scoreTile(0, 0, { doubleBlankWorth60: false })).toEqual({
      points: 0,
      isDoubleBlank: true,
      isValid: true,
    });
    expect(scoreTile(12, 11, DEFAULT_RULE_CONFIG)).toEqual({
      points: 23,
      isDoubleBlank: false,
      isValid: true,
    });
    expect(scoreTile(13, 2, DEFAULT_RULE_CONFIG).isValid).toBe(false);

    const summary = summarizeTiles(
      [
        { sideA: 0, sideB: 0, isUncertain: false },
        { sideA: 6, sideB: 6, isUncertain: false },
        { sideA: 12, sideB: 1, isUncertain: true },
      ],
      { doubleBlankWorth60: true }
    );
    expect(summary).toEqual({
      totalPoints: 85,
      tileCount: 3,
      doubleBlankCount: 1,
      uncertainCount: 1,
    });
  });
});

describe('VisionPipeline accuracy across all demo scenarios', () => {
  const viewports = [
    { label: 'landscape 640x360', width: 640, height: 360, maxY: 0.72, minY: 0.18 },
    { label: 'desktop 640x778', width: 640, height: 778, maxY: 0.69, minY: 0.22 },
    { label: 'portrait 640x1280', width: 640, height: 1280, maxY: 0.69, minY: 0.23 },
  ];

  for (const vp of viewports) {
    for (const scenario of DEMO_SCENARIOS) {
      it(`detects "${scenario.name}" on ${vp.label} with 100% accuracy and clear HUD margins`, () => {
        const pipeline = new VisionPipeline();
        const buf = renderWalnutScenarioBuffer(scenario, vp.width, vp.height);
        const frame = pipeline.processImageData(buf, DEFAULT_VISION_CONFIG, DEFAULT_RULE_CONFIG);

        expect(frame.tileCount).toBe(scenario.expectedTileCount);
        expect(sortedPairs(frame.tiles)).toEqual(sortedPairs(scenario.tiles));
        expect(frame.totalPoints).toBe(scenario.expectedTotalPoints);
        expect(frame.doubleBlankCount).toBe(scenario.expectedDoubleBlankCount);
        expect(frame.uncertainCount).toBe(0);
        expect(frame.processingMs).toBeLessThan(150);

        for (const tile of frame.tiles) {
          for (const corner of tile.corners) {
            expect(corner.y / vp.height).toBeGreaterThanOrEqual(vp.minY);
            expect(corner.y / vp.height).toBeLessThanOrEqual(vp.maxY);
          }
        }
      });
    }
  }
});

describe('Edge cases: colors, backgrounds, rotations, dense pips, touching tiles', () => {
  it('detects every pip count 0 through 12 accurately in Mexican Train colors', () => {
    for (let n = 0; n <= 12; n++) {
      const pipeline = new VisionPipeline();
      const buf = createBuffer(400, 240, () => [58, 38, 24]);
      drawSyntheticTile(buf, {
        cx: 200,
        cy: 120,
        width: 170,
        height: 85,
        angleDeg: (n % 2 === 0 ? 1 : -1) * 6,
        sideA: n,
        sideB: 12 - n,
      });
      const frame = pipeline.processImageData(buf);
      expect(frame.tileCount).toBe(1);
      expect(sortedPairs(frame.tiles)).toEqual(sortedPairs([{ sideA: n, sideB: 12 - n }]));
    }
  });

  it('catches very pale lemon-yellow 6 pips on warm ivory tiles', () => {
    const pipeline = new VisionPipeline();
    const buf = createBuffer(480, 270, () => [62, 42, 26]);
    drawSyntheticTile(buf, {
      cx: 240,
      cy: 135,
      width: 180,
      height: 90,
      angleDeg: -5,
      sideA: 6,
      sideB: 6,
      overridePipColorA: [242, 224, 92], // pale lemon yellow
      overridePipColorB: [244, 218, 70], // bright pale yellow
    });
    const frame = pipeline.processImageData(buf);
    expect(frame.tileCount).toBe(1);
    expect(frame.tiles[0].sideA).toBe(6);
    expect(frame.tiles[0].sideB).toBe(6);
    expect(frame.totalPoints).toBe(12);
  });

  it('works on green felt, dark slate stone, and light patterned cloth', () => {
    const backgrounds: Array<{ name: string; fn: (x: number, y: number) => RGB }> = [
      { name: 'green felt', fn: (x, y) => [24 + ((x * 7 + y * 13) % 9), 96 + ((x + y) % 11), 54] },
      { name: 'dark slate', fn: (x, y) => [34 + ((x ^ y) % 12), 38 + ((x ^ y) % 10), 44 + ((x ^ y) % 10)] },
      {
        name: 'patterned cloth',
        fn: (x, y) => {
          const check = (Math.floor(x / 18) + Math.floor(y / 18)) % 2 === 0;
          return check ? [146, 134, 122] : [118, 102, 92];
        },
      },
    ];

    for (const bg of backgrounds) {
      const pipeline = new VisionPipeline();
      const buf = createBuffer(640, 360, bg.fn);
      drawSyntheticTile(buf, {
        cx: 200,
        cy: 180,
        width: 150,
        height: 75,
        angleDeg: 18,
        sideA: 0,
        sideB: 0,
      });
      drawSyntheticTile(buf, {
        cx: 450,
        cy: 180,
        width: 150,
        height: 75,
        angleDeg: -26,
        sideA: 12,
        sideB: 6,
      });
      const frame = pipeline.processImageData(buf);
      expect(frame.tileCount, bg.name).toBe(2);
      expect(sortedPairs(frame.tiles), bg.name).toEqual(['0|0', '12|6'.split('|').sort((a, b) => +a - +b).join('|')]);
      expect(frame.totalPoints, bg.name).toBe(78);
    }
  });

  it('splits two touching tiles laid end-to-end', () => {
    const pipeline = new VisionPipeline();
    const buf = createBuffer(640, 360, () => [50, 32, 22]);
    // Placed right up against each other with a thin dark seam between them
    drawSyntheticTile(buf, {
      cx: 245,
      cy: 180,
      width: 146,
      height: 74,
      angleDeg: 0,
      sideA: 4,
      sideB: 7,
      withShadow: false,
    });
    drawSyntheticTile(buf, {
      cx: 393,
      cy: 180,
      width: 146,
      height: 74,
      angleDeg: 0,
      sideA: 6,
      sideB: 2,
      withShadow: false,
    });
    const frame = pipeline.processImageData(buf);
    expect(frame.tileCount).toBe(2);
    expect(sortedPairs(frame.tiles)).toEqual(['2|6', '4|7']);
  });

  it('stabilizes noisy frames via tracker and supports manual override', () => {
    const pipeline = new VisionPipeline();
    const buf = renderWalnutScenarioBuffer(DEMO_SCENARIOS[1], 640, 360);
    const f1 = pipeline.processImageData(buf);
    const f2 = pipeline.processImageData(buf);
    expect(f2.tiles.length).toBe(f1.tiles.length);
    const first = f2.tiles[0];
    expect(first.stableFrames).toBeGreaterThanOrEqual(2);

    expect(pipeline.setOverride(first.id, 11, 12)).toBe(true);
    const f3 = pipeline.processImageData(buf);
    const overridden = f3.tiles.find((t) => t.id === first.id)!;
    expect(overridden.sideA).toBe(11);
    expect(overridden.sideB).toBe(12);
    expect(overridden.points).toBe(23);
    expect(overridden.manualOverride).toBe(true);

    // Turning off doubleBlankWorth60 changes 0|0 score from 60 to 0
    const fNo60 = pipeline.processImageData(buf, undefined, { doubleBlankWorth60: false });
    const db = fNo60.tiles.find((t) => t.isDoubleBlank)!;
    expect(db.points).toBe(0);
  });

  it('emits lighting warnings for too-dark and too-bright frames', () => {
    const pipeline = new VisionPipeline();
    const dark = createBuffer(320, 180, () => [18, 16, 15]);
    const bright = createBuffer(320, 180, () => [248, 246, 242]);
    expect(pipeline.processImageData(dark).lightingWarning).toBe('too-dark');
    expect(pipeline.processImageData(bright).lightingWarning).toBe('too-bright');
  });
});
