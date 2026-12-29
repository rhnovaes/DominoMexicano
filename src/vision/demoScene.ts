import { DEFAULT_RULE_CONFIG, RuleConfig } from './types';
import { scoreTile } from './scoring';

export interface DemoTileSpec {
  sideA: number;
  sideB: number;
  /** Normalized center X (0..1). */
  nx: number;
  /** Normalized center Y (0..1). */
  ny: number;
  /** Base rotation in degrees. */
  angleDeg: number;
  /** Scale multiplier relative to default tile width. */
  scale?: number;
}

export interface DemoScenario {
  id: string;
  name: string;
  description: string;
  classicBlack: boolean;
  tiles: DemoTileSpec[];
  expectedTotalPoints: number;
  expectedTileCount: number;
  expectedDoubleBlankCount: number;
}

/**
 * Authentic Mexican Train Double-12 color-coded pip palette.
 * Includes vibrant yellow for 6s to thoroughly stress-test pale pip detection.
 */
export const MEXICAN_TRAIN_PIP_COLORS: Record<number, string> = {
  0: 'transparent',
  1: '#1d4ed8', // cobalt blue
  2: '#15803d', // emerald green
  3: '#dc2626', // crimson red
  4: '#c2410c', // burnt orange / brown
  5: '#0284c7', // sky/cyan blue
  6: '#eab308', // golden yellow (critical test case on ivory!)
  7: '#9333ea', // purple / magenta
  8: '#0f766e', // teal / dark green
  9: '#312e81', // deep navy / indigo
  10: '#2563eb', // royal blue
  11: '#b91c1c', // dark ruby red
  12: '#334155', // dark slate
};

export const CLASSIC_BLACK_PIP_COLOR = '#1b1b1e';

/**
 * Normalized pip positions inside one square domino half ([0, 1] x [0, 1]).
 * Carefully padded from edges & center divider so even dense 12-pip tiles are crisp.
 */
