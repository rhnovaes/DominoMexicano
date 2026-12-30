import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RULE_CONFIG,
  PixelBuffer,
  detectFrame,
  scoreTile,
  summarizeTiles,
} from '../index';

const PIP_LAYOUTS: Record<number, ReadonlyArray<readonly [number, number]>> = {
  0: [],
  1: [[0.5, 0.5]],
  2: [
    [0.26, 0.26],
    [0.74, 0.74],
  ],
  3: [
    [0.24, 0.24],
    [0.5, 0.5],
    [0.76, 0.76],
  ],
  4: [
    [0.26, 0.26],
    [0.74, 0.26],
    [0.26, 0.74],
    [0.74, 0.74],
  ],
  5: [
    [0.25, 0.25],
    [0.75, 0.25],
    [0.5, 0.5],
    [0.25, 0.75],
    [0.75, 0.75],
  ],
  6: [
    [0.24, 0.2],
    [0.5, 0.2],
    [0.76, 0.2],
    [0.24, 0.8],
    [0.5, 0.8],
    [0.76, 0.8],
  ],
  7: [
    [0.24, 0.2],
    [0.76, 0.2],
    [0.24, 0.5],
    [0.5, 0.5],
    [0.76, 0.5],
    [0.24, 0.8],
    [0.76, 0.8],
  ],
  8: [
    [0.23, 0.2],
    [0.5, 0.2],
    [0.77, 0.2],
    [0.23, 0.5],
    [0.77, 0.5],
    [0.23, 0.8],
    [0.5, 0.8],
    [0.77, 0.8],
  ],
  9: [
    [0.22, 0.2],
    [0.5, 0.2],
    [0.78, 0.2],
    [0.22, 0.5],
    [0.5, 0.5],
    [0.78, 0.5],
    [0.22, 0.8],
    [0.5, 0.8],
    [0.78, 0.8],
  ],
  10: [
    [0.19, 0.2],
    [0.4, 0.2],
    [0.6, 0.2],
    [0.81, 0.2],
    [0.19, 0.5],
    [0.81, 0.5],
    [0.19, 0.8],
    [0.4, 0.8],
    [0.6, 0.8],
    [0.81, 0.8],
  ],
  11: [
    [0.19, 0.2],
    [0.4, 0.2],
    [0.6, 0.2],
    [0.81, 0.2],
    [0.22, 0.5],
    [0.5, 0.5],
    [0.78, 0.5],
    [0.19, 0.8],
    [0.4, 0.8],
    [0.6, 0.8],
    [0.81, 0.8],
  ],
  12: [
    [0.19, 0.2],
    [0.4, 0.2],
    [0.6, 0.2],
    [0.81, 0.2],
    [0.19, 0.5],
    [0.4, 0.5],
    [0.6, 0.5],
    [0.81, 0.5],
    [0.19, 0.8],
    [0.4, 0.8],
    [0.6, 0.8],
    [0.81, 0.8],
  ],
};

function makeBuffer(w: number, h: number, bg: [number, number, number]): PixelBuffer {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = bg[0];
    data[i * 4 + 1] = bg[1];
    data[i * 4 + 2] = bg[2];
    data[i * 4 + 3] = 255;
  }
  return { data, width: w, height: h };
}

interface SynthTile {
  cx: number;
  cy: number;
  tileW: number;
  tileH: number;
  angleRad: number;
  sideA: number;
  sideB: number;
  colorA: [number, number, number];
  colorB: [number, number, number];
  glossy?: boolean;
  blackBar?: boolean;
  touchingYellow?: boolean;
}

