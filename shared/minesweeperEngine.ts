import crypto from 'crypto';
import type {
  Difficulty,
  DifficultySpec,
  GameMode,
  LeaderboardEntry,
  ScoringConfig,
} from '../src/types/game.ts';

export const DIFFICULTY_SPECS: Record<Difficulty, DifficultySpec> = {
  easy: { id: 'easy', label: 'Easy', rows: 9, cols: 9, mines: 10 },
  medium: { id: 'medium', label: 'Medium', rows: 16, cols: 16, mines: 40 },
  hard: { id: 'hard', label: 'Hard', rows: 16, cols: 30, mines: 99 },
};

export const DEFAULT_SCORING_CONFIG: ScoringConfig = {
  version: 'v2.0',
  correctFlagPoints: 100,
  incorrectFlagPenalty: -50,
  safeRevealPoints: 10,
  boardCompleteBonus: 250,
  timeBonusMax: 100,
  easyTargetSeconds: 90,
  mediumTargetSeconds: 240,
  hardTargetSeconds: 480,
  dailyDifficulty: 'medium',
};

export function toIndex(row: number, col: number, cols: number): number {
  return row * cols + col;
}

export function fromIndex(index: number, cols: number): { row: number; col: number } {
  return { row: Math.floor(index / cols), col: index % cols };
}

export function isInBounds(row: number, col: number, rows: number, cols: number): boolean {
  return Number.isInteger(row) && Number.isInteger(col) && row >= 0 && row < rows && col >= 0 && col < cols;
}

export function getNeighbors(row: number, col: number, rows: number, cols: number): Array<{ row: number; col: number }> {
  const neighbors: Array<{ row: number; col: number }> = [];
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const nr = row + dr;
      const nc = col + dc;
      if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) {
        neighbors.push({ row: nr, col: nc });
      }
    }
  }
  return neighbors;
}

export function createSeededRng(seedString: string): () => number {
  const digest = crypto.createHash('sha256').update(seedString).digest();
  let state = digest.readUInt32BE(0) ^ digest.readUInt32BE(4) ^ digest.readUInt32BE(8);
  if (state === 0) state = 0x6d2b79f5;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateMines(
  rows: number,
  cols: number,
  mineCount: number,
  options: { seed?: string; safeRow?: number; safeCol?: number } = {}
): number[] {
  const totalCells = rows * cols;
  if (mineCount <= 0 || mineCount >= totalCells) {
    throw new Error(`Invalid mine count ${mineCount} for ${rows}x${cols} board`);
  }

  const protectedIndices = new Set<number>();
  if (
    options.safeRow !== undefined &&
    options.safeCol !== undefined &&
    isInBounds(options.safeRow, options.safeCol, rows, cols)
  ) {
    protectedIndices.add(toIndex(options.safeRow, options.safeCol, cols));
    if (totalCells - 9 >= mineCount) {
      for (const n of getNeighbors(options.safeRow, options.safeCol, rows, cols)) {
        protectedIndices.add(toIndex(n.row, n.col, cols));
      }
    }
  }

  const candidates: number[] = [];
  for (let i = 0; i < totalCells; i++) {
    if (!protectedIndices.has(i)) {
      candidates.push(i);
    }
  }

  const rng = options.seed ? createSeededRng(options.seed) : () => crypto.randomInt(0, 1_000_000) / 1_000_000;

  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = candidates[i];
    candidates[i] = candidates[j];
    candidates[j] = tmp;
  }

  return candidates.slice(0, mineCount).sort((a, b) => a - b);
}

export function computeAdjacentCount(
  row: number,
  col: number,
  rows: number,
  cols: number,
  mineSet: Set<number>
): number {
  let count = 0;
  for (const n of getNeighbors(row, col, rows, cols)) {
    if (mineSet.has(toIndex(n.row, n.col, cols))) {
      count++;
    }
  }
  return count;
}

export interface RevealOutcome {
  hitMine: boolean;
  newlyRevealed: Array<{ row: number; col: number; adjacent: number }>;
  won: boolean;
}

