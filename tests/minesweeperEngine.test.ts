import { describe, expect, it } from 'vitest';
import {
  calculateAuthoritativeScore,
  compareLeaderboardEntries,
  computeAdjacentCount,
  computeDifficultyTimeBonus,
  DEFAULT_SCORING_CONFIG,
  DIFFICULTY_SPECS,
  evaluateAchievements,
  executeReveal,
  generateMines,
  getNextUtcMidnightIso,
  getUtcDateKey,
  getUtcWeekKey,
  isBetterResult,
  toIndex,
} from '../shared/minesweeperEngine';

describe('Minesweeper Authoritative Engine', () => {
  it('generates exact unique mine counts within bounds for Easy, Medium, and Hard', () => {
    for (const spec of Object.values(DIFFICULTY_SPECS)) {
      const mines = generateMines(spec.rows, spec.cols, spec.mines);
      expect(mines.length).toBe(spec.mines);
      expect(new Set(mines).size).toBe(spec.mines);
      for (const m of mines) {
        expect(m).toBeGreaterThanOrEqual(0);
        expect(m).toBeLessThan(spec.rows * spec.cols);
      }
    }
  });

  it('rejects invalid mine counts equal to or exceeding board capacity', () => {
    expect(() => generateMines(9, 9, 0)).toThrow();
    expect(() => generateMines(9, 9, 81)).toThrow();
  });

  it('produces identical deterministic mine layouts for identical UTC Daily Challenge seeds', () => {
    const spec = DIFFICULTY_SPECS.medium;
    const seed = `daily-${getUtcDateKey()}:medium:secret`;
    const boardA = generateMines(spec.rows, spec.cols, spec.mines, { seed, safeRow: 8, safeCol: 8 });
    const boardB = generateMines(spec.rows, spec.cols, spec.mines, { seed, safeRow: 8, safeCol: 8 });
    expect(boardA).toEqual(boardB);
  });

  it('enforces first-click safety around opening corner, edge, and center cells across all difficulties', () => {
    for (const spec of Object.values(DIFFICULTY_SPECS)) {
      const testCells = [
        { row: 0, col: 0 },
        { row: 0, col: Math.floor(spec.cols / 2) },
        { row: Math.floor(spec.rows / 2), col: Math.floor(spec.cols / 2) },
        { row: spec.rows - 1, col: spec.cols - 1 },
      ];
      for (const { row, col } of testCells) {
        const mines = generateMines(spec.rows, spec.cols, spec.mines, { safeRow: row, safeCol: col });
        const mineSet = new Set(mines);
        expect(mineSet.has(toIndex(row, col, spec.cols))).toBe(false);
        expect(computeAdjacentCount(row, col, spec.rows, spec.cols, mineSet)).toBe(0);
      }
    }
  });

  it('computes accurate adjacent mine counts from 0 to 8', () => {
    const rows = 5;
    const cols = 5;
    const allNeighbors = new Set<number>([
      toIndex(0, 0, cols),
      toIndex(0, 1, cols),
      toIndex(0, 2, cols),
      toIndex(1, 0, cols),
      toIndex(1, 2, cols),
      toIndex(2, 0, cols),
      toIndex(2, 1, cols),
      toIndex(2, 2, cols),
    ]);
    expect(computeAdjacentCount(1, 1, rows, cols, allNeighbors)).toBe(8);
    expect(computeAdjacentCount(4, 4, rows, cols, allNeighbors)).toBe(0);
  });

  it('performs flood-fill expansion stopping at numbered borders without revealing mines or flagged cells', () => {
    const rows = 5;
    const cols = 5;
    const mineSet = new Set<number>([toIndex(4, 4, cols)]);
    const revealed = new Set<number>();
    const flagged = new Set<number>([toIndex(0, 1, cols)]);

    const res = executeReveal(rows, cols, mineSet, revealed, flagged, 0, 0);
    expect(res.hitMine).toBe(false);
    expect(res.newlyRevealed.length).toBe(23);
    expect(revealed.has(toIndex(4, 4, cols))).toBe(false);
    expect(revealed.has(toIndex(0, 1, cols))).toBe(false);

    // Unflagging and revealing remaining safe cell wins the board
    flagged.delete(toIndex(0, 1, cols));
    const winStep = executeReveal(rows, cols, mineSet, revealed, flagged, 0, 1);
    expect(winStep.hitMine).toBe(false);
    expect(winStep.won).toBe(true);
    expect(revealed.size).toBe(rows * cols - mineSet.size);
  });

  it('detects loss immediately when revealing a mine', () => {
    const rows = 4;
    const cols = 4;
    const mineSet = new Set<number>([toIndex(2, 2, cols)]);
    const revealed = new Set<number>();
    const flagged = new Set<number>();

    const res = executeReveal(rows, cols, mineSet, revealed, flagged, 2, 2);
    expect(res.hitMine).toBe(true);
    expect(res.won).toBe(false);
  });

  it('prevents revealing a flagged cell and requires all safe cells revealed to win (flags alone do not win)', () => {
    const rows = 3;
    const cols = 3;
    const mineSet = new Set<number>([toIndex(1, 1, cols)]);
    const revealed = new Set<number>();
    const flagged = new Set<number>([toIndex(1, 1, cols)]);
    const step1 = executeReveal(rows, cols, mineSet, revealed, flagged, 0, 0);
    expect(step1.won).toBe(false);
    expect(() => executeReveal(rows, cols, mineSet, revealed, flagged, 1, 1)).toThrow(
      'Cannot reveal a flagged tile'
    );
  });

  it('computes 0–100 difficulty-specific time bonus and authoritative score with flag-farming protection and zero floor', () => {
    expect(computeDifficultyTimeBonus('easy', 0, DEFAULT_SCORING_CONFIG)).toBe(100);
    expect(computeDifficultyTimeBonus('easy', 45, DEFAULT_SCORING_CONFIG)).toBe(50);
    expect(computeDifficultyTimeBonus('easy', 120, DEFAULT_SCORING_CONFIG)).toBe(0);
    expect(computeDifficultyTimeBonus('medium', 120, DEFAULT_SCORING_CONFIG)).toBe(50);
    expect(computeDifficultyTimeBonus('hard', 240, DEFAULT_SCORING_CONFIG)).toBe(50);

    const mineSet = new Set<number>([0, 1]);
    const flagged = new Set<number>([0, 1, 5]);

    const score = calculateAuthoritativeScore({
      difficulty: 'medium',
      revealedSafeCount: 10,
      mineSet,
      flaggedSet: flagged,
      incorrectFlagEvents: 2,
      won: true,
      elapsedSeconds: 120,
      scoring: DEFAULT_SCORING_CONFIG,
    });

    // 10*10 (100) + 2*100 (200) + 2*(-50) (-100) + 250 + 50 (time bonus) = 500
    expect(score.correctFlags).toBe(2);
    expect(score.timeBonus).toBe(50);
    expect(score.totalScore).toBe(500);

    // Score clamps to >= 0 even with heavy wrong-flag penalties
    const floored = calculateAuthoritativeScore({
      difficulty: 'easy',
      revealedSafeCount: 1,
      mineSet,
      flaggedSet: new Set<number>(),
      incorrectFlagEvents: 10,
      won: false,
      elapsedSeconds: 30,
      scoring: DEFAULT_SCORING_CONFIG,
    });
    expect(floored.totalScore).toBe(0);
  });

  it('enforces 3-level leaderboard tiebreaker and preserves best Daily result across unlimited retries', () => {
    const better = { score: 2500, completionTime: 85, updatedAt: '2026-05-01T10:05:00Z' };
    const slower = { score: 2500, completionTime: 92, updatedAt: '2026-05-01T10:01:00Z' };
    const laterTie = { score: 2500, completionTime: 85, updatedAt: '2026-05-01T10:06:00Z' };
    const worseScore = { score: 1900, completionTime: 40, updatedAt: '2026-05-01T10:00:00Z' };

    expect(isBetterResult(better, slower)).toBe(true);
    expect(isBetterResult(slower, better)).toBe(false);
    expect(isBetterResult(better, laterTie)).toBe(true);
    expect(isBetterResult(worseScore, better)).toBe(false);

    const entries = [
      {
        uid: 'u3',
        username: 'C',
        avatarId: 'crest-blue',
        periodId: 'all-time',
        mode: 'daily' as const,
        difficulty: 'medium' as const,
        challengeDate: '2026-05-01',
        sessionId: 's3',
        accuracy: 100,
        ...worseScore,
      },
      {
        uid: 'u2',
        username: 'B',
        avatarId: 'crest-blue',
        periodId: 'all-time',
        mode: 'daily' as const,
        difficulty: 'medium' as const,
        challengeDate: '2026-05-01',
        sessionId: 's2',
        accuracy: 100,
        ...slower,
      },
      {
        uid: 'u1',
        username: 'A',
        avatarId: 'crest-blue',
        periodId: 'all-time',
        mode: 'daily' as const,
        difficulty: 'medium' as const,
        challengeDate: '2026-05-01',
        sessionId: 's1',
        accuracy: 100,
        ...better,
      },
    ];
    entries.sort(compareLeaderboardEntries);
    expect(entries.map((e) => e.uid)).toEqual(['u1', 'u2', 'u3']);
  });

  it('computes UTC date keys, ISO week keys, and UTC midnight transitions accurately', () => {
    const beforeMidnight = new Date('2026-12-31T23:59:59.000Z');
    const afterMidnight = new Date('2027-01-01T00:00:01.000Z');
    expect(getUtcDateKey(beforeMidnight)).toBe('2026-12-31');
    expect(getUtcDateKey(afterMidnight)).toBe('2027-01-01');
    expect(getNextUtcMidnightIso(beforeMidnight)).toBe('2027-01-01T00:00:00.000Z');
    expect(getUtcWeekKey(new Date('2026-12-15T12:00:00.000Z'))).toBe('2026-W51');
  });

  it('awards all 11 achievements without duplicates', () => {
    const first = evaluateAchievements({
      existingAchievements: ['first_victory'],
      outcome: 'won',
      mode: 'daily',
      difficulty: 'hard',
      accuracy: 100,
      correctFlags: 99,
      timeBonus: 92,
      dailyStreak: 30,
      bestRank: 5,
    });

    expect(new Set(first).size).toBe(first.length);
    expect(first).toContain('first_victory');
    expect(first).toContain('perfect_flags');
    expect(first).toContain('daily_challenger');
    expect(first).toContain('seven_day_streak');
    expect(first).toContain('thirty_day_streak');
    expect(first).toContain('speed_master');
    expect(first).toContain('hard_master');
    expect(first).toContain('top_100_player');
    expect(first).toContain('top_10_player');
  });
});
