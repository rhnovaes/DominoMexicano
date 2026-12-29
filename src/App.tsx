import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { Pause, RefreshCw, Sparkles } from 'lucide-react';
import {
  DEMO_SCENARIOS,
  VisionPipeline,
  renderDemoScene,
  scoreTile,
  summarizeTiles,
  type DetectedTile,
  type DetectionFrame,
  type Point,
  type VisionConfig,
} from './vision';
import { useCamera } from './hooks/useCamera';
import { useStorage } from './hooks/useStorage';
import {
  feedbackClear,
  feedbackError,
  feedbackLock,
  feedbackSave,
  feedbackTap,
  unlockAudio,
} from './utils/audioHaptics';
import { TopBar, type HudStatusKind } from './components/TopBar';
import { ScoreDock } from './components/ScoreDock';
import { TileSheet } from './components/TileSheet';
import { HistorySheet } from './components/HistorySheet';
import { SettingsSheet } from './components/SettingsSheet';
import { WelcomeOverlay } from './components/WelcomeOverlay';
import { ToastContainer, type ToastMessage, type ToastVariant } from './components/ToastContainer';

type AppMode = 'welcome' | 'camera' | 'demo';
type ActiveSheet = null | 'tiles' | 'history' | 'settings';

interface CoverTransform {
  srcW: number;
  srcH: number;
  stageW: number;
  stageH: number;
  scale: number;
  offsetX: number;
  offsetY: number;
  mirrored: boolean;
}

function computeCoverTransform(
  srcW: number,
  srcH: number,
  stageW: number,
  stageH: number,
  mirrored: boolean
): CoverTransform {
  const safeSrcW = Math.max(1, srcW);
  const safeSrcH = Math.max(1, srcH);
  const scale = Math.max(stageW / safeSrcW, stageH / safeSrcH);
  const renderedW = safeSrcW * scale;
  const renderedH = safeSrcH * scale;
  return {
    srcW: safeSrcW,
    srcH: safeSrcH,
    stageW,
    stageH,
    scale,
    offsetX: (stageW - renderedW) * 0.5,
    offsetY: (stageH - renderedH) * 0.5,
    mirrored,
  };
}

