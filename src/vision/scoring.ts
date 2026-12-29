import { DEFAULT_RULE_CONFIG, DetectedTile, RuleConfig } from './types';

export interface TileScoreResult {
  points: number;
  isDoubleBlank: boolean;
  isValid: boolean;
}

export interface TileSummary {
  totalPoints: number;
  tileCount: number;
  doubleBlankCount: number;
  uncertainCount: number;
}

/**
 * Returns true when n is a valid integer pip count for a Double-12 domino half (0..12).
 */
export function validatePipCount(n: number): boolean {
  return Number.isInteger(n) && n >= 0 && n <= 12;
}

/**
 * Computes the score of a single Mexican Train Double-12 tile.
 * Double-blank (0 | 0) is worth 60 points when `rules.doubleBlankWorth60` is enabled.
 */
export function scoreTile(
  sideA: number,
  sideB: number,
  rules: RuleConfig = DEFAULT_RULE_CONFIG
): TileScoreResult {
  if (!validatePipCount(sideA) || !validatePipCount(sideB)) {
    return {
      points: 0,
      isDoubleBlank: false,
      isValid: false,
    };
  }

  const isDoubleBlank = sideA === 0 && sideB === 0;
  if (isDoubleBlank) {
    return {
      points: rules.doubleBlankWorth60 ? 60 : 0,
      isDoubleBlank: true,
      isValid: true,
    };
  }

  return {
    points: sideA + sideB,
    isDoubleBlank: false,
    isValid: true,
  };
}

/**
 * Aggregates total points and status counts across a set of detected tiles,
 * re-evaluating each tile against the active rule config.
 */
export function summarizeTiles(
  tiles: ReadonlyArray<Pick<DetectedTile, 'sideA' | 'sideB' | 'isUncertain'>>,
  rules: RuleConfig = DEFAULT_RULE_CONFIG
): TileSummary {
  let totalPoints = 0;
  let doubleBlankCount = 0;
  let uncertainCount = 0;

  for (let i = 0; i < tiles.length; i++) {
    const tile = tiles[i];
    const scored = scoreTile(tile.sideA, tile.sideB, rules);
    if (scored.isValid) {
      totalPoints += scored.points;
      if (scored.isDoubleBlank) {
        doubleBlankCount++;
      }
    }
    if (tile.isUncertain || !scored.isValid) {
      uncertainCount++;
    }
  }

  return {
    totalPoints,
    tileCount: tiles.length,
    doubleBlankCount,
    uncertainCount,
  };
}
