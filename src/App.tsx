import { t } from './i18n';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Flashlight,
  FlashlightOff,
  Plus,
  RotateCcw,
  Scan,
  Sparkles,
  Star,
  Trophy,
} from 'lucide-react';
import { MiniDomino } from './components/MiniDomino';
import { GameSummaryModal } from './components/GameSummaryModal';
import { TileSheet, type ReviewTile } from './components/TileSheet';
import { ToastContainer, ToastMessage, ToastVariant } from './components/ToastContainer';
import { analyzeCapture } from './vision/capture';
import { useCamera } from './hooks/useCamera';
import { MAX_ROUNDS, useGameStorage } from './hooks/useStorage';
import {
  feedbackClear,
  feedbackError,
  feedbackLock,
  feedbackSave,
  feedbackTap,
  unlockAudio,
} from './utils/audioHaptics';
import {
  DEFAULT_RULE_CONFIG,
  DetectionFrame,
  DetectedTile,
  Point,
  drawOverlay,
  pointInObb,
  scoreTile,
  summarizeTiles,
} from './vision';

const OPTIMAL_RULES = DEFAULT_RULE_CONFIG;
const FEEDBACK_OPTS = { soundEnabled: true, hapticEnabled: true };

interface FitTransform {
  drawW: number;
  drawH: number;
  offsetX: number;
  offsetY: number;
  scaleX: number;
  scaleY: number;
}

function computeFitTransform(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): FitTransform {
  const safeSrcW = Math.max(1, srcW);
  const safeSrcH = Math.max(1, srcH);
  const safeDstW = Math.max(1, dstW);
  const safeDstH = Math.max(1, dstH);

  const scale = Math.min(safeDstW / safeSrcW, safeDstH / safeSrcH);
  const drawW = safeSrcW * scale;
  const drawH = safeSrcH * scale;
  const offsetX = (safeDstW - drawW) * 0.5;
  const offsetY = (safeDstH - drawH) * 0.5;

  return {
    drawW,
    drawH,
    offsetX,
    offsetY,
    scaleX: drawW / safeSrcW,
    scaleY: drawH / safeSrcH,
  };
}

function hitTestStageTile(
  tapX: number,
  tapY: number,
  frame: DetectionFrame,
  stageW: number,
  stageH: number,
  mirrored: boolean
): DetectedTile | null {
  const t = computeFitTransform(frame.frameWidth, frame.frameHeight, stageW, stageH);
  const scale = 0.5 * (t.scaleX + t.scaleY);

  let best: DetectedTile | null = null;
  let bestDist = Infinity;

  const point = {
    x: ((mirrored ? stageW - tapX : tapX) - t.offsetX) / t.scaleX,
    y: (tapY - t.offsetY) / t.scaleY,
  };
  for (const tile of frame.tiles) {
    // Prefer a direct hit on the projected face over nearby touch padding.
    const direct = pointInObb(point, tile);
    if (direct || pointInObb(point, tile, 28 / (tile.height * scale))) {
      const dist = Math.hypot(point.x - tile.center.x, point.y - tile.center.y)
        + (direct ? 0 : frame.frameWidth + frame.frameHeight);
      if (dist < bestDist) {
        bestDist = dist;
        best = tile;
      }
    }
  }

  return best;
}

function paintAlignedOverlay(
  overlayCanvas: HTMLCanvasElement,
  frame: DetectionFrame | null,
  stageW: number,
  stageH: number,
  selectedTileId: number | null,
  mirrored: boolean
): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const targetW = Math.max(1, Math.round(stageW * dpr));
  const targetH = Math.max(1, Math.round(stageH * dpr));

  if (overlayCanvas.width !== targetW || overlayCanvas.height !== targetH) {
    overlayCanvas.width = targetW;
    overlayCanvas.height = targetH;
  }

  const ctx = overlayCanvas.getContext('2d');
  if (!ctx) return;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, targetW, targetH);

  if (!frame || frame.frameWidth <= 0 || frame.frameHeight <= 0) return;

  const t = computeFitTransform(frame.frameWidth, frame.frameHeight, targetW, targetH);
  const projPt = (p: Point): Point => ({
    x: mirrored
      ? targetW - (t.offsetX + p.x * t.scaleX)
      : t.offsetX + p.x * t.scaleX,
    y: t.offsetY + p.y * t.scaleY,
  });

  const projected: DetectionFrame = {
    ...frame,
    frameWidth: targetW,
    frameHeight: targetH,
    tiles: frame.tiles.map((tile) => {
      const corners = tile.corners.map(projPt) as [Point, Point, Point, Point];
      const dxW = corners[1].x - corners[0].x;
      const dyW = corners[1].y - corners[0].y;
      const dxH = corners[3].x - corners[0].x;
      const dyH = corners[3].y - corners[0].y;
      return {
        ...tile,
        center: projPt(tile.center),
        width: Math.hypot(dxW, dyW),
        height: Math.hypot(dxH, dyH),
        angle: Math.atan2(dyW, dxW),
        corners,
        pipDotsA: tile.pipDotsA.map(projPt),
        pipDotsB: tile.pipDotsB.map(projPt),
      };
    }),
  };

  drawOverlay(ctx, projected, {
    showPipDots: true,
    selectedTileId,
  });
}

