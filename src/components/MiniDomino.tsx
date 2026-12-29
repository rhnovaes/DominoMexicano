import { memo } from 'react';

export interface MiniDominoProps {
  sideA: number;
  sideB: number;
  size?: 'sm' | 'md' | 'lg';
  horizontal?: boolean;
  isDoubleBlank?: boolean;
  isUncertain?: boolean;
  className?: string;
}

/**
 * Posições [coluna, linha] em grade 3×3 para valores 1..9
 * e grade densa 3×4 para valores 10..12.
 */
const PIP_GRID_CELLS: Record<number, ReadonlyArray<readonly [number, number]>> = {
  0: [],
  1: [[2, 2]],
  2: [
    [1, 1],
    [3, 3],
  ],
  3: [
    [1, 1],
    [2, 2],
    [3, 3],
  ],
  4: [
    [1, 1],
    [3, 1],
    [1, 3],
    [3, 3],
  ],
  5: [
    [1, 1],
    [3, 1],
    [2, 2],
    [1, 3],
    [3, 3],
  ],
  6: [
    [1, 1],
    [3, 1],
    [1, 2],
    [3, 2],
    [1, 3],
    [3, 3],
  ],
  7: [
    [1, 1],
    [3, 1],
    [1, 2],
    [2, 2],
    [3, 2],
    [1, 3],
    [3, 3],
  ],
  8: [
    [1, 1],
    [2, 1],
    [3, 1],
    [1, 2],
    [3, 2],
    [1, 3],
    [2, 3],
    [3, 3],
  ],
  9: [
    [1, 1],
    [2, 1],
    [3, 1],
    [1, 2],
    [2, 2],
    [3, 2],
    [1, 3],
    [2, 3],
    [3, 3],
  ],
  10: [
    [1, 1],
    [2, 1],
    [3, 1],
    [1, 2],
    [3, 2],
    [1, 3],
    [3, 3],
    [1, 4],
    [2, 4],
    [3, 4],
  ],
  11: [
    [1, 1],
    [2, 1],
    [3, 1],
    [1, 2],
    [2, 2],
    [3, 2],
    [1, 3],
    [3, 3],
    [1, 4],
    [2, 4],
    [3, 4],
  ],
  12: [
    [1, 1],
    [2, 1],
    [3, 1],
    [1, 2],
    [2, 2],
    [3, 2],
    [1, 3],
    [2, 3],
    [3, 3],
    [1, 4],
    [2, 4],
    [3, 4],
  ],
};

function clampPip(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(12, Math.round(value)));
}

function DominoHalf({ value }: { value: number }) {
  const safe = clampPip(value);

  if (safe === 0) {
    return (
      <div className="mini-domino__half" aria-hidden="true">
        <span className="mini-domino__blank-mark" />
      </div>
    );
  }

  const cells = PIP_GRID_CELLS[safe] ?? [];
  const isDense = safe >= 10;

  return (
    <div className="mini-domino__half" aria-hidden="true">
      <div className={isDense ? 'mini-domino__pips mini-domino__pips--dense' : 'mini-domino__pips'}>
        {cells.map(([col, row], idx) => (
          <span
            key={idx}
            className="mini-domino__pip"
            data-value={safe}
            style={{ gridColumn: col, gridRow: row }}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * Miniatura estilizada em CSS de uma peça de Dominó Mexicano (Duplo-12)
 * com pintas coloridas fiéis ao conjunto tradicional.
 */
export const MiniDomino = memo(function MiniDomino({
  sideA,
  sideB,
  size = 'md',
  horizontal = false,
  isDoubleBlank,
  isUncertain = false,
  className = '',
}: MiniDominoProps) {
  const a = clampPip(sideA);
  const b = clampPip(sideB);
  const doubleBlank = isDoubleBlank ?? (a === 0 && b === 0);

  const classes = [
    'mini-domino',
    size === 'sm' ? 'mini-domino--sm' : size === 'lg' ? 'mini-domino--lg' : '',
    horizontal ? 'mini-domino--horizontal' : '',
    doubleBlank ? 'mini-domino--double-blank' : '',
    isUncertain && !doubleBlank ? 'mini-domino--uncertain' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const ariaLabel = doubleBlank
    ? 'Peça duplo branco 0 e 0'
    : `Peça ${a} e ${b}`;

  return (
    <div className={classes} role="img" aria-label={ariaLabel}>
      <DominoHalf value={a} />
      <div className="mini-domino__divider" aria-hidden="true">
        <span className="mini-domino__pin" />
      </div>
      <DominoHalf value={b} />
    </div>
  );
});
