import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  Camera,
  LayoutGrid,
  Pause,
  Play,
  PlayCircle,
  Star,
} from 'lucide-react';

export interface ScoreDockProps {
  mode: 'camera' | 'demo';
  totalPoints: number;
  tileCount: number;
  doubleBlankCount: number;
  uncertainCount: number;
  avgConfidence: number;
  doubleBlankWorth60: boolean;
  isPaused: boolean;
  onSaveRound: () => void;
  onOpenTiles: () => void;
  onTogglePause: () => void;
  onToggleMode: () => void;
}

export function ScoreDock({
  mode,
  totalPoints,
  tileCount,
  doubleBlankCount,
  uncertainCount,
  avgConfidence,
  doubleBlankWorth60,
  isPaused,
  onSaveRound,
  onOpenTiles,
  onTogglePause,
  onToggleMode,
}: ScoreDockProps) {
  const [bumped, setBumped] = useState(false);
  const prevTotalRef = useRef(totalPoints);

  useEffect(() => {
    if (prevTotalRef.current !== totalPoints) {
      prevTotalRef.current = totalPoints;
      setBumped(false);
      const raf = requestAnimationFrame(() => setBumped(true));
      const timer = window.setTimeout(() => setBumped(false), 300);
      return () => {
        cancelAnimationFrame(raf);
        window.clearTimeout(timer);
      };
    }
  }, [totalPoints]);

  const hasGoldDoubleBlank = doubleBlankCount > 0 && doubleBlankWorth60;
  const confPct = tileCount > 0 ? Math.round(avgConfidence * 100) : 0;
  const confModifier =
    confPct >= 75 ? '' : confPct >= 50 ? 'confidence-bar__fill--medium' : 'confidence-bar__fill--low';

  return (
    <section className="score-dock" aria-label="Placar ao vivo">
      <div className={`score-card ${hasGoldDoubleBlank ? 'score-card--double-blank' : ''}`}>
        <div className="score-hero">
          <div className="score-readout">
            <span className="score-label">
              {isPaused ? 'Leitura pausada' : 'Total detectado'}
            </span>
            <div className="score-value-row">
              <span
                id="live-total-score"
                className={[
                  'score-total',
                  hasGoldDoubleBlank ? 'score-total--gold' : '',
                  bumped ? 'score-total--bumped' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                {totalPoints}
              </span>
              <span className="score-unit">pts</span>
            </div>
          </div>

          <div className="score-meta">
            {hasGoldDoubleBlank && (
              <span className="double-blank-pill" role="status">
                <Star size={11} fill="currentColor" aria-hidden="true" />
                <span>
                  {doubleBlankCount > 1
                    ? `${doubleBlankCount}× Duplo Branco · ${doubleBlankCount * 60} pts`
                    : 'Duplo Branco · 60 pts'}
                </span>
              </span>
            )}

            <span className="score-pill">
              <strong>{tileCount}</strong>
              <span>{tileCount === 1 ? 'peça' : 'peças'}</span>
            </span>

            {uncertainCount > 0 && (
              <span
                className="score-pill"
                style={{
                  borderColor: 'rgba(229, 160, 75, 0.42)',
                  color: 'var(--accent-amber)',
                }}
              >
                <AlertTriangle size={12} aria-hidden="true" />
                <span>
                  {uncertainCount} {uncertainCount === 1 ? 'incerta' : 'incertas'}
                </span>
              </span>
            )}

            {tileCount > 0 && (
              <div
                className="confidence-bar"
                title={`Confiança média da leitura: ${confPct}%`}
                aria-label={`Confiança média ${confPct} por cento`}
              >
                <div
                  className={`confidence-bar__fill ${confModifier}`}
                  style={{ width: `${Math.max(8, confPct)}%` }}
                />
              </div>
            )}
          </div>
        </div>

        <div className="score-actions">
          <button
            id="btn-save-round"
            type="button"
            className="btn btn--primary"
            onClick={onSaveRound}
          >
            <BookmarkPlus size={18} aria-hidden="true" />
            <span>Salvar rodada</span>
          </button>

          <button
            id="btn-open-tiles"
            type="button"
            className="btn btn--secondary"
            onClick={onOpenTiles}
          >
            <LayoutGrid size={18} aria-hidden="true" />
            <span>Peças</span>
          </button>

          <button
            id="btn-toggle-pause"
            type="button"
            className={`btn btn--secondary btn--icon-only ${isPaused ? 'btn--active' : ''}`}
            onClick={onTogglePause}
            aria-label={isPaused ? 'Retomar leitura' : 'Pausar leitura'}
            aria-pressed={isPaused}
            title={isPaused ? 'Retomar' : 'Pausar'}
          >
            {isPaused ? <Play size={18} /> : <Pause size={18} />}
          </button>

          <button
            id="btn-toggle-mode"
            type="button"
            className={`btn btn--secondary btn--icon-only ${mode === 'demo' ? 'btn--gold' : ''}`}
            onClick={onToggleMode}
            aria-label={mode === 'demo' ? 'Usar câmera real' : 'Ativar modo demonstração'}
            title={mode === 'demo' ? 'Câmera' : 'Demo'}
          >
            {mode === 'demo' ? <Camera size={18} /> : <PlayCircle size={18} />}
          </button>
        </div>
      </div>
    </section>
  );
}
