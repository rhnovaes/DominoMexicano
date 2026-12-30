import { beforeEach, describe, expect, it } from 'vitest';
import {
  GAME_STORAGE_KEY,
  MAX_ROUNDS,
  loadGameState,
  normalizeGameState,
  saveGameState,
} from './useStorage';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

beforeEach(() => {
  const storage = new MemoryStorage();
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: storage },
    configurable: true,
  });
});

describe('useGameStorage (anonymous 13-round scoring)', () => {
  it('returns empty state when nothing is stored', () => {
    expect(loadGameState()).toEqual({ roundScores: [] });
  });

  it('caps rounds at MAX_ROUNDS (13) and drops invalid entries', () => {
    const raw = {
      roundScores: [10, 60, -5, 'bad', NaN, 23, 0, 15, 8, 12, 17, 4, 9, 11, 22, 99, 100],
      extraPersonalData: 'must-be-dropped',
    };
    const normalized = normalizeGameState(raw);
    expect(normalized.roundScores.length).toBe(MAX_ROUNDS);
    expect(normalized.roundScores).toEqual([10, 60, 23, 0, 15, 8, 12, 17, 4, 9, 11, 22, 99]);
    expect(JSON.stringify(normalized)).not.toContain('extraPersonalData');
  });

  it('round-trips anonymous numeric round scores cleanly', () => {
    saveGameState({ roundScores: [60, 17, 232] });
    const raw = window.localStorage.getItem(GAME_STORAGE_KEY);
    expect(raw).toBe('{"roundScores":[60,17,232]}');
    expect(loadGameState()).toEqual({ roundScores: [60, 17, 232] });
  });

  it('handles corrupted localStorage JSON safely', () => {
    window.localStorage.setItem(GAME_STORAGE_KEY, '{broken');
    expect(loadGameState()).toEqual({ roundScores: [] });
  });
});

it('keeps working if browser privacy settings block access to localStorage', () => {
  Object.defineProperty(window, 'localStorage', {
    get() { throw new DOMException('Access denied', 'SecurityError'); },
  });
  expect(loadGameState()).toEqual({ roundScores: [] });
  expect(() => saveGameState({ roundScores: [232] })).not.toThrow();
});

it('rejects oversized or unsafe score data from the browser', () => {
  window.localStorage.setItem(GAME_STORAGE_KEY, ' '.repeat(4096) + '{"roundScores":[42]}');
  expect(loadGameState().roundScores).toEqual([]);
  expect(normalizeGameState({ roundScores: [Number.MAX_VALUE, 0, 12] }).roundScores).toEqual([0, 12]);
});
