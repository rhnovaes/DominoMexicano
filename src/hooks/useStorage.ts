import { useCallback, useEffect, useState } from 'react';

/**
 * Estado mínimo e 100% anônimo da partida (13 rodadas).
 * Privacidade:
 * - Nenhuma foto ou imagem é salva no dispositivo ou enviada para servidores.
 * - Sem login, sem senha, sem nomes e sem nenhum dado pessoal.
 * - Armazena apenas a lista numérica de pontuações das rodadas (ex.: [42, 60, 17]).
 */

export const MAX_ROUNDS = 13;
export const GAME_STORAGE_KEY = 'domino-mexicano:game:v2';

export interface GameState {
  /** Pontuação numérica de cada rodada já somada (0..13 itens). */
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
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return null;
      return Math.round(v);
    })
    .filter((v): v is number => v !== null)
    .slice(0, MAX_ROUNDS);

  return { roundScores: cleaned };
}

export function loadGameState(): GameState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { roundScores: [] };
  }
  try {
    const raw = window.localStorage.getItem(GAME_STORAGE_KEY);
    if (!raw) return { roundScores: [] };
    return normalizeGameState(JSON.parse(raw));
  } catch {
    return { roundScores: [] };
  }
}

export function saveGameState(state: GameState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const safe = normalizeGameState(state);
    window.localStorage.setItem(GAME_STORAGE_KEY, JSON.stringify(safe));
  } catch {
    // Storage quota or privacy mode — ignore silently
  }
}

export interface UseGameStorageReturn {
  roundScores: number[];
  /** Número da rodada atual (1..13). Quando isGameOver = true, permanece 13. */
  currentRound: number;
  /** Quantidade de rodadas já somadas (0..13). */
  completedRounds: number;
  /** Pontuação acumulada de todas as rodadas até então. */
  totalScore: number;
  /** Verdadeiro quando as 13 rodadas foram concluídas. */
  isGameOver: boolean;
  /** Soma a pontuação da rodada atual e avança uma rodada. */
  addRoundScore: (points: number) => { roundNumber: number; totalScore: number; isGameOver: boolean };
  /** Reinicia o jogo para Rodada 1/13 e 0 pontos. */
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

  const addRoundScore = useCallback(
    (points: number) => {
      const safePts = Math.max(0, Math.round(Number.isFinite(points) ? points : 0));
      let roundNumber = currentRound;
      let nextTotal = totalScore;
      let nextGameOver = isGameOver;

      setState((prev) => {
        if (prev.roundScores.length >= MAX_ROUNDS) {
          roundNumber = MAX_ROUNDS;
          nextTotal = prev.roundScores.reduce((a, b) => a + b, 0);
          nextGameOver = true;
          return prev;
        }
        const nextScores = [...prev.roundScores, safePts];
        roundNumber = nextScores.length;
        nextTotal = nextScores.reduce((a, b) => a + b, 0);
        nextGameOver = nextScores.length >= MAX_ROUNDS;
        const nextState = { roundScores: nextScores };
        saveGameState(nextState);
        return nextState;
      });

      return { roundNumber, totalScore: nextTotal, isGameOver: nextGameOver };
    },
    [currentRound, isGameOver, totalScore]
  );

  const resetGame = useCallback(() => {
    const empty: GameState = { roundScores: [] };
    setState(empty);
    saveGameState(empty);
  }, []);

  return {
    roundScores: state.roundScores,
    currentRound,
    completedRounds,
    totalScore,
    isGameOver,
    addRoundScore,
    resetGame,
  };
}
