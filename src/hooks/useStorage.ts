import { useCallback, useEffect, useState } from 'react';

// Persist only the scores. Keep the original storage key across upgrades.
export const MAX_ROUNDS = 13;
export const GAME_STORAGE_KEY = 'domino-mexicano:game:v2';

export interface GameState {
  roundScores: number[];
}

export const EMPTY_GAME_STATE: GameState = {
  roundScores: [],
};

export function normalizeGameState(raw: unknown): GameState {
  if (!raw || typeof raw !== 'object') {
    return { roundScores: [] };
  }
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.roundScores)) {
    return { roundScores: [] };
  }
  const cleaned = obj.roundScores
    .map((v) => {
      if (typeof v !== 'number' || v > Number.MAX_SAFE_INTEGER / MAX_ROUNDS || !Number.isFinite(v) || v < 0) return null;
      return Math.round(v);
    })
    .filter((v): v is number => v !== null)
    .slice(0, MAX_ROUNDS);

  return { roundScores: cleaned };
}

export function loadGameState(): GameState {
  if (typeof window === 'undefined') {
    return { roundScores: [] };
  }
  try {
    const raw = window.localStorage.getItem(GAME_STORAGE_KEY);
    if (!raw || raw.length > 4096) return { roundScores: [] };
    return normalizeGameState(JSON.parse(raw));
  } catch {
    return { roundScores: [] };
  }
}

export function saveGameState(state: GameState): void {
  if (typeof window === 'undefined') return;
  try {
    const safe = normalizeGameState(state);
    window.localStorage.setItem(GAME_STORAGE_KEY, JSON.stringify(safe));
  } catch {
    // Storage quota or privacy mode — ignore silently
  }
}

const MAX_SCORE = Math.floor(Number.MAX_SAFE_INTEGER / MAX_ROUNDS);

export function parseRoundScore(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  const points = Number(value);
  return points <= MAX_SCORE ? points : null;
}

/** A score can replace a completed round or append the next round, never skip one. */
export function withRoundScore(state: GameState, index: number, points: number): GameState {
  if (!Number.isInteger(index) || index < 0 || index > state.roundScores.length || index >= MAX_ROUNDS ||
      !Number.isSafeInteger(points) || points < 0 || points > MAX_SCORE) return state;
  const roundScores = [...state.roundScores];
  roundScores[index] = points;
  return { roundScores };
}

export interface UseGameStorageReturn {
  roundScores: number[];
  currentRound: number;
  completedRounds: number;
  totalScore: number;
  isGameOver: boolean;
  setRoundScore: (index: number, points: number) => void;
  resetGame: () => void;
}

export function useGameStorage(): UseGameStorageReturn {
  const [state, setState] = useState<GameState>(() => loadGameState());

  useEffect(() => {
    saveGameState(state);
  }, [state]);

  const completedRounds = state.roundScores.length;
  const isGameOver = completedRounds >= MAX_ROUNDS;
  const currentRound = isGameOver ? MAX_ROUNDS : completedRounds + 1;
  const totalScore = state.roundScores.reduce((acc, s) => acc + s, 0);

  const setRoundScore = useCallback((index: number, points: number) => {
    setState(prev => withRoundScore(prev, index, points));
  }, []);

  const resetGame = useCallback(() => setState({ roundScores: [] }), []);

  return {
    roundScores: state.roundScores,
    currentRound,
    completedRounds,
    totalScore,
    isGameOver,
    setRoundScore,
    resetGame,
  };
}