export function App() {
  const game = useGameStorage();
  const camera = useCamera({
    initialFacingMode: 'environment',
    idealWidth: 1920,
    idealHeight: 1080,
  });

  const stageRef = useRef<HTMLDivElement | null>(null);
  const frozenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cancelCapture = useRef<(() => void) | null>(null);
  const toastTimerMapRef = useRef<Map<number, number>>(new Map());
  const toastIdRef = useRef(1);

  const [isFrozen, setIsFrozen] = useState(false);
  const [isCounting, setIsCounting] = useState(false);
  const [capture, setCapture] = useState<DetectionFrame | null>(null);
  const [reviewTiles, setReviewTiles] = useState<ReviewTile[]>([]);

  // Keep the initial reading intact for restoring automatic values. Manually added tiles
  // have no location in the photo and contribute only to the list and score.
  const frozenFrame = useMemo(() => {
    if (!capture) return null;
    const edits = new Map(reviewTiles.map(tile => [tile.id, tile]));
    const tiles = capture.tiles.flatMap(original => {
      const edit = edits.get(original.id);
      if (!edit) return [];
      if (!edit.manualOverride) return [original];
      return [{
        ...original, ...edit, ...scoreTile(edit.sideA, edit.sideB),
        pipDotsA: [], pipDotsB: [],
      }];
    });
    return { ...capture, tiles, ...summarizeTiles(reviewTiles) };
  }, [capture, reviewTiles]);
  const [selectedTileId, setSelectedTileId] = useState<number | null>(null);
  const [isTileSheetOpen, setIsTileSheetOpen] = useState(false);
  const [isSummaryOpen, setIsSummaryOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [scoreBump, setScoreBump] = useState(false);

  const isMirrored = camera.facingMode === 'user';

  const showToast = useCallback(
    (message: string, variant: ToastVariant = 'default', durationMs = 2400) => {
      const id = toastIdRef.current++;
      setToasts((prev) => [...prev.slice(-1), { id, message, variant }]);
      const timer = window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
        toastTimerMapRef.current.delete(id);
      }, durationMs);
      toastTimerMapRef.current.set(id, timer);
    },
    []
  );

  const dismissToast = useCallback((id: number) => {
    const timer = toastTimerMapRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimerMapRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  /** Wipe volatile frozen frame completely from RAM / canvas immediately. */
  const clearFrozenMemory = useCallback(() => {
    const fc = frozenCanvasRef.current;
    if (fc) {
      const ctx = fc.getContext('2d');
      ctx?.clearRect(0, 0, fc.width, fc.height);
      fc.width = 0;
      fc.height = 0;
    }
    const oc = overlayCanvasRef.current;
    if (oc) {
      const ctx = oc.getContext('2d');
      ctx?.clearRect(0, 0, oc.width, oc.height);
    }
    cancelCapture.current?.();
    cancelCapture.current = null;
    setIsCounting(false);
    setCapture(null);
    setReviewTiles([]);
    setIsFrozen(false);
    setSelectedTileId(null);
    setIsTileSheetOpen(false);
  }, []);

  // Do not keep an active camera or frozen frame in a background tab.
  const stopCamera = camera.stopCamera;
  useEffect(() => {
    const release = () => {
      stopCamera();
      clearFrozenMemory();
    };
    const onVisibilityChange = () => {
      if (document.hidden) release();
    };
    window.addEventListener('pagehide', release);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', release);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [clearFrozenMemory, stopCamera]);

  // Cleanup timers on unmount
  useEffect(() => {
    const timers = toastTimerMapRef.current;
    return () => {
      cancelCapture.current?.();
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  // Open end-of-game summary automatically when round 13 is completed
  useEffect(() => {
    if (game.isGameOver) {
      setIsSummaryOpen(true);
    }
  }, [game.isGameOver]);

  // Repaint AR overlay aligned to stage size whenever frozenFrame or selection changes
  const repaintOverlay = useCallback(
    (frameToDraw: DetectionFrame | null, selId: number | null) => {
      const stage = stageRef.current;
      const overlay = overlayCanvasRef.current;
      if (!stage || !overlay) return;
      const rect = stage.getBoundingClientRect();
      paintAlignedOverlay(
        overlay,
        frameToDraw,
        rect.width,
        rect.height,
        selId,
        isMirrored
      );
    },
    [isMirrored]
  );

  useEffect(() => {
    repaintOverlay(frozenFrame, selectedTileId);
  }, [frozenFrame, repaintOverlay, selectedTileId]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      repaintOverlay(frozenFrame, selectedTileId);
    });
    ro.observe(stage);
    return () => ro.disconnect();
  }, [frozenFrame, repaintOverlay, selectedTileId]);

  // Start or stop the camera
  const handleToggleCamera = useCallback(async () => {
    unlockAudio();
    feedbackTap(FEEDBACK_OPTS);

    if (camera.isActive || camera.isStarting) {
      clearFrozenMemory();
      camera.stopCamera();
      return;
    }

    if (game.isGameOver) {
      showToast(t.finished, 'gold', 2800);
      setIsSummaryOpen(true);
      return;
    }

    clearFrozenMemory();
    const ok = await camera.startCamera();
    if (!ok) {
      feedbackError(FEEDBACK_OPTS);
      showToast(t.cameraFailed, 'error', 3200);
    }
  }, [camera, clearFrozenMemory, game.isGameOver, showToast]);

  // Freeze and count, or return to the live preview
  const handleFreezeAndCount = useCallback(() => {
    unlockAudio();
    if (!camera.isActive) return;

    // If already frozen -> unfreeze & wipe volatile frame to aim again
    if (isFrozen) {
      feedbackTap(FEEDBACK_OPTS);
      clearFrozenMemory();
      camera.videoRef.current?.play().catch(() => undefined);
      return;
    }

    const video = camera.videoRef.current;
    const frozenCanvas = frozenCanvasRef.current;
    if (!video || !frozenCanvas || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
      showToast(t.waitCamera, 'warning', 2200);
      return;
    }

    feedbackTap(FEEDBACK_OPTS);
    setIsCounting(true);

    // Copy current video frame strictly into volatile RAM canvas (never persisted!)
    const srcW = video.videoWidth;
    const srcH = video.videoHeight;
    frozenCanvas.width = srcW;
    frozenCanvas.height = srcH;
    const ctx = frozenCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      showToast(t.captureError, 'error');
      setIsCounting(false);
      return;
    }

    try {
      ctx.drawImage(video, 0, 0, srcW, srcH);
    } catch {
      setIsCounting(false);
      showToast(t.retryCamera, 'warning');
      return;
    }
    video.pause();
    setIsFrozen(true);

    cancelCapture.current = analyzeCapture(
      ctx,
      (result) => {
        setIsCounting(false);
        setCapture(result);
        setReviewTiles(result.tiles);
        setSelectedTileId(null);

        if (result.tileCount === 0) {
          showToast(
            t.noTiles,
            'warning',
            3000
          );
        } else {
          feedbackLock(FEEDBACK_OPTS);
          const dbText =
            result.doubleBlankCount > 0 ? ' · ★ 0|0 (60)' : '';
          showToast(
            `${result.tileCount} ${result.tileCount === 1 ? t.tile : t.tiles} · ${result.totalPoints} pts${dbText}`,
            result.doubleBlankCount > 0 ? 'gold' : 'success',
            2600
          );
        }
      },
      () => {
        clearFrozenMemory();
        void video.play().catch(() => undefined);
        feedbackError(FEEDBACK_OPTS);
        showToast(t.analysisError, 'error', 2800);
      }
    );
  }, [camera, clearFrozenMemory, isFrozen, showToast]);

  // Both shortcuts commit the current round, including the final double.
  const saveRound = (roundPts: number) => {
    if (game.isGameOver) return;
    unlockAudio();
    const completed = game.completedRounds + 1;
    game.setRoundScore(game.completedRounds, roundPts);
    feedbackSave(FEEDBACK_OPTS);

    setScoreBump(true);
    window.setTimeout(() => setScoreBump(false), 650);

    // Always close camera automatically & discard volatile frozen frame from memory
    clearFrozenMemory();
    camera.stopCamera();

    if (completed >= MAX_ROUNDS) {
      showToast(t.lastRound, 'gold', 3200);
      setIsSummaryOpen(true);
    } else {
      showToast(
        roundPts === 0 ? t.zeroSaved(completed) : t.roundSaved(completed, roundPts),
        'success',
        2600
      );
    }
  };

  // Toggle the flashlight
  const handleToggleTorch = useCallback(async () => {
    unlockAudio();
    feedbackTap(FEEDBACK_OPTS);
    if (!camera.isActive) {
      showToast(t.cameraFirst, 'warning', 2200);
      return;
    }
    const ok = await camera.toggleTorch();
    if (!ok) {
      showToast(t.noFlash, 'warning', 2400);
    }
  }, [camera, showToast]);

  // Tap on any detected tile on the frozen frame to quickly inspect/adjust
  const handleOverlayTap = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!isFrozen || !frozenFrame || !stageRef.current) return;
      const rect = stageRef.current.getBoundingClientRect();
      const tapX = e.clientX - rect.left;
      const tapY = e.clientY - rect.top;
      const hit = hitTestStageTile(
        tapX,
        tapY,
        frozenFrame,
        rect.width,
        rect.height,
        isMirrored
      );
      if (hit) {
        feedbackTap(FEEDBACK_OPTS);
        setSelectedTileId(hit.id);
        setIsTileSheetOpen(true);
      }
    },
    [frozenFrame, isFrozen, isMirrored]
  );

  const handleOverrideTile = (id: number, sideA: number, sideB: number) => {
    feedbackTap(FEEDBACK_OPTS);
    setReviewTiles(prev => prev.map(tile => tile.id === id
      ? { ...tile, sideA, sideB, isUncertain: false, confidence: 1, manualOverride: true }
      : tile));
  };

  const handleClearOverride = (id: number) => {
    const original = capture?.tiles.find(tile => tile.id === id);
    if (!original) return;
    setReviewTiles(prev => prev.map(tile => tile.id === id ? original : tile));
    feedbackClear(FEEDBACK_OPTS);
  };

  const handleAddTile = (sideA: number, sideB: number) => {
    // Camera IDs start at 1. Reserve negative IDs for manual additions.
    const id = Math.min(0, ...reviewTiles.map(tile => tile.id)) - 1;
    setReviewTiles(prev => [
      { id, sideA, sideB, isUncertain: false, confidence: 1, manualOverride: true },
      ...prev,
    ]);
    setSelectedTileId(id);
    feedbackTap(FEEDBACK_OPTS);
  };

  const handleRemoveTile = (id: number) => {
    setReviewTiles(prev => prev.filter(tile => tile.id !== id));
    setSelectedTileId(null);
    feedbackClear(FEEDBACK_OPTS);
  };

  const handleResetGame = useCallback(() => {
    clearFrozenMemory();
    camera.stopCamera();
    game.resetGame();
    setIsSummaryOpen(false);
    showToast(t.newGameStarted, 'gold', 2400);
  }, [camera, clearFrozenMemory, game, showToast]);

  const roundDouble = MAX_ROUNDS - game.currentRound;
  const roundTotal = frozenFrame?.totalPoints ?? 0;
  const canAddRound = isFrozen && frozenFrame !== null && !isCounting && !game.isGameOver;
  const hasDoubleBlank = (frozenFrame?.doubleBlankCount ?? 0) > 0;

  return (
    <div className="app-shell">
      <div className="viewport-stage">
        <div ref={stageRef} className="camera-frame">
          {/* Live rear camera feed */}
          <video
            ref={camera.videoRef}
            className={`camera-video ${isMirrored ? 'camera-video--mirrored' : ''} ${isFrozen ? 'camera-video--frozen' : ''}`}
            playsInline
            muted
            autoPlay
            style={{
              opacity: camera.isActive && !isFrozen ? 1 : 0,
            }}
          />

          {/* Volatile in-memory frozen frame canvas (cleared immediately after summing/closing) */}
          <canvas
            ref={frozenCanvasRef}
            className={`frozen-canvas ${isMirrored ? 'camera-video--mirrored' : ''}`}
            style={{
              opacity: isFrozen ? 1 : 0,
            }}
            aria-hidden="true"
          />

          {/* AR detection overlay (interactive tap-to-adjust when frozen) */}
          <canvas
            ref={overlayCanvasRef}
            className="overlay-canvas"
            onPointerDown={handleOverlayTap}
            style={{
              pointerEvents: isFrozen && frozenFrame && frozenFrame.tileCount > 0 ? 'auto' : 'none',
              cursor: isFrozen && frozenFrame && frozenFrame.tileCount > 0 ? 'pointer' : 'default',
            }}
          />
        </div>

        {/* Clean calm espresso idle screen when camera is OFF */}
        {!camera.isActive && !camera.isStarting && (
          <div className="idle-stage">
            <img
              src="./assets/twelve-192.png"
              alt=""
              className="idle-stage__icon"
              width={76}
              height={76}
            />
            <h1 className="idle-stage__title">{t.appName}</h1>
            <p className="idle-stage__round tabular-nums">
              {game.isGameOver
                ? `${t.gameOver} · ${game.totalScore} pts`
                : t.roundNumber(game.currentRound, MAX_ROUNDS)}
            </p>
            <div className="idle-stage__rule">
              <Star size={14} fill="currentColor" aria-hidden="true" />
              <span>{t.blank} (0&nbsp;|&nbsp;0) = 60 pts</span>
            </div>
            {camera.error && (
              <div className="welcome-error" role="alert">
                {camera.error.message}
              </div>
            )}
            <p className="idle-stage__privacy">
              {t.privacy} · v7.1
            </p>
          </div>
        )}

        {/* Loading state while camera opens */}
        {camera.isStarting && (
          <div className="idle-stage">
            <div className="spinner-ring" aria-hidden="true" />
            <p className="idle-stage__round">{t.opening}</p>
          </div>
        )}

        {/* Minimal corner framing reticle when live & aiming */}
        {camera.isActive && !isFrozen && (
          <div className="scan-frame" aria-hidden="true">
            <span className="scan-frame__corner scan-frame__corner--tl" />
            <span className="scan-frame__corner scan-frame__corner--tr" />
            <span className="scan-frame__corner scan-frame__corner--bl" />
            <span className="scan-frame__corner scan-frame__corner--br" />
            <span className="scan-frame__hint">
              {t.aim}
            </span>
          </div>
        )}

        {/* TOP BAR — Left: compact scoreboard | Right: flash button */}
        <header className="simple-top-bar">
          <button
            id="btn-scoreboard"
            type="button"
            className="hud-scoreboard"
            onClick={() => {
              feedbackTap(FEEDBACK_OPTS);
              setIsSummaryOpen(true);
            }}
            aria-label={t.scoreLabel(game.totalScore, roundDouble)}
          >
            <span className="hud-scoreboard__round tabular-nums">
              {t.round}:
              <MiniDomino sideA={roundDouble} sideB={roundDouble} size="sm" horizontal />
            </span>
            <span
              className={`hud-scoreboard__total tabular-nums ${scoreBump ? 'score-total--bumped' : ''}`}
            >
              {game.totalScore} <small>pts</small>
            </span>
          </button>

          <button
            id="btn-toggle-flash"
            type="button"
            className={`hud-flash-btn ${camera.torchOn ? 'hud-flash-btn--on' : ''}`}
            onClick={handleToggleTorch}
            aria-label={camera.torchOn ? t.flashOff : t.flashOn}
            aria-pressed={camera.torchOn}
            title={camera.torchOn ? t.flashOff : t.flashOn}
          >
            {camera.torchOn ? <Flashlight size={22} /> : <FlashlightOff size={22} />}
          </button>
        </header>

        {/* Floating round total pill after freezing & counting */}
        {isFrozen && frozenFrame && (
          <div className="frozen-summary-bar" role="status" aria-live="polite">
            <div className={`frozen-summary-pill ${hasDoubleBlank ? 'frozen-summary-pill--gold' : ''}`}>
              <span className="frozen-summary-pill__label">
                {t.thisRound}
              </span>
              <strong className="frozen-summary-pill__score tabular-nums">
                {roundTotal} pts
              </strong>
              <span className="frozen-summary-pill__meta tabular-nums">
                {frozenFrame.tileCount}{' '}
                {frozenFrame.tileCount === 1 ? t.tile : t.tiles}
                {hasDoubleBlank && (
                  <>
                    {' · '}
                    <Sparkles size={12} aria-hidden="true" /> 0|0
                  </>
                )}
              </span>
              <button
                id="btn-review-tiles"
                type="button"
                className="frozen-summary-pill__edit"
                onClick={() => {
                  feedbackTap(FEEDBACK_OPTS);
                  setSelectedTileId(null);
                  setIsTileSheetOpen(true);
                }}
              >
                {t.adjust}
              </button>
            </div>
          </div>
        )}

        {/* Toast feedback */}
        {!isTileSheetOpen && !isSummaryOpen && <ToastContainer toasts={toasts} onDismiss={dismissToast} />}

        {/* The zero-point shortcut is available before opening the camera. */}
        <nav className="simple-dock" aria-label={t.controls}>
          <div className="simple-dock__grid">
            <button
              id="btn-toggle-camera"
              type="button"
              className={`big-action ${camera.isActive ? 'big-action--danger-soft' : 'big-action--secondary'}`}
              onClick={handleToggleCamera}
              disabled={camera.isStarting}
            >
              {camera.isActive ? (
                <>
                  <CameraOff size={24} aria-hidden="true" />
                  <span>{t.cameraOff}</span>
                </>
              ) : (
                <>
                  <Camera size={24} aria-hidden="true" />
                  <span>{t.cameraOn}</span>
                </>
              )}
            </button>

            {!camera.isActive && !camera.isStarting && !game.isGameOver && (
              <button
                id="btn-zero-round"
                type="button"
                className="big-action big-action--secondary"
                disabled={scoreBump}
                onClick={() => saveRound(0)}
              >
                <Trophy size={24} aria-hidden="true" />
                <span>{t.zeroPoints}</span>
              </button>
            )}

            <button
              id="btn-count"
              type="button"
              className={`big-action ${camera.isActive && !isFrozen ? 'big-action--primary' : 'big-action--secondary'}`}
              onClick={handleFreezeAndCount}
              disabled={!camera.isActive || isCounting}
            >
              {isCounting ? (
                <span>{t.counting}</span>
              ) : isFrozen ? (
                <>
                  <RotateCcw size={24} aria-hidden="true" />
                  <span>{t.rescan}</span>
                </>
              ) : (
                <>
                  <Scan size={24} aria-hidden="true" />
                  <span>{t.count}</span>
                </>
              )}
            </button>

            <button
              id="btn-sum-round"
              type="button"
              className={`big-action ${canAddRound ? 'big-action--gold' : 'big-action--secondary'}`}
              onClick={() => { if (canAddRound) saveRound(frozenFrame.totalPoints); }}
              disabled={!canAddRound}
            >
              <Plus size={24} aria-hidden="true" />
              <span>{t.saveRound}</span>
            </button>
          </div>
        </nav>

        {/* Quick manual correction sheet when user taps a tile on the frozen frame */}
        {isTileSheetOpen && (
          <TileSheet
            tiles={reviewTiles}
            onAddTile={handleAddTile}
            onRemoveTile={handleRemoveTile}
            selectedTileId={selectedTileId}
            doubleBlankWorth60={OPTIMAL_RULES.doubleBlankWorth60}
            onSelectTile={setSelectedTileId}
            onOverrideTile={handleOverrideTile}
            onClearOverride={handleClearOverride}
            onClose={() => setIsTileSheetOpen(false)}
          />
        )}

        {/* Minimal 13-round scoreboard / end-of-game modal */}
        {isSummaryOpen && (
          <GameSummaryModal
            roundScores={game.roundScores}
            totalScore={game.totalScore}
            pendingScore={frozenFrame?.totalPoints}
            onSaveScore={(index, points) => {
              game.setRoundScore(index, points);
              if (index === game.completedRounds) {
                clearFrozenMemory();
                camera.stopCamera();
              }
            }}
            onClose={() => setIsSummaryOpen(false)}
            onResetGame={handleResetGame}
          />
        )}
      </div>
    </div>
  );
}

export default App;
