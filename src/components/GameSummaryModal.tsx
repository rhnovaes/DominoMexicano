import { useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { MAX_ROUNDS } from '../hooks/useStorage';
import { t } from '../i18n';
import { MiniDomino } from './MiniDomino';

interface GameSummaryModalProps {
  roundScores: number[];
  totalScore: number;
  pendingScore?: number;
  onClose: () => void;
  onResetGame: () => void;
}

export function GameSummaryModal({
  roundScores, totalScore, pendingScore, onClose, onResetGame,
}: GameSummaryModalProps) {
  const [confirmReset, setConfirmReset] = useState(false);
  const finished = roundScores.length === MAX_ROUNDS;
  const scores = finished ? roundScores : [...roundScores, pendingScore];

  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} aria-hidden="true" />
      <div className="bottom-sheet" role="dialog" aria-modal="true" aria-labelledby="game-summary-title">
        <div className="sheet-handle" aria-hidden="true" />
        <div className="sheet-header">
          <div className="sheet-header__text">
            <h2 id="game-summary-title" className="sheet-title">
              {finished ? t.gameOver : t.history}
            </h2>
            <p className="sheet-subtitle">{t.completed}: {roundScores.length}/{MAX_ROUNDS}</p>
          </div>
          <button
            id="btn-close-summary"
            type="button"
            className="icon-btn icon-btn--sm icon-btn--ghost"
            onClick={onClose}
            aria-label={t.closeScore}
          >
            <X size={20} />
          </button>
        </div>

        <div className="sheet-body">
          <div className="history-total-card">
            <span className="history-total-label">{finished ? t.final : t.running}</span>
            <span className="history-total-value tabular-nums">{totalScore} pts</span>
          </div>

          <ol className="round-history" aria-label={t.history}>
            {scores.map((score, index) => {
              const value = MAX_ROUNDS - index - 1;
              const current = index === roundScores.length;
              return (
                <li key={index} aria-current={current ? 'step' : undefined}>
                  <MiniDomino size="sm" horizontal sideA={value} sideB={value} />
                  <span className="round-pair">{value}|{value}</span>
                  <span>
                    {current ? t.current : `${t.round} ${index + 1}`}
                    {current && <small>{t.pending}</small>}
                  </span>
                  <strong>{score === undefined ? '—' : `${score} pts`}</strong>
                </li>
              );
            }).reverse()}
          </ol>
        </div>

        <div className="sheet-footer">
          <button
            id="btn-new-game"
            type="button"
            className={`btn ${finished || confirmReset ? 'btn--primary' : 'btn--secondary'} btn--block btn--lg`}
            onClick={() => {
              if (!finished && !confirmReset) setConfirmReset(true);
              else onResetGame();
            }}
          >
            <RotateCcw size={18} aria-hidden="true" />
            <span>{confirmReset ? t.confirmReset : t.newGame}</span>
          </button>
        </div>
      </div>
    </>
  );
}
