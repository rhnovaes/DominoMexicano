import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  HISTORY_STORAGE_KEY,
  SETTINGS_STORAGE_KEY,
  getNextRoundNumber,
  loadHistory,
  loadSettings,
  normalizeHistory,
  normalizeSettings,
  saveHistory,
  saveSettings,
  type SavedRound,
} from './useStorage';

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(data.keys())[index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
  };
}

describe('useStorage helpers', () => {
  it('returns default settings when storage is empty or corrupted', () => {
    const storage = createMemoryStorage();
    expect(loadSettings(storage)).toEqual(DEFAULT_SETTINGS);

    storage.setItem(SETTINGS_STORAGE_KEY, '{broken json');
    expect(loadSettings(storage)).toEqual(DEFAULT_SETTINGS);
  });

  it('normalizes and clamps sensitivity values', () => {
    expect(normalizeSettings({ sensitivity: 2.5 }).sensitivity).toBe(1);
    expect(normalizeSettings({ sensitivity: -0.4 }).sensitivity).toBe(0);
    expect(normalizeSettings({ sensitivity: Number.NaN }).sensitivity).toBe(0.5);
    expect(
      normalizeSettings({ doubleBlankWorth60: false, soundEnabled: false })
    ).toEqual({
      ...DEFAULT_SETTINGS,
      doubleBlankWorth60: false,
      soundEnabled: false,
    });
  });

  it('persists and restores settings round-trip', () => {
    const storage = createMemoryStorage();
    const updated = {
      doubleBlankWorth60: false,
      soundEnabled: false,
      showPipDots: true,
      sensitivity: 0.72,
      hapticEnabled: false,
    };

    expect(saveSettings(updated, storage)).toBe(true);
    expect(loadSettings(storage)).toEqual(updated);
  });

  it('strips legacy playerName, assigns sequential roundNumber, and sorts newest-first', () => {
    const raw = [
      { id: '', playerName: 'Invalid' },
      {
        id: 'r2',
        playerName: 'Carlos',
        score: 24,
        tileCount: 1,
        doubleBlankCount: 0,
        timestamp: 2000,
        tilesSnapshot: [{ left: 12, right: 12, points: 24 }],
      },
      {
        id: 'r1',
        playerName: '  Ana  ',
        score: 75,
        tileCount: 2,
        doubleBlankCount: 1,
        timestamp: 1000,
        tilesSnapshot: [
          { left: 0, right: 0, points: 60, isDoubleBlank: true },
          { left: 9, right: 6, points: 15 },
          { left: 'bad', right: 2, points: 2 },
        ],
      },
    ];

    const normalized = normalizeHistory(raw);
    expect(normalized).toHaveLength(2);

    // Newest first, numbered oldest-to-newest
    expect(normalized[0].id).toBe('r2');
    expect(normalized[0].roundNumber).toBe(2);
    expect(normalized[1].id).toBe('r1');
    expect(normalized[1].roundNumber).toBe(1);
    expect(normalized[1].tilesSnapshot).toHaveLength(2);

    // Strict zero-PII check
    for (const round of normalized) {
      expect('playerName' in round).toBe(false);
    }
    expect(JSON.stringify(normalized)).not.toContain('playerName');
    expect(JSON.stringify(normalized)).not.toContain('Ana');
    expect(JSON.stringify(normalized)).not.toContain('Carlos');
  });

  it('computes next anonymous roundNumber after existing and missing values', () => {
    expect(getNextRoundNumber([])).toBe(1);
    expect(getNextRoundNumber([{ roundNumber: 1 }, { roundNumber: 4 }])).toBe(5);

    const mixed = normalizeHistory([
      { id: 'old', roundNumber: 3, score: 10, tileCount: 1, doubleBlankCount: 0, timestamp: 100, tilesSnapshot: [] },
      { id: 'legacy-new', playerName: 'Removed', score: 20, tileCount: 1, doubleBlankCount: 0, timestamp: 200, tilesSnapshot: [] },
    ]);
    expect(mixed[0].id).toBe('legacy-new');
    expect(mixed[0].roundNumber).toBe(4);
    expect('playerName' in mixed[0]).toBe(false);
  });

  it('persists anonymous history round-trip and scrubs legacy PII on save', () => {
    const storage = createMemoryStorage();
    const rounds: SavedRound[] = [
      {
        id: 'abc',
        roundNumber: 1,
        score: 82,
        tileCount: 3,
        doubleBlankCount: 1,
        timestamp: 1700000000000,
        tilesSnapshot: [
          { left: 0, right: 0, points: 60, isDoubleBlank: true },
          { left: 10, right: 12, points: 22 },
        ],
      },
    ];

    expect(saveHistory(rounds, storage)).toBe(true);
    expect(loadHistory(storage)).toEqual(rounds);

    // Ensure saving a raw legacy entry with extra PII key strips it before writing
    const withLegacy = [{ ...rounds[0], playerName: 'ShouldNotBeSaved' }] as unknown as SavedRound[];
    expect(saveHistory(withLegacy, storage)).toBe(true);
    const storedRaw = storage.getItem(HISTORY_STORAGE_KEY) ?? '';
    expect(storedRaw).not.toContain('playerName');
    expect(storedRaw).not.toContain('ShouldNotBeSaved');

    storage.setItem(HISTORY_STORAGE_KEY, 'not-json');
    expect(loadHistory(storage)).toEqual([]);
  });
});
