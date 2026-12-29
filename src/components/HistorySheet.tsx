import { useEffect, useRef, useState } from 'react';
import { BookmarkPlus, Star, Trash2, X } from 'lucide-react';
import type { SavedRound } from '../hooks/useStorage';

export interface HistorySheetProps {
  history: SavedRound[];
  totalSavedScore: number;
  currentScore: number;
  currentTileCount: number;
  currentDoubleBlankCount: number;
  doubleBlankWorth60: boolean;
  focusSaveAction?: boolean;
  onSaveCurrentRound: () => void;
  onDeleteRound: (id: string) => void;
  onClearHistory: () => void;
  onClose: () => void;
}

const timeFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

export function HistorySheet({
  history,
  totalSavedScore,
  currentScore,
  currentTileCount,
  currentDoubleBlankCount,
  doubleBlankWorth60,
  focusSaveAction = false,
  onSaveCurrentRound,
  onDeleteRound,
  onClearHistory,
  onClose,
}: HistorySheetProps) {
  const [confirmClear, setConfirmClear] = useState(false);
  const saveBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (focusSaveAction && saveBtnRef.current) {
      const timer = window.setTimeout(() => saveBtnRef.current?.focus(), 180);
      return () => window.clearTimeout(timer);
    }
  }, [focusSaveAction]);

  useEffect(() => {
    if (!confirmClear) return;
    const timer = window.setTimeout(() => setConfirmClear(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmClear]);

  const hasCurrentGold = currentDoubleBlankCount > 0 && doubleBlankWorth60;

  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} aria-hidden="true" />
      <div
        id="sheet-history"
        className="bottom-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sheet-history-title"
      >
        <div className="sheet-handle" aria-hidden="true" />

        <div className="sheet-header">
          <div className="sheet-header__text">
            <h2 id="sheet-history-title" className="sheet-title">
              Placar e histórico
            </h2>
            <p className="sheet-subtitle">
              Registre totais anônimos localmente — sem login ou dados pessoais.
            </p>
          </div>
          <button
            id="btn-close-history"
            type="button"
            className="icon-btn icon-btn--sm icon-btn--ghost"
            onClick={onClose}
            aria-label="Fechar placar e histórico"
          >
            <X size={18} />
          </button>
        </div>

        <div className="sheet-body">
          <div className="history-total-card">
            <div>
              <div className="history-total-label">Total acumulado</div>
              <div className="sheet-subtitle">
                {history.length} {history.length === 1 ? 'rodada salva' : 'rodadas salvas'}
              </div>
            </div>
            <div className="history-total-value">{totalSavedScore} pts</div>
          </div>

          <div className="settings-group" aria-label="Salvar leitura atual">
            <h3 className="settings-group__title">Leitura atual</h3>
            <div
              className={`setting-row setting-row--stacked ${
                hasCurrentGold ? 'setting-row--gold' : ''
              }`}
            >
              <div className="setting-row__head">
                <div className="setting-row__info">
                  <span className="setting-row__label">
                    {currentTileCount === 0
                      ? 'Nenhuma peça detectada'
                      : `${currentTileCount} ${
                          currentTileCount === 1 ? 'peça detectada' : 'peças detectadas'
                        }`}
                  </span>
                  <span className="setting-row__desc">
                    Salva apenas o total e as peças como rodada anônima.
                  </span>
                </div>
                <span className={hasCurrentGold ? 'double-blank-pill' : 'score-pill'}>
                  {hasCurrentGold && <Star size={10} fill="currentColor" aria-hidden="true" />}
                  <strong>{currentScore} pts</strong>
                </span>
              </div>

              <button
                ref={saveBtnRef}
                id="btn-confirm-save-round"
                type="button"
                className="btn btn--primary btn--block"
                onClick={onSaveCurrentRound}
                disabled={currentTileCount === 0}
              >
                <BookmarkPlus size={18} aria-hidden="true" />
                <span>Salvar rodada atual</span>
              </button>
            </div>
          </div>

          <div className="settings-group">
            <h3 className="settings-group__title">Rodadas registradas</h3>
            {history.length === 0 ? (
              <div className="history-empty">
                <strong>Nenhuma rodada salva ainda</strong>
                <span>
                  Quando estabilizar a leitura das peças, toque em &ldquo;Salvar rodada atual&rdquo; para registrar no placar.
                </span>
              </div>
            ) : (
              <div className="history-list" role="list">
                {history.map((round) => {
                  const hasGold = round.tilesSnapshot.some(
                    (t) => t.isDoubleBlank && t.points >= 60
                  );
                  const pairPreview = round.tilesSnapshot
                    .slice(0, 5)
                    .map((t) => `${t.left}|${t.right}`)
                    .join(' · ');
                  const extraCount = Math.max(0, round.tilesSnapshot.length - 5);

                  return (
                    <div key={round.id} className="history-item" role="listitem">
                      <div className="history-item__main">
                        <div className="history-item__player">
                          <span>Rodada #{round.roundNumber}</span>
                          {hasGold && (
                            <span className="tile-chip__badge tile-chip__badge--gold">
                              <Star size={10} fill="currentColor" aria-hidden="true" />
                              &nbsp;0|0
                            </span>
                          )}
                        </div>
                        <span className="history-item__meta">
                          {timeFormatter.format(round.timestamp)} · {round.tileCount}{' '}
                          {round.tileCount === 1 ? 'peça' : 'peças'}
                        </span>
                        {pairPreview && (
                          <span className="history-item__meta">
                            {pairPreview}
                            {extraCount > 0 ? ` +${extraCount}` : ''}
                          </span>
                        )}
                      </div>

                      <div className="history-item__right">
                        <span
                          className={`history-item__score ${
                            hasGold ? 'history-item__score--gold' : ''
                          }`}
                        >
                          {round.score}
                        </span>
                        <button
                          type="button"
                          className="icon-btn icon-btn--sm icon-btn--danger"
                          onClick={() => onDeleteRound(round.id)}
                          aria-label={`Excluir rodada #${round.roundNumber}`}
                          title="Excluir rodada"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="sheet-footer">
          {history.length > 0 ? (
            <button
              id="btn-clear-history"
              type="button"
              className="btn btn--danger btn--sm"
              onClick={() => {
                if (!confirmClear) {
                  setConfirmClear(true);
                  return;
                }
                setConfirmClear(false);
                onClearHistory();
              }}
            >
              <Trash2 size={14} aria-hidden="true" />
              <span>{confirmClear ? 'Confirmar limpeza' : 'Limpar histórico'}</span>
            </button>
          ) : (
            <span className="sheet-subtitle">Salvo apenas neste aparelho.</span>
          )}

          <button
            id="btn-done-history"
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={onClose}
          >
            Fechar
          </button>
        </div>
      </div>
    </>
  );
}