export function executeReveal(
  rows: number,
  cols: number,
  mineSet: Set<number>,
  revealedSet: Set<number>,
  flaggedSet: Set<number>,
  startRow: number,
  startCol: number
): RevealOutcome {
  if (!isInBounds(startRow, startCol, rows, cols)) {
    throw new Error('Coordinates out of bounds');
  }
  const startIdx = toIndex(startRow, startCol, cols);
  if (revealedSet.has(startIdx)) {
    return { hitMine: false, newlyRevealed: [], won: false };
  }
  if (flaggedSet.has(startIdx)) {
    throw new Error('Cannot reveal a flagged tile');
  }
  if (mineSet.has(startIdx)) {
    return { hitMine: true, newlyRevealed: [], won: false };
  }

  const newlyRevealed: Array<{ row: number; col: number; adjacent: number }> = [];
  const queue: number[] = [startIdx];
  const visited = new Set<number>([startIdx]);

  while (queue.length > 0) {
    const idx = queue.shift()!;
    if (revealedSet.has(idx) || flaggedSet.has(idx) || mineSet.has(idx)) continue;

    const { row, col } = fromIndex(idx, cols);
    const adjacent = computeAdjacentCount(row, col, rows, cols, mineSet);
    revealedSet.add(idx);
    newlyRevealed.push({ row, col, adjacent });

    if (adjacent === 0) {
      for (const n of getNeighbors(row, col, rows, cols)) {
        const nIdx = toIndex(n.row, n.col, cols);
        if (!visited.has(nIdx) && !revealedSet.has(nIdx) && !flaggedSet.has(nIdx) && !mineSet.has(nIdx)) {
          visited.add(nIdx);
          queue.push(nIdx);
        }
      }
    }
  }

  const totalSafeTiles = rows * cols - mineSet.size;
  const won = revealedSet.size >= totalSafeTiles;

  return { hitMine: false, newlyRevealed, won };
}

export interface ScoreBreakdown {
  safeRevealScore: number;
  correctFlagScore: number;
  incorrectFlagPenaltyTotal: number;
  boardCompleteBonus: number;
  timeBonus: number;
  totalScore: number;
  correctFlags: number;
  incorrectFlags: number;
  accuracy: number;
}

/**
 * Difficulty-specific completion speed bonus (0..100 pts by default):
 * timeBonus = round(clamp((targetSeconds - elapsedSeconds) / targetSeconds, 0, 1) * timeBonusMax)
 */
export function computeDifficultyTimeBonus(
  difficulty: Difficulty,
  elapsedSeconds: number,
  scoring: ScoringConfig
): number {
  const target =
    difficulty === 'easy'
      ? scoring.easyTargetSeconds
      : difficulty === 'medium'
        ? scoring.mediumTargetSeconds
        : scoring.hardTargetSeconds;
  if (target <= 0) return 0;
  const ratio = Math.max(0, Math.min(1, (target - Math.max(0, elapsedSeconds)) / target));
  return Math.round(ratio * scoring.timeBonusMax);
}

/**
 * Authoritative deterministic score calculation:
 * FINAL SCORE = (100 * Correct Flags) - (50 * Incorrect Flags) + (10 * Safe Cells) + 250 Completion + 0..100 Time Bonus
 */