function drawSynthTile(buf: PixelBuffer, t: SynthTile): void {
  const { width: w, height: h, data } = buf;
  const cos = Math.cos(t.angleRad);
  const sin = Math.sin(t.angleRad);
  const hw = t.tileW * 0.5;
  const hh = t.tileH * 0.5;
  const boundR = Math.hypot(hw, hh) + 4;
  const x0 = Math.max(0, Math.floor(t.cx - boundR));
  const x1 = Math.min(w - 1, Math.ceil(t.cx + boundR));
  const y0 = Math.max(0, Math.floor(t.cy - boundR));
  const y1 = Math.min(h - 1, Math.ceil(t.cy + boundR));

  const barLen = t.tileH * 0.81;
  const barThick = t.tileH * 0.095;
  const ivory: [number, number, number] = [212, 200, 182];

  const pipRForCount = (cnt: number) =>
    t.touchingYellow
      ? t.tileH * 0.12
      : cnt >= 10
        ? t.tileH * 0.072
        : t.tileH * 0.095;

  const halfA = PIP_LAYOUTS[t.sideA] ?? [];
  const halfB = PIP_LAYOUTS[t.sideB] ?? [];
  const rA = pipRForCount(t.sideA);
  const rB = pipRForCount(t.sideB);

  const halfMargin = t.tileH * 0.09;
  const innerSpan = hw - barThick * 0.5 - halfMargin * 2;
  const vertSpan = t.tileH - halfMargin * 2;

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x - t.cx;
      const dy = y - t.cy;
      const lx = dx * cos + dy * sin;
      const ly = -dx * sin + dy * cos;
      if (Math.abs(lx) > hw || Math.abs(ly) > hh) continue;

      let rgb: [number, number, number] = ivory;

      // Solid black divider bar
      if (
        (t.blackBar ?? true) &&
        Math.abs(lx) <= barThick * 0.5 &&
        Math.abs(ly) <= barLen * 0.5
      ) {
        rgb = [14, 14, 14];
      } else {
        // Side A (lx < 0)
        if (lx < -barThick * 0.5) {
          for (const [px, py] of halfA) {
            const pcx = -barThick * 0.5 - halfMargin - (1 - px) * innerSpan;
            const pcy = -hh + halfMargin + py * vertSpan;
            const d = Math.hypot(lx - pcx, ly - pcy);
            if (d <= rA) {
              if (t.glossy && d <= rA * 0.25) {
                rgb = [245, 240, 232]; // specular white dome dot
              } else {
                rgb = t.colorA;
              }
              break;
            }
          }
        } else if (lx > barThick * 0.5) {
          for (const [px, py] of halfB) {
            const pcx = barThick * 0.5 + halfMargin + px * innerSpan;
            const pcy = -hh + halfMargin + py * vertSpan;
            const d = Math.hypot(lx - pcx, ly - pcy);
            if (d <= rB) {
              if (t.glossy && d <= rB * 0.25) {
                rgb = [245, 240, 232];
              } else {
                rgb = t.colorB;
              }
              break;
            }
          }
        }
      }

      const idx = (y * w + x) * 4;
      data[idx] = rgb[0];
      data[idx + 1] = rgb[1];
      data[idx + 2] = rgb[2];
    }
  }
}

describe('Mexican Train scoring rules', () => {
  it('scores double-blank (0|0) as 60 points by default and 0 when disabled', () => {
    expect(scoreTile(0, 0, DEFAULT_RULE_CONFIG)).toEqual({
      points: 60,
      isDoubleBlank: true,
      isValid: true,
    });
    expect(scoreTile(0, 0, { doubleBlankWorth60: false })).toEqual({
      points: 0,
      isDoubleBlank: true,
      isValid: true,
    });
  });

  it('summarizes totals cleanly', () => {
    const s = summarizeTiles(
      [
        { sideA: 0, sideB: 0, isUncertain: false },
        { sideA: 12, sideB: 11, isUncertain: false },
        { sideA: 6, sideB: 6, isUncertain: false },
      ],
      DEFAULT_RULE_CONFIG
    );
    expect(s).toEqual({
      totalPoints: 95,
      tileCount: 3,
      doubleBlankCount: 1,
      uncertainCount: 0,
    });
  });
});

