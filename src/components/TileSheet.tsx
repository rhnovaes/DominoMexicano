import { useRef } from 'react';
import { Minus, Plus, RotateCcw, Star, X } from 'lucide-react';
import { scoreTile, type DetectedTile } from '../vision';
import { MiniDomino } from './MiniDomino';

export type ReviewTile = Pick<DetectedTile,
  'id' | 'sideA' | 'sideB' | 'manualOverride' | 'isUncertain' | 'confidence'
>;

export interface TileSheetProps {
  tiles: ReviewTile[];
  onAddTile: (a: number, b: number) => void;
  onRemoveTile: (id: number) => void;
  selectedTileId: number | null;
  doubleBlankWorth60: boolean;
  onSelectTile: (id: number | null) => void;
  onOverrideTile: (id: number, sideA: number, sideB: number) => void;
  onClearOverride: (id: number) => void;
  onClose: () => void;
}

const PIP_VALUES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

export function TileSheet({
  tiles,
  selectedTileId,
  doubleBlankWorth60,
  onSelectTile,
  onAddTile,
  onRemoveTile,
  onOverrideTile,
  onClearOverride,
  onClose,
}: TileSheetProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const rules = { doubleBlankWorth60 };
  const scoredTiles = tiles.map((tile) => ({
    tile,
    score: scoreTile(tile.sideA, tile.sideB, rules),
  }));

  const totalPoints = scoredTiles.reduce((sum, item) => sum + item.score.points, 0);
  const doubleBlankCount = scoredTiles.filter((item) => item.score.isDoubleBlank).length;

  const selected =
    selectedTileId !== null
      ? scoredTiles.find((item) => item.tile.id === selectedTileId) ?? null
      : null;

  const updateSide = (side: 'A' | 'B', nextValue: number) => {
    if (!selected) return;
    const clamped = Math.max(0, Math.min(12, nextValue));
    const nextA = side === 'A' ? clamped : selected.tile.sideA;
    const nextB = side === 'B' ? clamped : selected.tile.sideB;
    onOverrideTile(selected.tile.id, nextA, nextB);
  };

  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} aria-hidden="true" />
      <div
        id="sheet-tiles"
        className="bottom-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sheet-tiles-title"
      >
        <div className="sheet-handle" aria-hidden="true" />

        <div className="sheet-header">
          <div className="sheet-header__text">
            <h2 id="sheet-tiles-title" className="sheet-title">
              Peças da rodada
            </h2>
            <p className="sheet-subtitle">
              Toque em uma peça para editar ou remover.
            </p>
          </div>
          <button
            id="btn-close-tiles"
            type="button"
            className="icon-btn icon-btn--sm icon-btn--ghost"
            onClick={onClose}
            aria-label="Fechar peças detectadas"
          >
            <X size={18} />
          </button>
        </div>

        <div ref={bodyRef} className="sheet-body">
          <div className="tile-summary-bar">
            <div className="tile-summary-bar__stat">
              <span className="tile-summary-bar__label">Total</span>
              <span
                className={`tile-summary-bar__value ${
                  doubleBlankCount > 0 && doubleBlankWorth60
                    ? 'tile-summary-bar__value--gold'
                    : ''
                }`}
              >
                {totalPoints}
              </span>
            </div>
            <div className="tile-summary-bar__stat">
              <span className="tile-summary-bar__label">Peças</span>
              <span className="tile-summary-bar__value">{tiles.length}</span>
            </div>
            <div className="tile-summary-bar__stat">
              <span className="tile-summary-bar__label">Duplo Branco</span>
              <span
                className={`tile-summary-bar__value ${
                  doubleBlankCount > 0 ? 'tile-summary-bar__value--gold' : ''
                }`}
              >
                {doubleBlankCount}
              </span>
            </div>
          </div>

          <form
            className="add-tile"
            onSubmit={(event) => {
              event.preventDefault();
              const values = new FormData(event.currentTarget);
              onAddTile(Number(values.get('A')), Number(values.get('B')));
              event.currentTarget.reset();
            }}
          >
            {['A', 'B'].map(side => (
              <label key={side}>
                Lado {side}
                <select name={side} required defaultValue="">
                  <option value="" disabled>–</option>
                  {PIP_VALUES.map(n => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
            ))}
            <button className="btn btn--primary btn--sm" type="submit">
              <Plus size={16} aria-hidden="true" /> Adicionar
            </button>
          </form>

          {selected && (
            <div className="tile-editor" aria-label="Editor manual da peça selecionada">
              <div className="tile-editor__preview">
                <MiniDomino
                  sideA={selected.tile.sideA}
                  sideB={selected.tile.sideB}
                  size="lg"
                  horizontal
                  isDoubleBlank={selected.score.isDoubleBlank && doubleBlankWorth60}
                  isUncertain={selected.tile.isUncertain}
                />
                <div className="tile-editor__points">
                  <span className="tile-editor__points-label">
                    {selected.tile.manualOverride ? 'Valor manual' : 'Valor da peça'}
                  </span>
                  <span
                    className={`tile-editor__points-value ${
                      selected.score.isDoubleBlank && doubleBlankWorth60
                        ? 'tile-editor__points-value--gold'
                        : ''
                    }`}
                  >
                    {selected.score.points} pts
                  </span>
                </div>
              </div>

              <div className="tile-editor__controls">
                <div className="value-stepper">
                  <span className="value-stepper__label">Lado A</span>
                  <div className="value-stepper__row">
                    <button
                      id="btn-side-a-dec"
                      type="button"
                      className="value-stepper__btn"
                      onClick={() => updateSide('A', selected.tile.sideA - 1)}
                      disabled={selected.tile.sideA <= 0}
                      aria-label="Diminuir lado A"
                    >
                      <Minus size={16} />
                    </button>
                    <span className="value-stepper__value">{selected.tile.sideA}</span>
                    <button
                      id="btn-side-a-inc"
                      type="button"
                      className="value-stepper__btn"
                      onClick={() => updateSide('A', selected.tile.sideA + 1)}
                      disabled={selected.tile.sideA >= 12}
                      aria-label="Aumentar lado A"
                    >
                      <Plus size={16} />
                    </button>
                  </div>
                </div>

                <div className="value-stepper">
                  <span className="value-stepper__label">Lado B</span>
                  <div className="value-stepper__row">
                    <button
                      id="btn-side-b-dec"
                      type="button"
                      className="value-stepper__btn"
                      onClick={() => updateSide('B', selected.tile.sideB - 1)}
                      disabled={selected.tile.sideB <= 0}
                      aria-label="Diminuir lado B"
                    >
                      <Minus size={16} />
                    </button>
                    <span className="value-stepper__value">{selected.tile.sideB}</span>
                    <button
                      id="btn-side-b-inc"
                      type="button"
                      className="value-stepper__btn"
                      onClick={() => updateSide('B', selected.tile.sideB + 1)}
                      disabled={selected.tile.sideB >= 12}
                      aria-label="Aumentar lado B"
                    >
                      <Plus size={16} />
                    </button>
                  </div>
                </div>
              </div>

              <div className="value-stepper">
                <span className="value-stepper__label">Atalho rápido · Lado A</span>
                <div className="value-grid" role="group" aria-label="Escolher valor do lado A">
                  {PIP_VALUES.map((n) => (
                    <button
                      key={`a-${n}`}
                      type="button"
                      className={`value-grid__btn ${
                        selected.tile.sideA === n ? 'value-grid__btn--active' : ''
                      }`}
                      onClick={() => updateSide('A', n)}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <div className="value-stepper">
                <span className="value-stepper__label">Atalho rápido · Lado B</span>
                <div className="value-grid" role="group" aria-label="Escolher valor do lado B">
                  {PIP_VALUES.map((n) => (
                    <button
                      key={`b-${n}`}
                      type="button"
                      className={`value-grid__btn ${
                        selected.tile.sideB === n ? 'value-grid__btn--active' : ''
                      }`}
                      onClick={() => updateSide('B', n)}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => onRemoveTile(selected.tile.id)}
              >
                Remover peça {selected.tile.sideA} | {selected.tile.sideB}
              </button>
              {selected.tile.manualOverride && selected.tile.id > 0 && (
                <button
                  id="btn-clear-override"
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => onClearOverride(selected.tile.id)}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  <span>Restaurar automático</span>
                </button>
              )}
            </div>
          )}

          {scoredTiles.length === 0 ? (
            <div className="history-empty">
              <strong>Nenhuma peça no quadro</strong>
              <span>
                Escolha os dois lados acima para adicionar uma peça ou faça uma nova leitura.
              </span>
            </div>
          ) : (
            <div className="tile-list" role="list">
              {scoredTiles.map(({ tile, score }) => {
                const isSelected = selected?.tile.id === tile.id;
                const isGold = score.isDoubleBlank && doubleBlankWorth60;
                const classes = [
                  'tile-chip',
                  isSelected ? 'tile-chip--selected' : '',
                  isGold ? 'tile-chip--double-blank' : '',
                  tile.isUncertain && !tile.manualOverride ? 'tile-chip--uncertain' : '',
                  tile.manualOverride ? 'tile-chip--manual' : '',
                ]
                  .filter(Boolean)
                  .join(' ');

                return (
                  <button
                    key={tile.id}
                    type="button"
                    className={classes}
                    onClick={() => {
                      onSelectTile(isSelected ? null : tile.id);
                      if (!isSelected && bodyRef.current) bodyRef.current.scrollTop = 0;
                    }}
                    aria-pressed={isSelected}
                  >
                    <MiniDomino
                      sideA={tile.sideA}
                      sideB={tile.sideB}
                      size="sm"
                      isDoubleBlank={isGold}
                      isUncertain={tile.isUncertain}
                    />
                    <div className="tile-chip__meta">
                      <span className="tile-chip__pair">
                        {tile.sideA} | {tile.sideB}
                      </span>
                      <span className="tile-chip__pts">{score.points} pts</span>
                      {isGold ? (
                        <span className="tile-chip__badge tile-chip__badge--gold">
                          <Star size={10} fill="currentColor" aria-hidden="true" />
                          &nbsp;Duplo Branco · 60 pts
                        </span>
                      ) : tile.manualOverride ? (
                        <span className="tile-chip__badge">Manual</span>
                      ) : tile.isUncertain ? (
                        <span className="tile-chip__badge tile-chip__badge--warn">
                          Incerta · tocar para corrigir
                        </span>
                      ) : (
                        <span className="tile-chip__badge">
                          Confiança {Math.round(tile.confidence * 100)}%
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="sheet-footer">
          <span className="sheet-subtitle">
            {tiles.length > 0 ? 'Toque na peça para editar os lados.' : 'Aguardando peças…'}
          </span>
          <button
            id="btn-done-tiles"
            type="button"
            className="btn btn--primary btn--sm"
            onClick={onClose}
          >
            Concluir
          </button>
        </div>
      </div>
    </>
  );
}