export const PIP_LAYOUTS: Record<number, ReadonlyArray<readonly [number, number]>> = {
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
    [0.26, 0.2],
    [0.74, 0.2],
    [0.26, 0.5],
    [0.74, 0.5],
    [0.26, 0.8],
    [0.74, 0.8],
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
    [0.29, 0.5],
    [0.71, 0.5],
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
    [0.24, 0.5],
    [0.5, 0.5],
    [0.76, 0.5],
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

function computeScenarioTotals(
  tiles: DemoTileSpec[],
  rules: RuleConfig = DEFAULT_RULE_CONFIG
): { total: number; doubleBlanks: number } {
  let total = 0;
  let doubleBlanks = 0;
  for (const t of tiles) {
    const res = scoreTile(t.sideA, t.sideB, rules);
    total += res.points;
    if (res.isDoubleBlank) doubleBlanks++;
  }
  return { total, doubleBlanks };
}

function makeScenario(
  id: string,
  name: string,
  description: string,
  classicBlack: boolean,
  tiles: DemoTileSpec[]
): DemoScenario {
  const { total, doubleBlanks } = computeScenarioTotals(tiles, DEFAULT_RULE_CONFIG);
  return {
    id,
    name,
    description,
    classicBlack,
    tiles,
    expectedTotalPoints: total,
    expectedTileCount: tiles.length,
    expectedDoubleBlankCount: doubleBlanks,
  };
}

export const DEMO_SCENARIOS: DemoScenario[] = [
  makeScenario(
    'mao-completa',
    'Mão Completa',
    'Mistura realista com duplo branco (60 pts), 12|11 denso e 6|6 amarelo.',
    false,
    [
      { sideA: 0, sideB: 0, nx: 0.24, ny: 0.29, angleDeg: -5 },
      { sideA: 12, sideB: 11, nx: 0.76, ny: 0.29, angleDeg: 4 },
      { sideA: 6, sideB: 6, nx: 0.5, ny: 0.45, angleDeg: -3 },
      { sideA: 3, sideB: 8, nx: 0.24, ny: 0.61, angleDeg: 6 },
      { sideA: 1, sideB: 4, nx: 0.76, ny: 0.61, angleDeg: -5 },
    ]
  ),
  makeScenario(
    'duplo-branco',
    'Duplo Branco (60 pts)',
    'Destaque para a regra especial 0|0 = 60 pontos ao lado de 2|5 e 9|0.',
    false,
    [
      { sideA: 0, sideB: 0, nx: 0.5, ny: 0.32, angleDeg: -2, scale: 1.12 },
      { sideA: 2, sideB: 5, nx: 0.27, ny: 0.59, angleDeg: 7 },
      { sideA: 9, sideB: 0, nx: 0.73, ny: 0.59, angleDeg: -6 },
    ]
  ),
  makeScenario(
    'alta-pontuacao',
    'Alta Pontuação',
    'Teste extremo com 12|12, 10|11, 9|8, 7|6 e 6|5 (muitos pontos e amarelos).',
    false,
    [
      { sideA: 12, sideB: 12, nx: 0.24, ny: 0.29, angleDeg: -3 },
      { sideA: 10, sideB: 11, nx: 0.76, ny: 0.29, angleDeg: 4 },
      { sideA: 9, sideB: 8, nx: 0.5, ny: 0.45, angleDeg: -2 },
      { sideA: 7, sideB: 6, nx: 0.24, ny: 0.61, angleDeg: 4 },
      { sideA: 6, sideB: 5, nx: 0.76, ny: 0.61, angleDeg: -5 },
    ]
  ),
  makeScenario(
    'classico-preto',
    'Clássico Preto',
    'Conjunto tradicional com pintas pretas, incluindo duplo branco 0|0.',
    true,
    [
      { sideA: 0, sideB: 0, nx: 0.28, ny: 0.31, angleDeg: 5 },
      { sideA: 6, sideB: 4, nx: 0.72, ny: 0.31, angleDeg: -4 },
      { sideA: 5, sideB: 3, nx: 0.28, ny: 0.58, angleDeg: -5 },
      { sideA: 2, sideB: 1, nx: 0.72, ny: 0.58, angleDeg: 6 },
    ]
  ),
];

// Cached procedural walnut table texture to keep live rendering blazing fast
let woodCacheCanvas: HTMLCanvasElement | null = null;
let woodCacheW = 0;
let woodCacheH = 0;

function getWalnutTexture(width: number, height: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (woodCacheCanvas && woodCacheW === width && woodCacheH === height) {
    return woodCacheCanvas;
  }

  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  // Rich warm walnut wood base gradient
  const baseGrad = ctx.createLinearGradient(0, 0, width, height);
  baseGrad.addColorStop(0, '#4c3220');
  baseGrad.addColorStop(0.5, '#3d2718');
  baseGrad.addColorStop(1, '#2c1b10');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle plank seams
  const plankCount = 5;
  const plankH = height / plankCount;
  for (let p = 0; p < plankCount; p++) {
    const py = p * plankH;
    const toneShift = (p % 2 === 0 ? 1 : -1) * 7;
    ctx.fillStyle =
      toneShift > 0 ? 'rgba(255, 200, 140, 0.04)' : 'rgba(10, 5, 2, 0.07)';
    ctx.fillRect(0, py, width, plankH);

    // Subtle wood grain waves
    ctx.strokeStyle = 'rgba(22, 11, 5, 0.22)';
    ctx.lineWidth = 1.4;
    for (let g = 0; g < 18; g++) {
      const gy = py + ((g + 0.5) / 18) * plankH;
      ctx.beginPath();
      for (let x = 0; x <= width; x += 24) {
        const wave = Math.sin(x * 0.011 + p * 2.1 + g * 0.7) * 3.5;
        if (x === 0) ctx.moveTo(x, gy + wave);
        else ctx.lineTo(x, gy + wave);
      }
      ctx.stroke();
    }

    if (p > 0) {
      ctx.fillStyle = 'rgba(14, 7, 3, 0.45)';
      ctx.fillRect(0, py - 1, width, 2);
    }
  }

  // Soft overhead table spotlight vignette
  const vig = ctx.createRadialGradient(
    width * 0.5,
    height * 0.46,
    width * 0.1,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.72
  );
  vig.addColorStop(0, 'rgba(255, 232, 195, 0.11)');
  vig.addColorStop(0.65, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(1, 'rgba(0, 0, 0, 0.42)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);

  woodCacheCanvas = c;
  woodCacheW = width;
  woodCacheH = height;
  return c;
}

function traceRoundedRect(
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

function drawDominoTile(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  tileW: number,
  tileH: number,
  angleRad: number,
  sideA: number,
  sideB: number,
  classicBlack: boolean,
  glarePhase: number
): void {
  const hw = tileW * 0.5;
  const hh = tileH * 0.5;
  const cornerR = tileH * 0.13;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angleRad);

  // Soft contact drop shadow
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.52)';
  ctx.shadowBlur = tileH * 0.24;
  ctx.shadowOffsetX = tileH * 0.05;
  ctx.shadowOffsetY = tileH * 0.09;
  traceRoundedRect(ctx, -hw, -hh, tileW, tileH, cornerR);
  ctx.fillStyle = '#d4cab8';
  ctx.fill();
  ctx.restore();

  // Slightly thicker ivory bottom bevel
  traceRoundedRect(ctx, -hw, -hh + 2, tileW, tileH, cornerR);
  ctx.fillStyle = '#c8bca6';
  ctx.fill();

  // Main warm ivory tile face
  const faceGrad = ctx.createLinearGradient(-hw, -hh, hw, hh);
  faceGrad.addColorStop(0, '#f8f3e8');
  faceGrad.addColorStop(0.5, '#f2ebdc');
  faceGrad.addColorStop(1, '#e6dcc8');
  traceRoundedRect(ctx, -hw, -hh, tileW, tileH, cornerR);
  ctx.fillStyle = faceGrad;
  ctx.fill();

  // Subtle rim highlight
  ctx.lineWidth = Math.max(1, tileH * 0.018);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
  ctx.stroke();

  // Center recessed divider groove
  const grooveH = tileH * 0.84;
  const grooveW = Math.max(1.5, tileH * 0.025);
  ctx.fillStyle = '#4a4339';
  ctx.fillRect(-grooveW * 0.5, -grooveH * 0.5, grooveW, grooveH);

  // Gleaming brass center spinner pin
  const pinR = tileH * 0.058;
  const pinGrad = ctx.createRadialGradient(-pinR * 0.3, -pinR * 0.3, 0, 0, 0, pinR);
  pinGrad.addColorStop(0, '#fff3b0');
  pinGrad.addColorStop(0.55, '#d4af37');
  pinGrad.addColorStop(1, '#856514');
  ctx.beginPath();
  ctx.arc(0, 0, pinR, 0, Math.PI * 2);
  ctx.fillStyle = pinGrad;
  ctx.fill();
  ctx.lineWidth = 0.8;
  ctx.strokeStyle = 'rgba(50, 36, 8, 0.6)';
  ctx.stroke();

  // Render pips on each half
  const drawHalfPips = (count: number, offsetX: number) => {
    const coords = PIP_LAYOUTS[count] ?? [];
    if (coords.length === 0) return;

    const color = classicBlack
      ? CLASSIC_BLACK_PIP_COLOR
      : MEXICAN_TRAIN_PIP_COLORS[count] ?? CLASSIC_BLACK_PIP_COLOR;

    const halfPad = tileH * 0.11;
    const innerSpan = hh * 2 - halfPad * 2;
    const halfLeft = offsetX - hh + halfPad;
    const top = -hh + halfPad;
    const pipR = count >= 10 ? tileH * 0.056 : tileH * 0.068;

    for (let i = 0; i < coords.length; i++) {
      const [nx, ny] = coords[i];
      const px = halfLeft + nx * innerSpan;
      const py = top + ny * innerSpan;

      // Subtle recessed rim around pip
      ctx.beginPath();
      ctx.arc(px, py, pipR + 0.6, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(30, 24, 18, 0.18)';
      ctx.fill();

      // Main colored pip dot
      ctx.beginPath();
      ctx.arc(px, py, pipR, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();

      // Tiny inner specular dot for glossy enamel feel
      ctx.beginPath();
      ctx.arc(px - pipR * 0.28, py - pipR * 0.28, pipR * 0.22, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.fill();
    }
  };

  drawHalfPips(sideA, -hw * 0.5);
  drawHalfPips(sideB, hw * 0.5);

  // Subtle moving specular glare sheen (tests glare rejection without obscuring pips)
  ctx.save();
  traceRoundedRect(ctx, -hw, -hh, tileW, tileH, cornerR);
  ctx.clip();
  const glareX = Math.sin(glarePhase) * hw * 1.1;
  const sheen = ctx.createLinearGradient(glareX - tileH * 0.5, -hh, glareX + tileH * 0.5, hh);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0)');
  sheen.addColorStop(0.5, 'rgba(255, 253, 244, 0.14)');
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(-hw, -hh, tileW, tileH);
  ctx.restore();

  ctx.restore();
}

export interface RenderDemoOptions {
  /** Disable handheld camera drift for static snapshots or deterministic tests. */
  disableDrift?: boolean;
  /** Disable subtle moving specular glare sheen. */
  disableGlare?: boolean;
}

/**
 * Renders a realistic, animated Mexican Train Double-12 tabletop demo scene onto
 * a CanvasRenderingContext2D.
 */
export function renderDemoScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  scenario: DemoScenario,
  timeSeconds: number,
  options: RenderDemoOptions = {}
): void {
  const driftX = options.disableDrift ? 0 : Math.sin(timeSeconds * 0.7) * width * 0.008;
  const driftY = options.disableDrift ? 0 : Math.cos(timeSeconds * 0.55) * height * 0.009;
  const driftAngle = options.disableDrift ? 0 : Math.sin(timeSeconds * 0.45) * 0.008;

  // Draw walnut wood table background
  const tex = getWalnutTexture(width, height);
  if (tex) {
    ctx.drawImage(tex, 0, 0);
  } else {
    ctx.fillStyle = '#3d2718';
    ctx.fillRect(0, 0, width, height);
  }

  ctx.save();
  ctx.translate(width * 0.5 + driftX, height * 0.5 + driftY);
  ctx.rotate(driftAngle);
  ctx.translate(-width * 0.5, -height * 0.5);

  const baseTileW = Math.min(width * 0.28, height * 0.34);

  for (let i = 0; i < scenario.tiles.length; i++) {
    const t = scenario.tiles[i];
    const scale = t.scale ?? 1;
    const tileW = baseTileW * scale;
    const tileH = tileW * 0.5;
    const cx = t.nx * width;
    const cy = t.ny * height;
    const angleRad = (t.angleDeg * Math.PI) / 180;
    const glarePhase = options.disableGlare ? -10 : timeSeconds * 0.55 + i * 1.3;

    drawDominoTile(
      ctx,
      cx,
      cy,
      tileW,
      tileH,
      angleRad,
      t.sideA,
      t.sideB,
      scenario.classicBlack,
      glarePhase
    );
  }

  ctx.restore();
}
