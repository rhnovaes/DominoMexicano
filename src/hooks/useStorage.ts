/**
 * Armazenamento local estritamente anônimo (localStorage).
 * Privacidade: zero coleta de dados pessoais, zero autenticação/login/senha
 * e zero envio de dados ou imagens pela rede. Apenas preferências técnicas
 * e totais numéricos anônimos de rodadas ficam salvos no dispositivo.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export const SETTINGS_STORAGE_KEY = 'domino-mexicano:settings:v1';
export const HISTORY_STORAGE_KEY = 'domino-mexicano:history:v1';

export interface AppSettings {
  doubleBlankWorth60: boolean;
  soundEnabled: boolean;
  showPipDots: boolean;
  sensitivity: number;
  hapticEnabled: boolean;
}

export interface TileSnapshot {
  id?: string;
  left: number;
  right: number;
  points: number;
  isDoubleBlank?: boolean;
  confidence?: number;
}

export interface SavedRound {
  id: string;
  roundNumber: number;
  score: number;
  tileCount: number;
  doubleBlankCount: number;
  timestamp: number;
  tilesSnapshot: TileSnapshot[];
}

export interface NewSavedRound {
  score: number;
  tileCount: number;
  doubleBlankCount: number;
  tilesSnapshot: TileSnapshot[];
  timestamp?: number;
}

export const DEFAULT_SETTINGS: AppSettings = {
  doubleBlankWorth60: true,
  soundEnabled: true,
  showPipDots: true,
  sensitivity: 0.5,
  hapticEnabled: true,
};

function getSafeStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    return window.localStorage;
  } catch {
    return null;
  }
}

function clampSensitivity(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_SETTINGS.sensitivity;
  }
  return Math.min(1, Math.max(0, Math.round(value * 100) / 100));
}

function generateRoundId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `round-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Returns the next sequential anonymous round number based on existing entries.
 */
export function getNextRoundNumber(history: Pick<SavedRound, 'roundNumber'>[]): number {
  let maxNumber = 0;
  for (const round of history) {
    if (
      typeof round.roundNumber === 'number' &&
      Number.isInteger(round.roundNumber) &&
      round.roundNumber > maxNumber
    ) {
      maxNumber = round.roundNumber;
    }
  }
  return maxNumber + 1;
}

/**
 * Normalizes untrusted JSON into a valid AppSettings object.
 */
export function normalizeSettings(raw: unknown): AppSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SETTINGS };
  }

  const candidate = raw as Partial<Record<keyof AppSettings, unknown>>;

  return {
    doubleBlankWorth60:
      typeof candidate.doubleBlankWorth60 === 'boolean'
        ? candidate.doubleBlankWorth60
        : DEFAULT_SETTINGS.doubleBlankWorth60,
    soundEnabled:
      typeof candidate.soundEnabled === 'boolean'
        ? candidate.soundEnabled
        : DEFAULT_SETTINGS.soundEnabled,
    showPipDots:
      typeof candidate.showPipDots === 'boolean'
        ? candidate.showPipDots
        : DEFAULT_SETTINGS.showPipDots,
    sensitivity: clampSensitivity(candidate.sensitivity),
    hapticEnabled:
      typeof candidate.hapticEnabled === 'boolean'
        ? candidate.hapticEnabled
        : DEFAULT_SETTINGS.hapticEnabled,
  };
}

function normalizeTileSnapshot(raw: unknown): TileSnapshot | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const tile = raw as Partial<Record<keyof TileSnapshot, unknown>>;
  if (
    typeof tile.left !== 'number' ||
    !Number.isFinite(tile.left) ||
    typeof tile.right !== 'number' ||
    !Number.isFinite(tile.right) ||
    typeof tile.points !== 'number' ||
    !Number.isFinite(tile.points)
  ) {
    return null;
  }

  const normalized: TileSnapshot = {
    left: Math.max(0, Math.round(tile.left)),
    right: Math.max(0, Math.round(tile.right)),
    points: Math.max(0, Math.round(tile.points)),
  };

  if (typeof tile.id === 'string' && tile.id.length > 0) {
    normalized.id = tile.id;
  }
  if (typeof tile.isDoubleBlank === 'boolean') {
    normalized.isDoubleBlank = tile.isDoubleBlank;
  }
  if (typeof tile.confidence === 'number' && Number.isFinite(tile.confidence)) {
    normalized.confidence = Math.min(1, Math.max(0, tile.confidence));
  }

  return normalized;
}