describe('Table-agnostic divider-bar CV detection', () => {
  it('detects dominoes on a LIGHT sage/glass table with solid black bar (incl. 0|0 = 60)', () => {
    const buf = makeBuffer(768, 768, [178, 178, 158]); // pale glass table!
    drawSynthTile(buf, {
      cx: 190,
      cy: 210,
      tileW: 196,
      tileH: 96,
      angleRad: -0.1,
      sideA: 0,
      sideB: 0,
      colorA: [0, 0, 0],
      colorB: [0, 0, 0],
      blackBar: true,
    });
    drawSynthTile(buf, {
      cx: 480,
      cy: 220,
      tileW: 196,
      tileH: 96,
      angleRad: 0.08,
      sideA: 1,
      sideB: 6,
      colorA: [195, 32, 32],
      colorB: [215, 162, 18],
      glossy: true,
      blackBar: true,
    });
    drawSynthTile(buf, {
      cx: 210,
      cy: 480,
      tileW: 196,
      tileH: 96,
      angleRad: 0.35,
      sideA: 12,
      sideB: 11,
      colorA: [28, 108, 130],
      colorB: [18, 18, 22],
      glossy: true,
      blackBar: true,
    });
    drawSynthTile(buf, {
      cx: 500,
      cy: 490,
      tileW: 196,
      tileH: 96,
      angleRad: -0.25,
      sideA: 10,
      sideB: 0,
      colorA: [204, 114, 16],
      colorB: [0, 0, 0],
      glossy: true,
      blackBar: true,
    });

    const frame = detectFrame(buf);
    expect(frame.tileCount).toBe(4);
    expect(frame.doubleBlankCount).toBe(1);
    expect(frame.uncertainCount).toBe(0);
    expect(frame.totalPoints).toBe(60 + 7 + 23 + 10);
  });

  it('detects every pip count 0 through 12 accurately in arbitrary colors', () => {
    const colors: Array<[number, number, number]> = [
      [190, 35, 35],
      [25, 115, 45],
      [210, 155, 18],
      [102, 42, 148],
      [24, 96, 128],
      [204, 108, 16],
      [18, 20, 24],
    ];
    for (let pips = 0; pips <= 12; pips++) {
      const buf = makeBuffer(420, 260, [170, 170, 152]);
      const col = colors[pips % colors.length];
      drawSynthTile(buf, {
        cx: 210,
        cy: 130,
        tileW: 210,
        tileH: 102,
        angleRad: 0.05,
        sideA: pips,
        sideB: 0,
        colorA: col,
        colorB: col,
        glossy: true,
        blackBar: true,
      });
      const frame = detectFrame(buf);
      expect(frame.tileCount, `tileCount for pips=${pips}`).toBe(1);
      const t = frame.tiles[0];
      const pair = [t.sideA, t.sideB].sort((a, b) => a - b);
      expect(pair, `pips=${pips}`).toEqual([0, pips]);
    }
  });

  it('still works on a DARK walnut table with different colors and double-blank rule toggle', () => {
    const buf = makeBuffer(640, 420, [52, 34, 22]); // dark wood table
    drawSynthTile(buf, {
      cx: 180,
      cy: 210,
      tileW: 196,
      tileH: 96,
      angleRad: 0,
      sideA: 0,
      sideB: 0,
      colorA: [0, 0, 0],
      colorB: [0, 0, 0],
      blackBar: true,
    });
    drawSynthTile(buf, {
      cx: 450,
      cy: 210,
      tileW: 196,
      tileH: 96,
      angleRad: -0.15,
      sideA: 8,
      sideB: 9,
      colorA: [28, 72, 42],
      colorB: [108, 44, 146],
      glossy: true,
      blackBar: true,
    });

    const onFrame = detectFrame(buf, undefined, { doubleBlankWorth60: true });
    expect(onFrame.tileCount).toBe(2);
    expect(onFrame.totalPoints).toBe(60 + 17);

    const offFrame = detectFrame(buf, undefined, { doubleBlankWorth60: false });
    expect(offFrame.totalPoints).toBe(17);
  });
});

