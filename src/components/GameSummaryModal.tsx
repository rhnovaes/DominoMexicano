import { useLayoutEffect, useRef, useState } from 'react';
import { Pencil, RotateCcw, X } from 'lucide-react';
import { MAX_ROUNDS, parseRoundScore } from '../hooks/useStorage';
import { t } from '../i18n';
import { MiniDomino } from './MiniDomino';

interface GameSummaryModalProps {
  roundScores: number[];
  totalScore: number;
  pendingScore?: number;
  onSaveScore: (index: number, points: number) => void;
  onClose: () => void;
  onResetGame: () => void;
}

export function GameSummaryModal({
  roundScores, totalScore, pendingScore, onSaveScore, onClose, onResetGame,
}: GameSummaryModalProps) {
  const [confirmReset, setConfirmReset] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const points = parseRoundScore(draft);
  const finished = roundScores.length === MAX_ROUNDS;
  const scores = finished ? roundScores : [...roundScores, pendingScore];

  const editor = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = editor.current;
    const viewport = window.visualViewport;
    if (!panel || !viewport) return;

    // A mobile keyboard may pan the visible area without resizing the page.
    const align = () => {
      panel.style.setProperty('--visible-top', `${viewport.offsetTop}px`);
      panel.style.setProperty('--visible-height', `${viewport.height}px`);
    };
    align();
    viewport.addEventListener('resize', align);
    viewport.addEventListener('scroll', align);
    return () => {
      viewport.removeEventListener('resize', align);
      viewport.removeEventListener('scroll', align);
    };
  }, [editing]);

  if (editing !== null) {
    return (
      <>
        <div className="sheet-backdrop" onClick={() => setEditing(null)} aria-hidden="true" />
        <div
          ref={editor}
          className="score-editor-panel"
          role="dialog"
          aria-modal="true"
          aria-labelledby="round-editor-title"
          onKeyDown={event => { if (event.key === 'Escape') setEditing(null); }}
        >
          <form
            className="round-editor"
            onSubmit={event => {
              event.preventDefault();
              if (points === null) return;
              onSaveScore(editing, points);
              setEditing(null);
            }}
          >
            <label id="round-editor-title" htmlFor="round-score">
              {t.round} {editing + 1} · {MAX_ROUNDS - editing - 1}|{MAX_ROUNDS - editing - 1}
            </label>
            <input
              id="round-score"
              className="text-input"
              type="text"
              inputMode="numeric"
              enterKeyHint="done"
              autoComplete="off"
              autoFocus
              onFocus={event => event.target.select()}
              placeholder={t.enterScore}
              value={draft}
              onChange={event => setDraft(event.target.value)}
              aria-invalid={draft !== '' && points === null}
            />
            {draft !== '' && points === null && <small role="alert">{t.invalidScore}</small>}
            <div className="round-editor__actions">
              <button type="button" className="btn btn--secondary" onClick={() => setEditing(null)}>
                {t.cancelScore}
              </button>
              <button type="submit" className="btn btn--primary" disabled={points === null}>
                {editing === roundScores.length ? t.saveRound : t.saveScore}
              </button>
            </div>
          </form>
        </div>
      </>
    );
  }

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

          <p className="sheet-subtitle">{t.scoreHint}</p>
          <ol className="round-history" aria-label={t.history}>
            {scores.map((score, index) => {
              const value = MAX_ROUNDS - index - 1;
              const current = index === roundScores.length;
              return (
                <li key={index} aria-current={current ? 'step' : undefined}>
                  <button
                    type="button"
                    className="round-score-button"
                    onClick={() => {
                      setConfirmReset(false);
                      setDraft(score === undefined ? '' : String(score));
                      setEditing(index);
                    }}
                  >
                    <MiniDomino size="sm" horizontal sideA={value} sideB={value} />
                    <span className="round-pair">{value}|{value}</span>
                    <span>
                      {current ? t.current : `${t.round} ${index + 1}`}
                      {current && <small>{score === undefined ? t.enterScore : t.pending}</small>}
                    </span>
                    <strong>{score === undefined ? '—' : `${score} pts`}</strong>
                    <Pencil size={16} aria-label={current ? t.enterScore : t.changeScore} />
                  </button>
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