/**
 * Normalizes untrusted JSON into a valid array of anonymous SavedRound records
 * sorted newest first. Strips any legacy personal fields (such as playerName)
 * and backfills sequential roundNumber values oldest-to-newest when missing.
 */
export function normalizeHistory(raw: unknown): SavedRound[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  interface ParsedEntry {
    id: string;
    roundNumber: number | null;
    score: number;
    tileCount: number;
    doubleBlankCount: number;
    timestamp: number;
    tilesSnapshot: TileSnapshot[];
  }

  const parsed: ParsedEntry[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      continue;
    }

    const candidate = item as Record<string, unknown>;
    if (typeof candidate.id !== 'string' || candidate.id.length === 0) {
      continue;
    }

    const tilesSnapshot = Array.isArray(candidate.tilesSnapshot)
      ? candidate.tilesSnapshot
          .map(normalizeTileSnapshot)
          .filter((tile): tile is TileSnapshot => tile !== null)
      : [];

    const roundNumber =
      typeof candidate.roundNumber === 'number' &&
      Number.isInteger(candidate.roundNumber) &&
      candidate.roundNumber > 0
        ? candidate.roundNumber
        : null;

    const score =
      typeof candidate.score === 'number' && Number.isFinite(candidate.score)
        ? Math.max(0, Math.round(candidate.score))
        : 0;

    const tileCount =
      typeof candidate.tileCount === 'number' && Number.isFinite(candidate.tileCount)
        ? Math.max(0, Math.round(candidate.tileCount))
        : tilesSnapshot.length;

    const doubleBlankCount =
      typeof candidate.doubleBlankCount === 'number' &&
      Number.isFinite(candidate.doubleBlankCount)
        ? Math.max(0, Math.round(candidate.doubleBlankCount))
        : 0;

    const timestamp =
      typeof candidate.timestamp === 'number' && Number.isFinite(candidate.timestamp)
        ? candidate.timestamp
        : Date.now();

    // Explicitly construct a clean object containing zero personal data
    parsed.push({
      id: candidate.id,
      roundNumber,
      score,
      tileCount,
      doubleBlankCount,
      timestamp,
      tilesSnapshot,
    });
  }

  // Assign sequential round numbers oldest-to-newest for legacy entries missing roundNumber
  const oldestFirst = [...parsed].sort((a, b) => a.timestamp - b.timestamp);
  let nextFallback = oldestFirst.reduce(
    (max, entry) => (entry.roundNumber !== null && entry.roundNumber > max ? entry.roundNumber : max),
    0
  );

  // If NO entry had a roundNumber, start numbering cleanly from 1 in chronological order
  const anyHasNumber = oldestFirst.some((entry) => entry.roundNumber !== null);
  if (!anyHasNumber) {
    nextFallback = 0;
  }

  const rounds: SavedRound[] = oldestFirst.map((entry) => {
    const assignedNumber =
      entry.roundNumber !== null ? entry.roundNumber : ++nextFallback;

    return {
      id: entry.id,
      roundNumber: assignedNumber,
      score: entry.score,
      tileCount: entry.tileCount,
      doubleBlankCount: entry.doubleBlankCount,
      timestamp: entry.timestamp,
      tilesSnapshot: entry.tilesSnapshot,
    };
  });

  return rounds.sort((a, b) => b.timestamp - a.timestamp);
}

export function loadSettings(storage: Storage | null = getSafeStorage()): AppSettings {
  if (!storage) {
    return { ...DEFAULT_SETTINGS };
  }

  try {
    const raw = storage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_SETTINGS };
    }
    return normalizeSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(
  settings: AppSettings,
  storage: Storage | null = getSafeStorage()
): boolean {
  if (!storage) {
    return false;
  }

  try {
    storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(normalizeSettings(settings)));
    return true;
  } catch {
    return false;
  }
}