import {
  ScoredTileCandidate,
  TileCandidate,
  computeObbOverlap,
  resolveOverlappingCandidates,
} from '../index';

function makeObb(
  cx: number,
  cy: number,
  width: number,
  height: number,
  angleRad: number
): TileCandidate {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const nx = -sin;
  const ny = cos;
  const hw = width * 0.5;
  const hh = height * 0.5;
  return {
    center: { x: cx, y: cy },
    width,
    height,
    angle: angleRad,
    corners: [
      { x: cx - hw * cos - hh * nx, y: cy - hw * sin - hh * ny },
      { x: cx + hw * cos - hh * nx, y: cy + hw * sin - hh * ny },
      { x: cx + hw * cos + hh * nx, y: cy + hw * sin + hh * ny },
      { x: cx - hw * cos + hh * nx, y: cy - hw * sin + hh * ny },
    ],
    fillRatio: 0.85,
    areaRatio: 0.05,
  };
}

describe('Seam / bridge phantom rejection & duplicate tile suppression', () => {
  it('computes exact oriented-rectangle overlap metrics', () => {
    const a = makeObb(100, 100, 200, 100, 0);
    const identical = makeObb(100, 100, 200, 100, 0);
    const disjoint = makeObb(100, 210, 200, 100, 0);
    expect(computeObbOverlap(a, identical).iou).toBeCloseTo(1, 4);
    expect(computeObbOverlap(a, disjoint).intersectionArea).toBeCloseTo(0, 4);
  });

  it('rejects a phantom perpendicular seam tile straddling 3|9 and 4|0 even if seam bar is pitch black', () => {
    const buf = makeBuffer(560, 440, [182, 182, 166]); // light table
    // Top tile: 3 | 9
    drawSynthTile(buf, {
      cx: 260,
      cy: 148,
      tileW: 200,
      tileH: 98,
      angleRad: 0,
      sideA: 3,
      sideB: 9,
      colorA: [28, 105, 42],
      colorB: [96, 48, 148],
      glossy: true,
      blackBar: true,
    });
    // Bottom tile: 4 | 0 (touching right below 3|9 with a small gap)
    drawSynthTile(buf, {
      cx: 260,
      cy: 256,
      tileW: 200,
      tileH: 98,
      angleRad: 0,
      sideA: 4,
      sideB: 0,
      colorA: [65, 72, 54],
      colorB: [0, 0, 0],
      glossy: true,
      blackBar: true,
    });

    // Inject an explicit dark shadow seam right in the gap between 3|9's right half
    // and 4|0's blank right half — exact reproduction of the user's screenshot bug!
    for (let y = 197; y <= 206; y++) {
      for (let x = 272; x <= 346; x++) {
        const idx = (y * buf.width + x) * 4;
        buf.data[idx] = 16;
        buf.data[idx + 1] = 16;
        buf.data[idx + 2] = 16;
      }
    }

    const frame = detectFrame(buf);
    expect(frame.tileCount).toBe(2);
    expect(frame.totalPoints).toBe(16); // 3+9 (12) + 4+0 (4) — NO phantom 8|0!
    const pairs = frame.tiles
      .map((t) => [Math.min(t.sideA, t.sideB), Math.max(t.sideA, t.sideB)])
      .sort((a, b) => a[0] - b[0]);
    expect(pairs).toEqual([
      [0, 4],
      [3, 9],
    ]);
  });

  it('rejects duplicate detections of the same physical tile (bar + shifted body fallback)', () => {
    const items: ScoredTileCandidate[] = [
      {
        candidate: makeObb(200, 200, 200, 98, 0),
        quality: 1.25,
        barStart: { x: 200, y: 160 },
        barEnd: { x: 200, y: 240 },
        source: 'bar',
      },
      // Shifted duplicate of same tile from fallback segmentation
      {
        candidate: makeObb(218, 204, 194, 96, 0.04),
        quality: 0.65,
        source: 'body',
      },
      // Another real adjacent tile touching edge-to-edge
      {
        candidate: makeObb(200, 302, 200, 98, 0),
        quality: 1.22,
        barStart: { x: 200, y: 262 },
        barEnd: { x: 200, y: 342 },
        source: 'bar',
      },
    ];

    const kept = resolveOverlappingCandidates(items);
    expect(kept.length).toBe(2);
    expect(kept.some((c) => Math.abs(c.center.y - 200) < 5)).toBe(true);
    expect(kept.some((c) => Math.abs(c.center.y - 302) < 5)).toBe(true);
  });

  it('rejects a phantom bridge tile even if its seam bar scores high quality', () => {
    const topReal = makeObb(200, 150, 200, 98, 0);
    const botReal = makeObb(200, 254, 200, 98, 0);
    const phantomSeam = makeObb(258, 202, 165, 82, Math.PI / 2);

    const items: ScoredTileCandidate[] = [
      {
        candidate: topReal,
        quality: 1.1,
        barStart: { x: 200, y: 112 },
        barEnd: { x: 200, y: 188 },
        source: 'bar',
      },
      {
        candidate: botReal,
        quality: 1.1,
        barStart: { x: 200, y: 216 },
        barEnd: { x: 200, y: 292 },
        source: 'bar',
      },
      // Artificially high quality phantom seam straddling both real tiles!
      {
        candidate: phantomSeam,
        quality: 1.35,
        barStart: { x: 224, y: 202 },
        barEnd: { x: 292, y: 202 },
        source: 'bar',
      },
    ];

    const kept = resolveOverlappingCandidates(items);
    expect(kept.length).toBe(2);
    expect(kept.every((c) => Math.abs(c.angle) < 0.1)).toBe(true);
  });

  it('prevents double-counting a single tile whose divider bar is slightly split by glare', () => {
    const buf = makeBuffer(520, 320, [175, 175, 158]);
    drawSynthTile(buf, {
      cx: 260,
      cy: 160,
      tileW: 220,
      tileH: 108,
      angleRad: 0,
      sideA: 7,
      sideB: 5,
      colorA: [18, 18, 22],
      colorB: [22, 34, 88],
      glossy: true,
      blackBar: true,
    });
    // Add a thin specular glare stripe cutting partway across the center bar
    for (let y = 156; y <= 164; y++) {
      for (let x = 252; x <= 268; x++) {
        const idx = (y * buf.width + x) * 4;
        buf.data[idx] = 212;
        buf.data[idx + 1] = 200;
        buf.data[idx + 2] = 182;
      }
    }

    const frame = detectFrame(buf);
    expect(frame.tileCount).toBeLessThanOrEqual(1);
  });
});

