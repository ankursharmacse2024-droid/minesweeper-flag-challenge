export type Difficulty = 'easy' | 'medium' | 'hard';
export type GameMode = 'daily' | 'classic' | 'practice';
export type SessionStatus = 'active' | 'won' | 'lost' | 'abandoned';
export type LeaderboardPeriod = 'daily' | 'weekly' | 'all-time';

export interface DifficultySpec {
  id: Difficulty;
  label: string;
  rows: number;
  cols: number;
  mines: number;
}

export interface ScoringConfig {
  version: string;
  correctFlagPoints: number;
  incorrectFlagPenalty: number;
  safeRevealPoints: number;
  boardCompleteBonus: number;
  timeBonusMax: number;
  easyTargetSeconds: number;
  mediumTargetSeconds: number;
  hardTargetSeconds: number;
  dailyDifficulty: Difficulty;
  updatedBy?: string;
  updatedAt?: string;
}

export interface DailyPlayerResult {
  uid: string;
  date: string;
  bestScore: number;
  bestCompletionTime: number;
  bestSessionId: string;
  attemptsCount: number;
  updatedAt: string;
}

export interface PublicDailyChallenge {
  challengeId: string;
  dateUtc: string;
  difficulty: Difficulty;
  rows: number;
  cols: number;
  mines: number;
  safeStartCell: { row: number; col: number };
  status: 'active' | 'archived';
  scoringVersion: string;
  nextResetUtc: string;
  playerDailyResult?: DailyPlayerResult | null;
  attemptsCount?: number;
  previousAttempts?: Array<{
    sessionId: string;
    attemptNumber: number;
    status: SessionStatus;
    score: number;
    elapsedSeconds: number;
    correctFlags: number;
    incorrectFlags: number;
    completedAt: string | null;
  }>;
}

export interface GameSessionClientView {
  sessionId: string;
  uid: string;
  mode: GameMode;
  challengeId: string;
  difficulty: Difficulty;
  attemptNumber: number;
  rows: number;
  cols: number;
  mines: number;
  status: SessionStatus;
  score: number;
  elapsedSeconds: number;
  correctFlags: number;
  incorrectFlags: number;
  flaggedCount: number;
  revealedCount: number;
  totalSafeTiles: number;
  scoringVersion: string;
  serverSignature: string;
  flaggedForReview: boolean;
  startedAt: string;
  updatedAt: string;
  safeStartCell?: { row: number; col: number } | null;
  revealedCells: Array<{ row: number; col: number; adjacent: number }>;
  flaggedCells: Array<{ row: number; col: number }>;
  mineLocations?: Array<{ row: number; col: number }>;
  explodedCell?: { row: number; col: number } | null;
  timeBonusAwarded?: number;
  accuracy?: number;
  newlyAwardedAchievements?: string[];
}

export interface UserProfile {
  uid: string;
  username: string;
  avatarId: string;
  role: 'player';
  roleDisplay?: 'Player' | 'Administrator';
  disabled: boolean;
  totalGames: number;
  completedGames: number;
  totalWins: number;
  totalPoints: number;
  bestScore: number;
  accuracy: number;
  dailyStreak: number;
  achievements: string[];
  createdAt: string;
  updatedAt: string;
}

export interface LeaderboardEntry {
  uid: string;
  username: string;
  avatarId: string;
  periodId: string;
  mode: 'daily' | 'classic';
  difficulty: Difficulty;
  challengeDate: string;
  score: number;
  completionTime: number;
  accuracy: number;
  sessionId: string;
  updatedAt: string;
  rank?: number;
}

export interface GameHistoryRecord {
  sessionId: string;
  uid: string;
  mode: GameMode;
  challengeId: string;
  difficulty: Difficulty;
  attemptNumber: number;
  score: number;
  completionTime: number;
  result: 'won' | 'lost';
  correctFlags: number;
  incorrectFlags: number;
  revealedCount: number;
  scoringVersion: string;
  createdAt: string;
}