function projectFramePoint(
  p: Point,
  frameW: number,
  frameH: number,
  t: CoverTransform
): Point {
  const srcX = frameW > 0 ? p.x * (t.srcW / frameW) : p.x;
  const srcY = frameH > 0 ? p.y * (t.srcH / frameH) : p.y;
  const rawX = t.offsetX + srcX * t.scale;
  const rawY = t.offsetY + srcY * t.scale;
  return {
    x: t.mirrored ? t.stageW - rawX : rawX,
    y: rawY,
  };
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

interface StageOverlayOptions {
  showPipDots: boolean;
  selectedTileId: number | null;
  doubleBlankWorth60: boolean;
}

/**
 * Renderiza o overlay AR nítido em HiDPI (DPR) alinhado pixel a pixel com
 * `object-fit: cover` e espelhamento da câmera frontal.
 */
function renderStageOverlay(
  ctx: CanvasRenderingContext2D,
  frame: DetectionFrame,
  dpr: number,
  transform: CoverTransform,
  options: StageOverlayOptions
): void {
  const { stageW, stageH } = transform;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, stageW, stageH);

  const rules = { doubleBlankWorth60: options.doubleBlankWorth60 };

  for (let i = 0; i < frame.tiles.length; i++) {
    const tile = frame.tiles[i];
    const scored = scoreTile(tile.sideA, tile.sideB, rules);
    const isGold = scored.isDoubleBlank && options.doubleBlankWorth60;
    const isSelected =
      options.selectedTileId !== null && tile.id === options.selectedTileId;

    const corners = tile.corners.map((c) =>
      projectFramePoint(c, frame.frameWidth, frame.frameHeight, transform)
    );
    const center = projectFramePoint(
      tile.center,
      frame.frameWidth,
      frame.frameHeight,
      transform
    );

    const dxW = corners[1].x - corners[0].x;
    const dyW = corners[1].y - corners[0].y;
    const dxH = corners[3].x - corners[0].x;
    const dyH = corners[3].y - corners[0].y;
    const boxW = Math.hypot(dxW, dyW);
    const boxH = Math.hypot(dxH, dyH);
    const angle = Math.atan2(dyW, dxW);

    const strokeColor = isGold
      ? '#D9A84E'
      : tile.isUncertain && !tile.manualOverride
        ? '#E5A04B'
        : tile.manualOverride
          ? '#7DD3FC'
          : '#4E9F78';

    const fillColor = isGold
      ? 'rgba(217, 168, 78, 0.16)'
      : tile.isUncertain && !tile.manualOverride
        ? 'rgba(229, 160, 75, 0.12)'
        : tile.manualOverride
          ? 'rgba(125, 211, 252, 0.10)'
          : 'rgba(78, 159, 120, 0.10)';

    // Caixa orientada com cantos arredondados
    ctx.save();
    ctx.translate(center.x, center.y);
    ctx.rotate(angle);

    traceRoundedRect(
      ctx,
      -boxW * 0.5 - 2,
      -boxH * 0.5 - 2,
      boxW + 4,
      boxH + 4,
      Math.max(6, boxH * 0.14)
    );
    ctx.fillStyle = fillColor;
    ctx.fill();

    ctx.lineWidth = isSelected ? 3 : isGold ? 2.5 : 2;
    ctx.strokeStyle = isSelected ? '#F5EFE4' : strokeColor;
    if (tile.isUncertain && !tile.manualOverride && !isSelected) {
      ctx.setLineDash([6, 4]);
    }
    ctx.shadowColor = strokeColor;
    ctx.shadowBlur = isGold ? 14 : 6;
    ctx.stroke();

    if (isGold) {
      ctx.setLineDash([]);
      ctx.shadowBlur = 0;
      ctx.lineWidth = 1.25;
      ctx.strokeStyle = 'rgba(241, 211, 138, 0.85)';
      traceRoundedRect(
        ctx,
        -boxW * 0.5 - 6,
        -boxH * 0.5 - 6,
        boxW + 12,
        boxH + 12,
        Math.max(8, boxH * 0.18)
      );
      ctx.stroke();
    }
    ctx.restore();

    // Pontinhos sutis sobre cada pinta detectada
    if (options.showPipDots && !tile.manualOverride) {
      const dotR = Math.max(2.2, Math.min(4, boxH * 0.045));
      ctx.fillStyle = tile.isUncertain ? '#FBBF24' : '#4E9F78';
      ctx.strokeStyle = 'rgba(20, 18, 16, 0.85)';
      ctx.lineWidth = 1;

      const drawDots = (dots: Point[]) => {
        for (let d = 0; d < dots.length; d++) {
          const pt = projectFramePoint(
            dots[d],
            frame.frameWidth,
            frame.frameHeight,
            transform
          );
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, dotR, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      };
      drawDots(tile.pipDotsA);
      drawDots(tile.pipDotsB);
    }

    // Rótulo flutuante reto com números tabulares
    const labelText = isGold
      ? `0|0 · ${scored.points} pts ★`
      : tile.manualOverride
        ? `${tile.sideA}|${tile.sideB} · ${scored.points} ✓`
        : tile.isUncertain
          ? `${tile.sideA}|${tile.sideB} ?`
          : `${tile.sideA}|${tile.sideB} · ${scored.points}`;

    const fontSize = Math.max(11, Math.min(13, Math.round(stageW * 0.028)));
    ctx.font = `700 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
    const metrics = ctx.measureText(labelText);
    const padX = Math.round(fontSize * 0.68);
    const pillW = metrics.width + padX * 2;
    const pillH = Math.round(fontSize * 1.85);

    const minY = Math.min(...corners.map((c) => c.y));
    const pillX = Math.max(8, Math.min(stageW - pillW - 8, center.x - pillW * 0.5));
    const pillY = Math.max(8, Math.min(stageH - pillH - 8, minY - pillH - 7));

    ctx.save();
    traceRoundedRect(ctx, pillX, pillY, pillW, pillH, pillH * 0.5);
    ctx.fillStyle = isGold
      ? 'rgba(34, 24, 6, 0.94)'
      : 'rgba(20, 18, 16, 0.88)';
    ctx.fill();
    ctx.lineWidth = isSelected ? 2 : 1.4;
    ctx.strokeStyle = isSelected ? '#F5EFE4' : strokeColor;
    ctx.stroke();

    ctx.fillStyle = isGold
      ? '#F1D38A'
      : tile.isUncertain && !tile.manualOverride
        ? '#FCD34D'
        : '#F5EFE4';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(labelText, pillX + pillW * 0.5, pillY + pillH * 0.53);
    ctx.restore();
  }
}

function hitTestStageTile(
  localX: number,
  localY: number,
  frame: DetectionFrame,
  transform: CoverTransform
): DetectedTile | null {
  const tapPadding = 12;

  for (let i = frame.tiles.length - 1; i >= 0; i--) {
    const tile = frame.tiles[i];
    const corners = tile.corners.map((c) =>
      projectFramePoint(c, frame.frameWidth, frame.frameHeight, transform)
    );
    const center = projectFramePoint(
      tile.center,
      frame.frameWidth,
      frame.frameHeight,
      transform
    );

    const dxW = corners[1].x - corners[0].x;
    const dyW = corners[1].y - corners[0].y;
    const dxH = corners[3].x - corners[0].x;
    const dyH = corners[3].y - corners[0].y;
    const halfW = Math.hypot(dxW, dyW) * 0.5 + tapPadding;
    const halfH = Math.hypot(dxH, dyH) * 0.5 + tapPadding;
    const angle = Math.atan2(dyW, dxW);

    const rx = localX - center.x;
    const ry = localY - center.y;
    const cos = Math.cos(-angle);
    const sin = Math.sin(-angle);
    const lx = rx * cos - ry * sin;
    const ly = rx * sin + ry * cos;

    if (Math.abs(lx) <= halfW && Math.abs(ly) <= halfH) {
      return tile;
    }
  }

  return null;
}

export default function App() {
  const {
    settings,
    updateSetting,
    resetSettings,
    history,
    addRound,
    deleteRound,
    clearHistory,
    totalSavedScore,
  } = useStorage();

  const camera = useCamera({
    initialFacingMode: 'environment',
    idealWidth: 1280,
    idealHeight: 720,
    autoStart: false,
  });

  const [mode, setMode] = useState<AppMode>('welcome');
  const [activeSheet, setActiveSheet] = useState<ActiveSheet>(null);
  const [focusSaveAction, setFocusSaveAction] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [scenarioIndex, setScenarioIndex] = useState(0);
  const [selectedTileId, setSelectedTileId] = useState<number | null>(null);
  const [frame, setFrame] = useState<DetectionFrame | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const demoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pipelineRef = useRef<VisionPipeline | null>(null);
  const stageSizeRef = useRef({ width: 560, height: 840, dpr: 1 });
  const frameRef = useRef<DetectionFrame | null>(null);
  const autoSnapshotsRef = useRef<
    Map<
      number,
      {
        sideA: number;
        sideB: number;
        isUncertain: boolean;
        confidence: number;
      }
    >
  >(new Map());
  const demoTimeRef = useRef(0);
  const lastRafTimeRef = useRef(0);
  const lastLockSigRef = useRef('');
  const lastLockAtRef = useRef(0);
  const toastIdRef = useRef(0);
  const toastTimersRef = useRef<Map<number, number>>(new Map());

  if (!pipelineRef.current) {
    pipelineRef.current = new VisionPipeline({ historyWindow: 7, maxMisses: 4 });
  }

  // Refs sempre atualizadas para o loop requestAnimationFrame
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const isPausedRef = useRef(isPaused);
  isPausedRef.current = isPaused;

  const scenarioRef = useRef(DEMO_SCENARIOS[scenarioIndex] ?? DEMO_SCENARIOS[0]);
  scenarioRef.current = DEMO_SCENARIOS[scenarioIndex] ?? DEMO_SCENARIOS[0];

  const selectedTileIdRef = useRef(selectedTileId);
  selectedTileIdRef.current = selectedTileId;

  const facingModeRef = useRef(camera.facingMode);
  facingModeRef.current = camera.facingMode;

  const feedbackOpts = useMemo(
    () => ({
      soundEnabled: settings.soundEnabled,
      hapticEnabled: settings.hapticEnabled,
    }),
    [settings.soundEnabled, settings.hapticEnabled]
  );

  const dismissToast = useCallback((id: number) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, variant: ToastVariant = 'default', durationMs = 2800) => {
      const id = ++toastIdRef.current;
      setToasts((prev) => [...prev.slice(-2), { id, message, variant }]);
      const timer = window.setTimeout(() => {
        toastTimersRef.current.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, durationMs);
      toastTimersRef.current.set(id, timer);
    },
    []
  );

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const getCurrentTransform = useCallback(
    (currentMode: AppMode): CoverTransform | null => {
      const { width: stageW, height: stageH } = stageSizeRef.current;
      if (stageW <= 0 || stageH <= 0) return null;

      if (currentMode === 'camera') {
        const video = camera.videoRef.current;
        if (!video || !video.videoWidth || !video.videoHeight) return null;
        return computeCoverTransform(
          video.videoWidth,
          video.videoHeight,
          stageW,
          stageH,
          facingModeRef.current === 'user'
        );
      }

      if (currentMode === 'demo') {
        const demoCanvas = demoCanvasRef.current;
        if (!demoCanvas || !demoCanvas.width || !demoCanvas.height) return null;
        return computeCoverTransform(
          demoCanvas.width,
          demoCanvas.height,
          stageW,
          stageH,
          false
        );
      }

      return null;
    },
    [camera.videoRef]
  );

  const paintOverlay = useCallback(
    (targetFrame: DetectionFrame | null, currentMode: AppMode) => {
      const overlay = overlayCanvasRef.current;
      if (!overlay) return;
      const ctx = overlay.getContext('2d');
      if (!ctx) return;

      const { width: stageW, height: stageH, dpr } = stageSizeRef.current;
      if (!targetFrame || currentMode === 'welcome') {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, stageW, stageH);
        return;
      }

      const transform = getCurrentTransform(currentMode);
      if (!transform) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, stageW, stageH);
        return;
      }

      renderStageOverlay(ctx, targetFrame, dpr, transform, {
        showPipDots: settingsRef.current.showPipDots,
        selectedTileId: selectedTileIdRef.current,
        doubleBlankWorth60: settingsRef.current.doubleBlankWorth60,
      });
    },
    [getCurrentTransform]
  );

  // ResizeObserver mantém overlay HiDPI e demoCanvas proporcionais ao palco
  useEffect(() => {
    const stageEl = stageRef.current;
    if (!stageEl) return;

    const applySize = (width: number, height: number) => {
      if (width <= 0 || height <= 0) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      stageSizeRef.current = { width, height, dpr };

      const overlay = overlayCanvasRef.current;
      if (overlay) {
        const targetW = Math.round(width * dpr);
        const targetH = Math.round(height * dpr);
        if (overlay.width !== targetW || overlay.height !== targetH) {
          overlay.width = targetW;
          overlay.height = targetH;
        }
      }

      const demoCanvas = demoCanvasRef.current;
      if (demoCanvas) {
        const demoW = 640;
        const demoH = Math.max(420, Math.min(1280, Math.round(demoW * (height / width))));
        if (demoCanvas.width !== demoW || demoCanvas.height !== demoH) {
          demoCanvas.width = demoW;
          demoCanvas.height = demoH;
          if (mode === 'demo') {
            const demoCtx = demoCanvas.getContext('2d');
            if (demoCtx) {
              renderDemoScene(
                demoCtx,
                demoW,
                demoH,
                scenarioRef.current,
                demoTimeRef.current
              );
            }
          }
        }
      }

      paintOverlay(frameRef.current, mode);
    };

    const rect = stageEl.getBoundingClientRect();
    applySize(rect.width, rect.height);

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        applySize(entry.contentRect.width, entry.contentRect.height);
      }
    });
    observer.observe(stageEl);

    return () => observer.disconnect();
  }, [mode, paintOverlay]);

  // Redesenha overlay imediatamente quando opções visuais mudam (inclusive pausado)
  useEffect(() => {
    paintOverlay(frameRef.current, mode);
  }, [
    mode,
    paintOverlay,
    selectedTileId,
    settings.doubleBlankWorth60,
    settings.showPipDots,
  ]);

  // Fecha bottom sheet com tecla Escape
  useEffect(() => {
    if (!activeSheet) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveSheet(null);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [activeSheet]);

  // Loop principal em tempo real (Câmera ou Demo ao Vivo)
  useEffect(() => {
    if (mode === 'welcome') return;

    const pipeline = pipelineRef.current!;
    let rafId = 0;
    let cancelled = false;
    lastRafTimeRef.current = performance.now();

    const step = (now: number) => {
      if (cancelled) return;
      const dt = Math.min(0.1, Math.max(0, (now - lastRafTimeRef.current) / 1000));
      lastRafTimeRef.current = now;

      const s = settingsRef.current;
      const visionConfig: Partial<VisionConfig> = {
        sensitivity: s.sensitivity,
        maxProcessingWidth: 640,
        showDebugPipDots: s.showPipDots,
      };
      const rules = { doubleBlankWorth60: s.doubleBlankWorth60 };

      let nextFrame: DetectionFrame | null = null;

      if (!isPausedRef.current) {
        if (mode === 'camera') {
          const video = camera.videoRef.current;
          if (video && video.readyState >= 2 && video.videoWidth > 0) {
            nextFrame = pipeline.processVideoFrame(
              video,
              null,
              visionConfig,
              rules
            );
          }
        } else if (mode === 'demo') {
          const demoCanvas = demoCanvasRef.current;
          if (demoCanvas && demoCanvas.width > 0 && demoCanvas.height > 0) {
            demoTimeRef.current += dt;
            const demoCtx = demoCanvas.getContext('2d');
            if (demoCtx) {
              renderDemoScene(
                demoCtx,
                demoCanvas.width,
                demoCanvas.height,
                scenarioRef.current,
                demoTimeRef.current
              );
              nextFrame = pipeline.processVideoFrame(
                demoCanvas,
                null,
                visionConfig,
                rules
              );
            }
          }
        }

        if (nextFrame) {
          frameRef.current = nextFrame;
          setFrame(nextFrame);

          // Feedback discreto quando a leitura estabiliza em um novo total
          if (
            nextFrame.tileCount > 0 &&
            nextFrame.uncertainCount === 0 &&
            nextFrame.totalPoints > 0 &&
            nextFrame.tiles.every((t) => t.stableFrames >= 5)
          ) {
            const sig = `${nextFrame.totalPoints}:${nextFrame.tiles
              .map((t) => `${Math.min(t.sideA, t.sideB)}-${Math.max(t.sideA, t.sideB)}`)
              .sort()
              .join(',')}`;
            if (sig !== lastLockSigRef.current && now - lastLockAtRef.current > 1500) {
              lastLockSigRef.current = sig;
              lastLockAtRef.current = now;
              feedbackLock({
                soundEnabled: s.soundEnabled,
                hapticEnabled: s.hapticEnabled,
              });
            }
          }
        }
      }

      paintOverlay(frameRef.current, mode);
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [camera.videoRef, mode, paintOverlay]);

  // Calcula resumo sempre sincronizado com a regra atual (ex.: 0|0=60)
  const rules = useMemo(
    () => ({ doubleBlankWorth60: settings.doubleBlankWorth60 }),
    [settings.doubleBlankWorth60]
  );

  const tiles = frame?.tiles ?? [];
  const summary = useMemo(() => summarizeTiles(tiles, rules), [tiles, rules]);
  const avgConfidence = useMemo(() => {
    if (tiles.length === 0) return 0;
    const sum = tiles.reduce((acc, t) => acc + t.confidence, 0);
    return sum / tiles.length;
  }, [tiles]);

  const isLocked =
    tiles.length > 0 &&
    summary.uncertainCount === 0 &&
    tiles.every((t) => t.stableFrames >= 4);

  const { statusKind, statusLabel } = useMemo<{
    statusKind: HudStatusKind;
    statusLabel: string;
  }>(() => {
    if (mode === 'camera' && camera.error) {
      return { statusKind: 'error', statusLabel: 'Erro na câmera' };
    }
    if (isPaused) {
      return { statusKind: 'paused', statusLabel: 'Pausado' };
    }
    if (mode === 'demo') {
      return {
        statusKind: 'demo',
        statusLabel: isLocked ? 'Demo ao Vivo · Estável' : 'Demo ao Vivo',
      };
    }
    if (!camera.isActive) {
      return { statusKind: 'ready', statusLabel: 'Pronto' };
    }
    if (summary.uncertainCount > 0) {
      return { statusKind: 'warning', statusLabel: 'Revisar leitura' };
    }
    if (isLocked) {
      return { statusKind: 'locked', statusLabel: 'Estável' };
    }
    return { statusKind: 'scanning', statusLabel: 'Lendo...' };
  }, [camera.error, camera.isActive, isLocked, isPaused, mode, summary.uncertainCount]);

  // --- Ações ---
  const handleStartCamera = useCallback(async (): Promise<boolean> => {
    unlockAudio();
    feedbackTap(feedbackOpts);

    const ok = await camera.startCamera('environment');
    if (ok) {
      pipelineRef.current?.reset();
      autoSnapshotsRef.current.clear();
      lastLockSigRef.current = '';
      frameRef.current = null;
      setFrame(null);
      setSelectedTileId(null);
      setIsPaused(false);
      setMode('camera');
      showToast('Câmera traseira ativada', 'success', 2000);
    } else {
      feedbackError(feedbackOpts);
    }
    return ok;
  }, [camera, feedbackOpts, showToast]);

  const handleStartDemo = useCallback(() => {
    unlockAudio();
    feedbackTap(feedbackOpts);
    camera.stopCamera();
    pipelineRef.current?.reset();
    autoSnapshotsRef.current.clear();
    lastLockSigRef.current = '';
    frameRef.current = null;
    setFrame(null);
    setSelectedTileId(null);
    setIsPaused(false);
    demoTimeRef.current = 0;
    setMode('demo');
    showToast('Demonstração ao vivo iniciada', 'gold', 2400);
  }, [camera, feedbackOpts, showToast]);

  const handleToggleMode = useCallback(async () => {
    unlockAudio();
    if (mode === 'demo') {
      const ok = await handleStartCamera();
      if (!ok) {
        showToast('Sem câmera disponível — mantendo demonstração', 'warning', 3200);
      }
    } else {
      handleStartDemo();
    }
  }, [handleStartCamera, handleStartDemo, mode, showToast]);

  const handleTogglePause = useCallback(() => {
    unlockAudio();
    feedbackTap(feedbackOpts);
    const next = !isPausedRef.current;
    isPausedRef.current = next;
    setIsPaused(next);

    if (mode === 'camera') {
      const video = camera.videoRef.current;
      if (video) {
        if (next) {
          video.pause();
        } else {
          video.play().catch(() => undefined);
        }
      }
    }
  }, [camera.videoRef, feedbackOpts, mode]);

  const handleSwitchCamera = useCallback(async () => {
    unlockAudio();
    feedbackTap(feedbackOpts);
    pipelineRef.current?.reset();
    autoSnapshotsRef.current.clear();
    lastLockSigRef.current = '';
    setIsPaused(false);
    const ok = await camera.switchFacingMode();
    if (!ok) {
      feedbackError(feedbackOpts);
      showToast('Não foi possível alternar a câmera', 'error');
    }
  }, [camera, feedbackOpts, showToast]);

  const handleToggleTorch = useCallback(async () => {
    unlockAudio();
    feedbackTap(feedbackOpts);
    const ok = await camera.toggleTorch();
    if (!ok) {
      showToast('Lanterna indisponível neste dispositivo', 'warning');
    }
  }, [camera, feedbackOpts, showToast]);

  const handleSelectScenario = useCallback(
    (index: number) => {
      unlockAudio();
      feedbackTap(feedbackOpts);
      const next = DEMO_SCENARIOS[index] ?? DEMO_SCENARIOS[0];
      setScenarioIndex(index);
      pipelineRef.current?.reset();
      autoSnapshotsRef.current.clear();
      lastLockSigRef.current = '';
      frameRef.current = null;
      setFrame(null);
      setSelectedTileId(null);

      // Se estiver pausado, renderiza o novo cenário imediatamente para feedback instantâneo
      if (isPausedRef.current && demoCanvasRef.current) {
        const ctx = demoCanvasRef.current.getContext('2d');
        if (ctx) {
          renderDemoScene(
            ctx,
            demoCanvasRef.current.width,
            demoCanvasRef.current.height,
            next,
            demoTimeRef.current
          );
          const s = settingsRef.current;
          const fresh = pipelineRef.current?.processVideoFrame(
            demoCanvasRef.current,
            null,
            {
              sensitivity: s.sensitivity,
              maxProcessingWidth: 640,
              showDebugPipDots: s.showPipDots,
            },
            { doubleBlankWorth60: s.doubleBlankWorth60 }
          );
          if (fresh) {
            frameRef.current = fresh;
            setFrame(fresh);
          }
        }
      }

      showToast(`Cenário: ${next.name}`, 'gold', 2200);
    },
    [feedbackOpts, showToast]
  );

  const handleCycleScenario = useCallback(() => {
    const nextIdx = (scenarioIndex + 1) % DEMO_SCENARIOS.length;
    handleSelectScenario(nextIdx);
  }, [handleSelectScenario, scenarioIndex]);

  const handleOverrideTile = useCallback(
    (id: number, sideA: number, sideB: number) => {
      unlockAudio();
      feedbackTap(feedbackOpts);
      pipelineRef.current?.setOverride(id, sideA, sideB);

      const current = frameRef.current;
      if (!current) return;

      const existing = current.tiles.find((t) => t.id === id);
      if (existing && !existing.manualOverride && !autoSnapshotsRef.current.has(id)) {
        autoSnapshotsRef.current.set(id, {
          sideA: existing.sideA,
          sideB: existing.sideB,
          isUncertain: existing.isUncertain,
          confidence: existing.confidence,
        });
      }

      const updatedTiles = current.tiles.map((t) => {
        if (t.id !== id) return t;
        const scored = scoreTile(sideA, sideB, rules);
        return {
          ...t,
          sideA,
          sideB,
          points: scored.points,
          isDoubleBlank: scored.isDoubleBlank,
          isUncertain: false,
          confidence: 1,
          manualOverride: true,
        };
      });
      const updatedSummary = summarizeTiles(updatedTiles, rules);
      const updatedFrame: DetectionFrame = {
        ...current,
        tiles: updatedTiles,
        ...updatedSummary,
      };
      frameRef.current = updatedFrame;
      setFrame(updatedFrame);
      paintOverlay(updatedFrame, mode);
    },
    [feedbackOpts, mode, paintOverlay, rules]
  );

  const handleClearOverride = useCallback(
    (id: number) => {
      unlockAudio();
      feedbackClear(feedbackOpts);
      pipelineRef.current?.clearOverride(id);

      const snapshot = autoSnapshotsRef.current.get(id);
      autoSnapshotsRef.current.delete(id);

      const current = frameRef.current;
      if (current) {
        const updatedTiles = current.tiles.map((t) => {
          if (t.id !== id) return t;
          if (!snapshot) {
            return { ...t, manualOverride: false };
          }
          const scored = scoreTile(snapshot.sideA, snapshot.sideB, rules);
          return {
            ...t,
            sideA: snapshot.sideA,
            sideB: snapshot.sideB,
            points: scored.points,
            isDoubleBlank: scored.isDoubleBlank,
            isUncertain: snapshot.isUncertain,
            confidence: snapshot.confidence,
            manualOverride: false,
          };
        });
        const updatedSummary = summarizeTiles(updatedTiles, rules);
        const updatedFrame: DetectionFrame = {
          ...current,
          tiles: updatedTiles,
          ...updatedSummary,
        };
        frameRef.current = updatedFrame;
        setFrame(updatedFrame);
        paintOverlay(updatedFrame, mode);
      }

      showToast('Leitura automática restaurada', 'default', 2000);
    },
    [feedbackOpts, mode, paintOverlay, rules, showToast]
  );

  const handleSaveCurrentRound = useCallback(() => {
    if (tiles.length === 0) return;
    unlockAudio();
    const snapshot = tiles.map((t) => {
      const scored = scoreTile(t.sideA, t.sideB, rules);
      return {
        id: String(t.id),
        left: t.sideA,
        right: t.sideB,
        points: scored.points,
        isDoubleBlank: scored.isDoubleBlank,
        confidence: t.confidence,
      };
    });
    const saved = addRound({
      score: summary.totalPoints,
      tileCount: summary.tileCount,
      doubleBlankCount: summary.doubleBlankCount,
      tilesSnapshot: snapshot,
    });
    feedbackSave(feedbackOpts);
    showToast(
      `Rodada #${saved.roundNumber} salva (${saved.score} pts)`,
      saved.doubleBlankCount > 0 && settings.doubleBlankWorth60
        ? 'gold'
        : 'success',
      2600
    );
  }, [
    addRound,
    feedbackOpts,
    rules,
    settings.doubleBlankWorth60,
    showToast,
    summary,
    tiles,
  ]);

  const handleDeleteRound = useCallback(
    (id: string) => {
      unlockAudio();
      feedbackClear(feedbackOpts);
      deleteRound(id);
    },
    [deleteRound, feedbackOpts]
  );

  const handleClearHistory = useCallback(() => {
    unlockAudio();
    feedbackClear(feedbackOpts);
    clearHistory();
    showToast('Histórico limpo', 'default', 2200);
  }, [clearHistory, feedbackOpts, showToast]);

  const handleCanvasClick = useCallback(
    (event: ReactMouseEvent<HTMLCanvasElement>) => {
      if (activeSheet || mode === 'welcome') return;
      const current = frameRef.current;
      const overlay = overlayCanvasRef.current;
      if (!current || !overlay || current.tiles.length === 0) return;

      const transform = getCurrentTransform(mode);
      if (!transform) return;

      const rect = overlay.getBoundingClientRect();
      const localX = event.clientX - rect.left;
      const localY = event.clientY - rect.top;

      const hit = hitTestStageTile(localX, localY, current, transform);
      if (hit) {
        unlockAudio();
        feedbackTap(feedbackOpts);
        setSelectedTileId(hit.id);
        setActiveSheet('tiles');
      }
    },
    [activeSheet, feedbackOpts, getCurrentTransform, mode]
  );

  const activeScenario = DEMO_SCENARIOS[scenarioIndex] ?? DEMO_SCENARIOS[0];
  const scanFrameClass = [
    'scan-frame',
    mode === 'welcome' ? 'scan-frame--hidden' : '',
    isPaused
      ? 'scan-frame--paused'
      : summary.uncertainCount > 0
        ? 'scan-frame--warning'
        : isLocked
          ? 'scan-frame--locked'
          : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="app-shell">
      <main ref={stageRef} className="viewport-stage">
        {/* Vídeo real da câmera (mantido montado para attach imediato e sem race) */}
        <video
          ref={camera.videoRef}
          className={[
            'camera-video',
            camera.facingMode === 'user' ? 'camera-video--mirrored' : '',
            isPaused && mode === 'camera' ? 'camera-video--frozen' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          playsInline
          muted
          autoPlay
          style={{ display: mode === 'camera' ? 'block' : 'none' }}
        />

        {/* Canvas animado de demonstração (alimenta o mesmo VisionPipeline!) */}
        <canvas
          ref={demoCanvasRef}
          className="demo-canvas"
          style={{ display: mode === 'demo' ? 'block' : 'none' }}
          aria-hidden="true"
        />

        {/* Overlay AR alinhado pixel a pixel + hit-testing por toque */}
        <canvas
          ref={overlayCanvasRef}
          className="overlay-canvas"
          onClick={handleCanvasClick}
          style={{
            pointerEvents: activeSheet || mode === 'welcome' ? 'none' : 'auto',
            cursor: tiles.length > 0 && !activeSheet ? 'pointer' : 'default',
          }}
          aria-label="Camada de detecção das peças de dominó"
        />

        {/* Retículo arquitetural discreto */}
        <div className={scanFrameClass} aria-hidden="true">
          <span className="scan-frame__corner scan-frame__corner--tl" />
          <span className="scan-frame__corner scan-frame__corner--tr" />
          <span className="scan-frame__corner scan-frame__corner--bl" />
          <span className="scan-frame__corner scan-frame__corner--br" />
          {tiles.length === 0 && mode !== 'welcome' && !isPaused && (
            <span className="scan-frame__hint">
              Enquadre as peças sobre a mesa
            </span>
          )}
        </div>

        {/* HUD Superior */}
        {mode !== 'welcome' && (
          <TopBar
            mode={mode}
            statusKind={statusKind}
            statusLabel={statusLabel}
            lightingWarning={frame?.lightingWarning ?? 'none'}
            cameraActive={camera.isActive}
            torchSupported={camera.capabilities.torch}
            torchOn={camera.torchOn}
            historyCount={history.length}
            onToggleTorch={handleToggleTorch}
            onSwitchCamera={handleSwitchCamera}
            onOpenSettings={() => {
              unlockAudio();
              feedbackTap(feedbackOpts);
              setActiveSheet('settings');
            }}
            onOpenHistory={() => {
              unlockAudio();
              feedbackTap(feedbackOpts);
              setFocusSaveAction(false);
              setActiveSheet('history');
            }}
          />
        )}

        {/* Faixa de cenário Demo ou aviso de leitura pausada */}
        {mode === 'demo' && !isPaused && (
          <button
            id="btn-cycle-demo-scenario"
            type="button"
            className="demo-banner"
            onClick={handleCycleScenario}
            title="Toque para trocar o cenário de demonstração"
          >
            <Sparkles size={12} aria-hidden="true" />
            <span>{activeScenario.name}</span>
            <RefreshCw size={11} aria-hidden="true" />
          </button>
        )}

        {mode !== 'welcome' && isPaused && (
          <div className="freeze-badge" role="status">
            <Pause size={12} aria-hidden="true" />
            <span>Quadro congelado · toque numa peça</span>
          </div>
        )}

        {/* Fallback caso a câmera caia durante a sessão */}
        {mode === 'camera' && camera.error && (
          <div className="viewport-status">
            <div className="viewport-status__card">
              <p className="welcome-desc">{camera.error.message}</p>
              <button
                type="button"
                className="btn btn--primary btn--block"
                onClick={handleStartCamera}
              >
                Tentar novamente
              </button>
              <button
                type="button"
                className="btn btn--secondary btn--block"
                onClick={handleStartDemo}
              >
                Ir para Demonstração
              </button>
            </div>
          </div>
        )}

        {/* Card inferior de placar ao vivo */}
        {mode !== 'welcome' && (
          <ScoreDock
            mode={mode}
            totalPoints={summary.totalPoints}
            tileCount={summary.tileCount}
            doubleBlankCount={summary.doubleBlankCount}
            uncertainCount={summary.uncertainCount}
            avgConfidence={avgConfidence}
            doubleBlankWorth60={settings.doubleBlankWorth60}
            isPaused={isPaused}
            onSaveRound={() => {
              unlockAudio();
              feedbackTap(feedbackOpts);
              setFocusSaveAction(true);
              setActiveSheet('history');
            }}
            onOpenTiles={() => {
              unlockAudio();
              feedbackTap(feedbackOpts);
              setActiveSheet('tiles');
            }}
            onTogglePause={handleTogglePause}
            onToggleMode={handleToggleMode}
          />
        )}

        {/* Boas-vindas / Permissão de Câmera */}
        {mode === 'welcome' && (
          <WelcomeOverlay
            isStartingCamera={camera.isStarting}
            cameraError={camera.error}
            doubleBlankWorth60={settings.doubleBlankWorth60}
            onStartCamera={handleStartCamera}
            onStartDemo={handleStartDemo}
          />
        )}

        {/* Notificações sutis */}
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </main>

      {/* Bottom Sheets */}
      {activeSheet === 'tiles' && (
        <TileSheet
          tiles={tiles}
          selectedTileId={selectedTileId}
          doubleBlankWorth60={settings.doubleBlankWorth60}
          onSelectTile={setSelectedTileId}
          onOverrideTile={handleOverrideTile}
          onClearOverride={handleClearOverride}
          onClose={() => setActiveSheet(null)}
        />
      )}

      {activeSheet === 'history' && (
        <HistorySheet
          history={history}
          totalSavedScore={totalSavedScore}
          currentScore={summary.totalPoints}
          currentTileCount={summary.tileCount}
          currentDoubleBlankCount={summary.doubleBlankCount}
          doubleBlankWorth60={settings.doubleBlankWorth60}
          focusSaveAction={focusSaveAction}
          onSaveCurrentRound={handleSaveCurrentRound}
          onDeleteRound={handleDeleteRound}
          onClearHistory={handleClearHistory}
          onClose={() => setActiveSheet(null)}
        />
      )}

      {activeSheet === 'settings' && (
        <SettingsSheet
          mode={mode === 'demo' ? 'demo' : 'camera'}
          settings={settings}
          scenarioIndex={scenarioIndex}
          onUpdateSetting={updateSetting}
          onSelectScenario={handleSelectScenario}
          onResetSettings={() => {
            unlockAudio();
            feedbackClear(feedbackOpts);
            resetSettings();
            showToast('Ajustes restaurados', 'default', 2000);
          }}
          onClose={() => setActiveSheet(null)}
        />
      )}
    </div>
  );
}
