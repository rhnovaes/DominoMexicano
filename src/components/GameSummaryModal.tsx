import { useEffect, useState } from 'react';
import { RotateCcw, Trophy, X } from 'lucide-react';
import { MAX_ROUNDS } from '../hooks/useStorage';

interface GameSummaryModalProps {
  isOpen: boolean;
  isGameOver: boolean;
  roundScores: number[];
  totalScore: number;
  onClose: () => void;
  onResetGame: () => void;
}

export function GameSummaryModal({
  isOpen,
  isGameOver,
  roundScores,
  totalScore,
  onClose,
  onResetGame,
}: GameSummaryModalProps) {
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (!isOpen) setConfirmReset(false);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleReset = () => {
    if (!isGameOver && !confirmReset) {
      setConfirmReset(true);
      return;
    }
    setConfirmReset(false);
    onResetGame();
  };

  return (
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="game-summary-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isGameOver) onClose();
      }}
    >
      <div className="bottom-sheet">
        <div className="sheet-handle" aria-hidden="true" />
        <div className="sheet-header">
          <div className="sheet-header__text">
            <h2 id="game-summary-title" className="sheet-title">
              {isGameOver ? 'Fim da partida!' : 'Placar das rodadas'}
            </h2>
            <p className="sheet-subtitle">
              {roundScores.length} de {MAX_ROUNDS}{' '}
              {roundScores.length === 1 ? 'rodada somada' : 'rodadas somadas'}
            </p>
          </div>
          {!isGameOver && (
            <button
              id="btn-close-summary"
              type="button"
              className="icon-btn icon-btn--sm icon-btn--ghost"
              onClick={onClose}
              aria-label="Fechar placar"
            >
              <X size={20} />
            </button>
          )}
        </div>

        <div className="sheet-body">
          <div className="history-total-card">
            <span className="history-total-label">
              {isGameOver ? 'Pontuação final (13 rodadas)' : 'Total acumulado'}
            </span>
            <span className="history-total-value tabular-nums">
              {totalScore} pts
            </span>
          </div>

          {roundScores.length === 0 ? (
            <div className="history-empty">
              <strong>Nenhuma rodada somada ainda</strong>
              <span>
                Ligue a câmera, toque em &ldquo;Contar&rdquo; e depois em &ldquo;Somar rodada&rdquo;.
              </span>
            </div>
          ) : (
            <div className="round-grid" role="list" aria-label="Pontuação por rodada">
              {roundScores.map((pts, idx) => (
                <div key={idx} className="round-grid__item" role="listitem">
                  <span className="round-grid__num">R{idx + 1}</span>
                  <span className="round-grid__pts tabular-nums">{pts}</span>
                </div>
              ))}
            </div>
          )}

          {isGameOver && (
            <div className="summary-trophy-note">
              <Trophy size={18} aria-hidden="true" />
              <span>Todas as {MAX_ROUNDS} rodadas foram concluídas.</span>
            </div>
          )}
        </div>

        <div className="sheet-footer">
          <button
            id="btn-new-game"
            type="button"
            className={`btn ${isGameOver || confirmReset ? 'btn--primary' : 'btn--secondary'} btn--block btn--lg`}
            onClick={handleReset}
          >
            <RotateCcw size={18} aria-hidden="true" />
            <span>
              {isGameOver
                ? 'Nova partida'
                : confirmReset
                  ? 'Confirmar nova partida (zerar)'
                  : 'Nova partida'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