describe('Crowded hands on a mobile camera', () => {
  // Approximate positions and rotations from a hand of touching dominoes.
  const layout = [
    [267, 256, 27, 8, 5], [520, 329, -48, 7, 8],
    [124, 385, 0, 12, 5], [324, 384, 0, 1, 6], [644, 422, 54, 0, 0],
    [101, 549, 89, 8, 8], [326, 482, 0, 8, 9], [578, 496, 54, 11, 11],
    [252, 582, 0, 10, 0], [524, 588, 54, 4, 2], [451, 658, 54, 12, 12],
    [371, 736, 48, 0, 11], [228, 737, 46, 11, 3],
  ];

  it.each([1, 0.55, 0.36])('finds each divider once at scale %s', (scale) => {
    const buf = makeBuffer(768, 1024, [178, 174, 149]);
    for (const [x, y, degrees, sideA, sideB] of layout) {
      drawSynthTile(buf, {
        cx: x * scale, cy: y * scale, angleRad: degrees * Math.PI / 180,
        tileW: 196 * scale, tileH: 95 * scale, sideA, sideB,
        colorA: [20, 36, 32], colorB: [32, 45, 84], glossy: true,
      });
    }
    const frame = detectFrame(buf);
    expect(frame.tileCount).toBe(layout.length);
    for (const [x, y, , a, b] of layout) {
      const matches = frame.tiles.filter(t => Math.hypot(t.center.x / scale - x, t.center.y / scale - y) < 8);
      expect(matches).toHaveLength(1);
      expect([matches[0].sideA, matches[0].sideB].sort()).toEqual([a, b].sort());
    }
  });

  it('keeps all 40 small tiles in a tightly packed grid', () => {
    const buf = makeBuffer(768, 1024, [170, 166, 150]);
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 5; col++) {
        drawSynthTile(buf, {
          cx: 184 + col * 100, cy: 310 + row * 51, angleRad: 0,
          tileW: 96, tileH: 48, sideA: row, sideB: col + 1,
          colorA: [20, 36, 32], colorB: [32, 45, 84],
        });
      }
    }
    const frame = detectFrame(buf);
    expect(frame.tileCount).toBe(40);
    expect(frame.totalPoints).toBe(260);
  });

  it('counts a single edge-to-edge thin divider only once', () => {
    const buf = makeBuffer(640, 480, [40, 40, 40]);
    for (let y = 192; y < 288; y++) {
      for (let x = 222; x < 418; x++) {
        const i = (y * buf.width + x) * 4;
        buf.data.fill(x >= 318 && x < 322 ? 10 : 247, i, i + 3);
      }
    }
    expect(detectFrame(buf)).toMatchObject({ tileCount: 1, totalPoints: 60 });
  });
});