export function calculateAuthoritativeScore(params: {
  difficulty?: Difficulty;
  revealedSafeCount: number;
  mineSet: Set<number>;
  flaggedSet: Set<number>;
  incorrectFlagEvents: number;
  won: boolean;
  elapsedSeconds: number;
  scoring: ScoringConfig;
}): ScoreBreakdown {
  let correctFlags = 0;
  let currentlyIncorrectFlags = 0;

  for (const idx of params.flaggedSet) {
    if (params.mineSet.has(idx)) {
      correctFlags++;
    } else {
      currentlyIncorrectFlags++;
    }
  }

  const effectiveIncorrectEvents = Math.max(currentlyIncorrectFlags, params.incorrectFlagEvents);
  const safeRevealScore = params.revealedSafeCount * params.scoring.safeRevealPoints;
  const correctFlagScore = correctFlags * params.scoring.correctFlagPoints;
  const incorrectFlagPenaltyTotal = effectiveIncorrectEvents * params.scoring.incorrectFlagPenalty;
  const boardCompleteBonus = params.won ? params.scoring.boardCompleteBonus : 0;

  const inferredDiff: Difficulty =
    params.difficulty ||
    (params.mineSet.size <= 10 ? 'easy' : params.mineSet.size <= 40 ? 'medium' : 'hard');
  const timeBonus = params.won
    ? computeDifficultyTimeBonus(inferredDiff, params.elapsedSeconds, params.scoring)
    : 0;

  const rawTotal =
    safeRevealScore +
    correctFlagScore +
    incorrectFlagPenaltyTotal +
    boardCompleteBonus +
    timeBonus;

  const totalScore = Math.max(0, rawTotal);

  const totalFlagPlacements = correctFlags + effectiveIncorrectEvents;
  const accuracy =
    totalFlagPlacements > 0
      ? Math.round((correctFlags / totalFlagPlacements) * 1000) / 10
      : params.won
        ? 100
        : 0;

  return {
    safeRevealScore,
    correctFlagScore,
    incorrectFlagPenaltyTotal,
    boardCompleteBonus,
    timeBonus,
    totalScore,
    correctFlags,
    incorrectFlags: currentlyIncorrectFlags,
    accuracy,
  };
}

/**
 * 3-Level Ranking Comparator:
 * 1) Highest Score DESC
 * 2) Fastest Completion Time ASC
 * 3) Earliest Valid Completion Timestamp ASC
 */
export function compareLeaderboardEntries(a: LeaderboardEntry, b: LeaderboardEntry): number {
  if (b.score !== a.score) return b.score - a.score;
  if (a.completionTime !== b.completionTime) return a.completionTime - b.completionTime;
  return new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime();
}

export function isBetterResult(
  candidate: { score: number; completionTime: number; updatedAt: string },
  existing: { score: number; completionTime: number; updatedAt: string }
): boolean {
  if (candidate.score !== existing.score) return candidate.score > existing.score;
  if (candidate.completionTime !== existing.completionTime) {
    return candidate.completionTime < existing.completionTime;
  }
  return new Date(candidate.updatedAt).getTime() < new Date(existing.updatedAt).getTime();
}

export function evaluateAchievements(params: {
  existingAchievements: string[];
  outcome: 'won' | 'lost';
  mode: GameMode;
  difficulty: Difficulty;
  accuracy: number;
  correctFlags: number;
  timeBonus: number;
  dailyStreak: number;
  bestRank?: number | null;
}): string[] {
  const earned = new Set(params.existingAchievements);
  if (params.outcome === 'won') {
    earned.add('first_victory');
    if (params.mode === 'daily') earned.add('daily_challenger');
    if (params.accuracy === 100 && params.correctFlags > 0) earned.add('perfect_flags');
    if (params.timeBonus >= 80) earned.add('speed_master');
    if (params.difficulty === 'easy') earned.add('easy_expert');
    if (params.difficulty === 'medium') earned.add('medium_master');
    if (params.difficulty === 'hard') earned.add('hard_master');
  }
  if (params.dailyStreak >= 7) earned.add('seven_day_streak');
  if (params.dailyStreak >= 30) earned.add('thirty_day_streak');
  if (params.bestRank && params.bestRank <= 100) earned.add('top_100_player');
  if (params.bestRank && params.bestRank <= 10) earned.add('top_10_player');
  return Array.from(earned);
}

export function getUtcDateKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function getUtcWeekKey(date: Date = new Date()): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function getNextUtcMidnightIso(date: Date = new Date()): string {
  const next = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1, 0, 0, 0, 0));
  return next.toISOString();
}