export function loadHistory(storage: Storage | null = getSafeStorage()): SavedRound[] {
  if (!storage) {
    return [];
  }

  try {
    const raw = storage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    return normalizeHistory(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveHistory(
  history: SavedRound[],
  storage: Storage | null = getSafeStorage()
): boolean {
  if (!storage) {
    return false;
  }

  try {
    storage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(normalizeHistory(history)));
    return true;
  } catch {
    return false;
  }
}

export interface UseStorageReturn {
  settings: AppSettings;
  updateSetting: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void;
  updateSettings: (partial: Partial<AppSettings>) => void;
  resetSettings: () => void;
  history: SavedRound[];
  addRound: (entry: NewSavedRound) => SavedRound;
  deleteRound: (id: string) => void;
  clearHistory: () => void;
  exportHistoryJson: () => string;
  totalSavedScore: number;
}

/**
 * Manages persistent app settings and anonymous round history in localStorage,
 * with validation, legacy PII scrubbing, quota-safe writes, and cross-tab sync.
 */
export function useStorage(): UseStorageReturn {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [history, setHistory] = useState<SavedRound[]>(() => loadHistory());
  const historyRef = useRef<SavedRound[]>(history);

  historyRef.current = history;

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  // Also re-saves normalized history on mount so any legacy playerName is immediately scrubbed
  useEffect(() => {
    saveHistory(history);
  }, [history]);

  // Keep multiple open tabs synchronized
  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    const handleStorage = (event: StorageEvent) => {
      if (event.key === SETTINGS_STORAGE_KEY) {
        setSettings(loadSettings());
      } else if (event.key === HISTORY_STORAGE_KEY) {
        const nextHistory = loadHistory();
        historyRef.current = nextHistory;
        setHistory(nextHistory);
      }
    };

    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const updateSetting = useCallback(
    <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
      setSettings((prev) =>
        normalizeSettings({
          ...prev,
          [key]: value,
        })
      );
    },
    []
  );

  const updateSettings = useCallback((partial: Partial<AppSettings>) => {
    setSettings((prev) =>
      normalizeSettings({
        ...prev,
        ...partial,
      })
    );
  }, []);

  const resetSettings = useCallback(() => {
    setSettings({ ...DEFAULT_SETTINGS });
  }, []);

  const addRound = useCallback((entry: NewSavedRound): SavedRound => {
    const nextRoundNumber = getNextRoundNumber(historyRef.current);
    const newRound: SavedRound = {
      id: generateRoundId(),
      roundNumber: nextRoundNumber,
      score: Number.isFinite(entry.score) ? Math.max(0, Math.round(entry.score)) : 0,
      tileCount: Number.isFinite(entry.tileCount)
        ? Math.max(0, Math.round(entry.tileCount))
        : entry.tilesSnapshot.length,
      doubleBlankCount: Number.isFinite(entry.doubleBlankCount)
        ? Math.max(0, Math.round(entry.doubleBlankCount))
        : 0,
      timestamp:
        typeof entry.timestamp === 'number' && Number.isFinite(entry.timestamp)
          ? entry.timestamp
          : Date.now(),
      tilesSnapshot: entry.tilesSnapshot.map((tile) => ({
        ...tile,
      })),
    };

    const nextHistory = [newRound, ...historyRef.current].sort(
      (a, b) => b.timestamp - a.timestamp
    );
    historyRef.current = nextHistory;
    setHistory(nextHistory);
    return newRound;
  }, []);

  const deleteRound = useCallback((id: string) => {
    setHistory((prev) => {
      const next = prev.filter((round) => round.id !== id);
      historyRef.current = next;
      return next;
    });
  }, []);

  const clearHistory = useCallback(() => {
    historyRef.current = [];
    setHistory([]);
  }, []);

  const exportHistoryJson = useCallback(() => {
    return JSON.stringify(
      {
        version: 2,
        exportedAt: new Date().toISOString(),
        settings,
        history,
      },
      null,
      2
    );
  }, [history, settings]);

  const totalSavedScore = useMemo(
    () => history.reduce((sum, round) => sum + round.score, 0),
    [history]
  );

  return {
    settings,
    updateSetting,
    updateSettings,
    resetSettings,
    history,
    addRound,
    deleteRound,
    clearHistory,
    exportHistoryJson,
    totalSavedScore,
  };
}