describe('Perspective and sampling', () => {
  // The projection compresses the vertical direction and shears both axes.
  // Its inverse is independent of the detector and the pip colors.
  function project(source: PixelBuffer, shift: number, compression: number): PixelBuffer {
    const { width, height } = source;
    const result = makeBuffer(width, height, [165, 160, 150]);
    for (let y = 0; y < height; y++) {
      const v = (y - height / 2) / compression;
      const sy = Math.round(height / 2 + v);
      if (sy < 0 || sy >= height) continue;
      for (let x = 0; x < width; x++) {
        const sx = Math.round(x - shift - v * 0.24);
        if (sx < 0 || sx >= width) continue;
        const i = (sy * width + sx) * 4;
        const j = (y * width + x) * 4;
        for (let k = 0; k < 3; k++) result.data[j + k] = source.data[i + k];
      }
    }
    return result;
  }

  it.each([0, 1, 3])('reads touching monochrome tiles under shear at shift %i', shift => {
    const source = makeBuffer(1280, 840, [165, 160, 150]);
    const faces = [[0, 11], [7, 10], [12, 4]];
    faces.forEach(([sideA, sideB], index) => {
      drawSynthTile(source, {
        cx: 640, cy: 300 + 120 * index, tileW: 240, tileH: 120,
        angleRad: 0, sideA, sideB, colorA: [24, 24, 24], colorB: [24, 24, 24],
      });
    });
    const frame = detectFrame(project(source, shift, 0.68));
    const tiles = frame.tiles.sort((a, b) => a.center.y - b.center.y);
    expect(tiles.map(t => [t.sideA, t.sideB])).toEqual(faces);
    expect(tiles[0].corners[3].x - tiles[0].corners[0].x).toBeGreaterThan(15);
    expect(tiles[2].pipDotsA).toHaveLength(12);
  });

  it('keeps a sparse double blank with no ellipse evidence', () => {
    const source = makeBuffer(820, 600, [180, 176, 160]);
    drawSynthTile(source, {
      cx: 405, cy: 295, tileW: 160, tileH: 80, angleRad: 0.61,
      sideA: 0, sideB: 0, colorA: [0, 0, 0], colorB: [0, 0, 0],
    });
    expect(detectFrame(source)).toMatchObject({ tileCount: 1, totalPoints: 60 });
  });
});
