import 'dotenv/config';
import crypto from 'crypto';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import {
  calculateAuthoritativeScore,
  compareLeaderboardEntries,
  computeAdjacentCount,
  DEFAULT_SCORING_CONFIG,
  DIFFICULTY_SPECS,
  evaluateAchievements,
  executeReveal,
  fromIndex,
  generateMines,
  getNextUtcMidnightIso,
  getUtcDateKey,
  getUtcWeekKey,
  isBetterResult,
  isInBounds,
  toIndex,
} from './shared/minesweeperEngine.ts';
import type {
  DailyPlayerResult,
  Difficulty,
  GameHistoryRecord,
  GameMode,
  GameSessionClientView,
  LeaderboardEntry,
  PublicDailyChallenge,
  ScoringConfig,
  SessionStatus,
} from './src/types/game.ts';

const PORT = 3000;
const ROOT_DIR = process.cwd();
const DATA_DIR = path.resolve(ROOT_DIR, '.data');
const STATE_FILE = path.resolve(DATA_DIR, 'minesweeper-state.json');
const BOOTSTRAP_ADMIN_EMAIL = 'technoman100769@gmail.com';
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');
const RECEIPT_SECRET = process.env.GAME_RECEIPT_SECRET || EPHEMERAL_SECRET;
const DAILY_SEED_SALT = process.env.DAILY_BOARD_SALT || 'minesweeper-flag-challenge-utc-v2';

const firebaseConfigPath = path.resolve(ROOT_DIR, 'firebase-applet-config.json');
const firebaseConfig = fs.existsSync(firebaseConfigPath)
  ? JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8'))
  : { projectId: '' };

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId || undefined });
const adminAuth = getAuth(adminApp);

interface ServerDailyChallenge {
  challengeId: string;
  dateUtc: string;
  difficulty: Difficulty;
  rows: number;
  cols: number;
  mines: number;
  minePositions: number[]; // Private! Never exposed to clients
  safeStartCell: { row: number; col: number };
  status: 'active' | 'archived';
  scoringVersion: string;
  createdAt: string;
  updatedAt: string;
}

interface ServerGameSession {
  sessionId: string;
  uid: string;
  username: string;
  avatarId: string;
  mode: GameMode;
  challengeId: string;
  difficulty: Difficulty;
  attemptNumber: number;
  rows: number;
  cols: number;
  mines: number;
  minePositions: number[];
  boardGenerated: boolean;
  safeStartCell: { row: number; col: number } | null;
  revealedIndices: number[];
  flaggedIndices: number[];
  incorrectFlagEvents: number;
  status: SessionStatus;
  score: number;
  elapsedSeconds: number;
  paused: boolean;
  pauseStartedMs: number | null;
  totalPausedMs: number;
  startedAtMs: number;
  startedAt: string;
  updatedAt: string;
  completedAt: string | null;
  explodedCell: { row: number; col: number } | null;
  scoringConfigSnapshot: ScoringConfig;
  serverSignature: string;
  flaggedForReview: boolean;
  reviewNote?: string;
  newlyAwardedAchievements?: string[];
  processedActions?: Record<string, unknown>;
}

interface ServerUserSummary {
  uid: string;
  username: string;
  avatarId: string;
  email: string;
  roleDisplay: 'Player' | 'Administrator';
  disabled: boolean;
  totalGames: number;
  completedGames: number;
  totalWins: number;
  totalPoints: number;
  bestScore: number;
  accuracy: number;
  dailyStreak: number;
  lastDailyWinDate?: string;
  achievements: string[];
  lastActiveAt: string;
  createdAt: string;
}

interface AdminAuditEntry {
  id: string;
  adminUid: string;
  adminEmail: string;
  action: string;
  target: string;
  timestamp: string;
}

interface ServerState {
  scoringConfig: ScoringConfig;
  dailyChallenges: Record<string, ServerDailyChallenge>;
  dailyPlayerResults: Record<string, DailyPlayerResult>;
  sessions: Record<string, ServerGameSession>;
  leaderboards: Record<string, Record<string, LeaderboardEntry>>;
  history: Record<string, GameHistoryRecord[]>;
  users: Record<string, ServerUserSummary>;
  adminUids: string[];
  auditLog: AdminAuditEntry[];
}

export interface CreateApiAppOptions {
  stateFilePath?: string;
  verifyIdToken?: (token: string) => Promise<DecodedIdToken>;
  nowFn?: () => number;
}

function createInitialState(nowIso: string = new Date().toISOString()): ServerState {
  return {
    scoringConfig: { ...DEFAULT_SCORING_CONFIG, updatedAt: nowIso, updatedBy: 'system' },
    dailyChallenges: {},
    dailyPlayerResults: {},
    sessions: {},
    leaderboards: {},
    history: {},
    users: {},
    adminUids: [],
    auditLog: [],
  };
}

function loadStateFromFile(stateFilePath: string, nowIso: string): ServerState {
  try {
    const dir = path.dirname(stateFilePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (fs.existsSync(stateFilePath)) {
      const raw = fs.readFileSync(stateFilePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<ServerState>;
      const rawCfg = (parsed.scoringConfig || {}) as Partial<ScoringConfig> & Record<string, unknown>;
      const cleanConfig: ScoringConfig = {
        version: rawCfg.version && rawCfg.version !== 'v1.0' ? String(rawCfg.version) : DEFAULT_SCORING_CONFIG.version,
        correctFlagPoints: typeof rawCfg.correctFlagPoints === 'number' ? rawCfg.correctFlagPoints : DEFAULT_SCORING_CONFIG.correctFlagPoints,
        incorrectFlagPenalty: typeof rawCfg.incorrectFlagPenalty === 'number' ? rawCfg.incorrectFlagPenalty : DEFAULT_SCORING_CONFIG.incorrectFlagPenalty,
        safeRevealPoints: typeof rawCfg.safeRevealPoints === 'number' ? rawCfg.safeRevealPoints : DEFAULT_SCORING_CONFIG.safeRevealPoints,
        boardCompleteBonus: typeof rawCfg.boardCompleteBonus === 'number' ? rawCfg.boardCompleteBonus : DEFAULT_SCORING_CONFIG.boardCompleteBonus,
        timeBonusMax: typeof rawCfg.timeBonusMax === 'number' ? rawCfg.timeBonusMax : DEFAULT_SCORING_CONFIG.timeBonusMax,
        easyTargetSeconds: typeof rawCfg.easyTargetSeconds === 'number' ? rawCfg.easyTargetSeconds : DEFAULT_SCORING_CONFIG.easyTargetSeconds,
        mediumTargetSeconds: typeof rawCfg.mediumTargetSeconds === 'number' ? rawCfg.mediumTargetSeconds : DEFAULT_SCORING_CONFIG.mediumTargetSeconds,
        hardTargetSeconds: typeof rawCfg.hardTargetSeconds === 'number' ? rawCfg.hardTargetSeconds : DEFAULT_SCORING_CONFIG.hardTargetSeconds,
        dailyDifficulty:
          rawCfg.dailyDifficulty && ['easy', 'medium', 'hard'].includes(rawCfg.dailyDifficulty)
            ? rawCfg.dailyDifficulty
            : DEFAULT_SCORING_CONFIG.dailyDifficulty,
        updatedBy: typeof rawCfg.updatedBy === 'string' ? rawCfg.updatedBy : 'system',
        updatedAt: typeof rawCfg.updatedAt === 'string' ? rawCfg.updatedAt : nowIso,
      };
      return {
        ...createInitialState(nowIso),
        ...parsed,
        scoringConfig: cleanConfig,
      };
    }
  } catch (err) {
    console.error('Failed to load server state, initializing clean state:', err);
  }
  return createInitialState(nowIso);
}

export function createApiApp(options: CreateApiAppOptions = {}) {
  const stateFilePath = options.stateFilePath ?? STATE_FILE;
  const verifyToken = options.verifyIdToken ?? ((token: string) => adminAuth.verifyIdToken(token));
  const nowFn = options.nowFn ?? (() => Date.now());
  const nowDate = () => new Date(nowFn());

  let state: ServerState = loadStateFromFile(stateFilePath, nowDate().toISOString());

  function persistState() {
    try {
      const dir = path.dirname(stateFilePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const tmpFile = `${stateFilePath}.tmp`;
      fs.writeFileSync(tmpFile, JSON.stringify(state), 'utf-8');
      fs.renameSync(tmpFile, stateFilePath);
    } catch (err) {
      console.error('Failed to persist server state:', err);
    }
  }

  function signReceipt(payload: Record<string, unknown>): string {
    return crypto.createHmac('sha256', RECEIPT_SECRET).update(JSON.stringify(payload)).digest('hex');
  }

  function isUserAdmin(decoded: DecodedIdToken): boolean {
    if (decoded.admin === true) return true;
    if (decoded.email === BOOTSTRAP_ADMIN_EMAIL && decoded.email_verified === true) return true;
    return state.adminUids.includes(decoded.uid);
  }

  function recordAudit(decoded: DecodedIdToken, action: string, target: string) {
    state.auditLog.unshift({
      id: `aud_${crypto.randomBytes(6).toString('hex')}`,
      adminUid: decoded.uid,
      adminEmail: typeof decoded.email === 'string' ? decoded.email : decoded.uid,
      action,
      target,
      timestamp: nowDate().toISOString(),
    });
    state.auditLog = state.auditLog.slice(0, 100);
  }

  function ensureDailyChallenge(dateUtc: string = getUtcDateKey(nowDate())): ServerDailyChallenge {
    const challengeId = `daily-${dateUtc}`;
    const existing = state.dailyChallenges[challengeId];
    if (existing) return existing;

    const difficulty = state.scoringConfig.dailyDifficulty || 'medium';
    const spec = DIFFICULTY_SPECS[difficulty];
    const safeStartCell = {
      row: Math.floor(spec.rows / 2),
      col: Math.floor(spec.cols / 2),
    };
    const minePositions = generateMines(spec.rows, spec.cols, spec.mines, {
      seed: `${challengeId}:${difficulty}:${DAILY_SEED_SALT}`,
      safeRow: safeStartCell.row,
      safeCol: safeStartCell.col,
    });

    const now = nowDate().toISOString();
    const created: ServerDailyChallenge = {
      challengeId,
      dateUtc,
      difficulty,
      rows: spec.rows,
      cols: spec.cols,
      mines: spec.mines,
      minePositions,
      safeStartCell,
      status: 'active',
      scoringVersion: state.scoringConfig.version,
      createdAt: now,
      updatedAt: now,
    };
    state.dailyChallenges[challengeId] = created;
    persistState();
    return created;
  }

function toPublicDailyChallenge(dc: ServerDailyChallenge, uid?: string): PublicDailyChallenge {
  let playerDailyResult: DailyPlayerResult | null = null;
  let attemptsCount = 0;
  let previousAttempts: PublicDailyChallenge['previousAttempts'] = [];

  if (uid) {
    const resultKey = `${dc.dateUtc}_${uid}`;
    playerDailyResult = state.dailyPlayerResults[resultKey] || null;
    const userDailySessions = Object.values(state.sessions)
      .filter((s) => s.uid === uid && s.mode === 'daily' && s.challengeId === dc.challengeId)
      .sort((a, b) => b.attemptNumber - a.attemptNumber);

    attemptsCount = Math.max(playerDailyResult?.attemptsCount ?? 0, userDailySessions.length);
    previousAttempts = userDailySessions.slice(0, 20).map((s) => ({
      sessionId: s.sessionId,
      attemptNumber: s.attemptNumber,
      status: s.status,
      score: s.score,
      elapsedSeconds: s.elapsedSeconds,
      correctFlags: s.flaggedIndices.filter((idx) => s.minePositions.includes(idx)).length,
      incorrectFlags: s.incorrectFlagEvents,
      completedAt: s.completedAt,
    }));
  }

    return {
      challengeId: dc.challengeId,
      dateUtc: dc.dateUtc,
      difficulty: dc.difficulty,
      rows: dc.rows,
      cols: dc.cols,
      mines: dc.mines,
      safeStartCell: dc.safeStartCell,
      status: dc.status,
      scoringVersion: dc.scoringVersion,
      nextResetUtc: getNextUtcMidnightIso(nowDate()),
      playerDailyResult,
      attemptsCount,
      previousAttempts,
    };
  }

  function getEffectiveElapsedSeconds(session: ServerGameSession): number {
    if (session.status !== 'active') return session.elapsedSeconds;
    const nowMs = nowFn();
    const activePauseMs = session.paused && session.pauseStartedMs ? nowMs - session.pauseStartedMs : 0;
    const elapsedMs = Math.max(0, nowMs - session.startedAtMs - session.totalPausedMs - activePauseMs);
    return Math.min(86400, Math.floor(elapsedMs / 1000));
  }

function buildClientSessionView(session: ServerGameSession, includeMines = false): GameSessionClientView {
  const mineSet = new Set(session.minePositions);
  const revealedCells = session.revealedIndices.map((idx) => {
    const { row, col } = fromIndex(idx, session.cols);
    const adjacent = session.boardGenerated
      ? computeAdjacentCount(row, col, session.rows, session.cols, mineSet)
      : 0;
    return { row, col, adjacent };
  });

  const flaggedCells = session.flaggedIndices.map((idx) => fromIndex(idx, session.cols));
  const flaggedSet = new Set(session.flaggedIndices);
  const elapsed = getEffectiveElapsedSeconds(session);
  const breakdown = calculateAuthoritativeScore({
    difficulty: session.difficulty,
    revealedSafeCount: session.revealedIndices.length,
    mineSet,
    flaggedSet,
    incorrectFlagEvents: session.incorrectFlagEvents,
    won: session.status === 'won',
    elapsedSeconds: elapsed,
    scoring: session.scoringConfigSnapshot,
  });

  const view: GameSessionClientView = {
    sessionId: session.sessionId,
    uid: session.uid,
    mode: session.mode,
    challengeId: session.challengeId,
    difficulty: session.difficulty,
    attemptNumber: session.attemptNumber,
    rows: session.rows,
    cols: session.cols,
    mines: session.mines,
    status: session.status,
    score: session.status === 'active' ? breakdown.totalScore : session.score,
    elapsedSeconds: elapsed,
    correctFlags: breakdown.correctFlags,
    incorrectFlags: breakdown.incorrectFlags,
    flaggedCount: session.flaggedIndices.length,
    revealedCount: session.revealedIndices.length,
    totalSafeTiles: session.rows * session.cols - session.mines,
    scoringVersion: session.scoringConfigSnapshot.version,
    serverSignature: session.serverSignature,
    flaggedForReview: session.flaggedForReview,
    startedAt: session.startedAt,
    updatedAt: session.updatedAt,
    safeStartCell: session.safeStartCell,
    revealedCells,
    flaggedCells,
    timeBonusAwarded: session.status === 'won' ? breakdown.timeBonus : 0,
    accuracy: breakdown.accuracy,
    newlyAwardedAchievements: session.newlyAwardedAchievements || [],
  };

  if (includeMines && (session.status === 'won' || session.status === 'lost')) {
    view.mineLocations = session.minePositions.map((idx) => fromIndex(idx, session.cols));
    view.explodedCell = session.explodedCell;
  }

  return view;
}

function getSortedLeaderboard(periodId: string, difficultyFilter?: string): LeaderboardEntry[] {
  const map = state.leaderboards[periodId] || {};
  let entries = Object.values(map);
  if (difficultyFilter && difficultyFilter !== 'all') {
    entries = entries.filter((e) => e.difficulty === difficultyFilter);
  }
  entries.sort(compareLeaderboardEntries);
  return entries.map((entry, idx) => ({ ...entry, rank: idx + 1 }));
}

  function finalizeSessionRecord(session: ServerGameSession, outcome: 'won' | 'lost' | 'abandoned') {
    const mineSet = new Set(session.minePositions);
    const flaggedSet = new Set(session.flaggedIndices);
    const elapsed = getEffectiveElapsedSeconds(session);

    if (session.paused && session.pauseStartedMs) {
      session.totalPausedMs += nowFn() - session.pauseStartedMs;
      session.paused = false;
      session.pauseStartedMs = null;
    }

    const breakdown = calculateAuthoritativeScore({
      difficulty: session.difficulty,
      revealedSafeCount: session.revealedIndices.length,
      mineSet,
      flaggedSet,
      incorrectFlagEvents: session.incorrectFlagEvents,
      won: outcome === 'won',
      elapsedSeconds: elapsed,
      scoring: session.scoringConfigSnapshot,
    });

    const minPlausibleSeconds = session.difficulty === 'hard' ? 15 : session.difficulty === 'medium' ? 6 : 2;
    const suspiciousSpeed = outcome === 'won' && elapsed < minPlausibleSeconds;

    session.status = outcome;
    session.elapsedSeconds = elapsed;
    session.score = breakdown.totalScore;
    session.flaggedForReview = suspiciousSpeed;
    if (suspiciousSpeed) {
      session.reviewNote = `Rapid completion (${elapsed}s) on ${session.difficulty}`;
    }
    const now = nowDate().toISOString();
    session.completedAt = now;
    session.updatedAt = now;
    session.serverSignature = signReceipt({
      sessionId: session.sessionId,
      uid: session.uid,
      mode: session.mode,
      difficulty: session.difficulty,
      attemptNumber: session.attemptNumber,
      status: outcome,
      score: session.score,
      elapsedSeconds: elapsed,
      correctFlags: breakdown.correctFlags,
      incorrectFlags: breakdown.incorrectFlags,
      revealedCount: session.revealedIndices.length,
    });

    if (outcome === 'abandoned') {
      persistState();
      return;
    }

    const userSummary = state.users[session.uid];
    const dateKey = getUtcDateKey(nowDate());

    // Update Daily Player Result (Unlimited attempts, preserve BEST result)
    if (session.mode === 'daily') {
      const dcDate = session.challengeId.startsWith('daily-')
        ? session.challengeId.slice('daily-'.length)
        : dateKey;
      const resultKey = `${dcDate}_${session.uid}`;
      const existingResult = state.dailyPlayerResults[resultKey];
      const nextAttempts = Math.max((existingResult?.attemptsCount ?? 0) + 1, session.attemptNumber);

    if (!existingResult) {
      state.dailyPlayerResults[resultKey] = {
        uid: session.uid,
        date: dcDate,
        bestScore: outcome === 'won' && !session.flaggedForReview ? session.score : 0,
        bestCompletionTime: outcome === 'won' ? elapsed : 86400,
        bestSessionId: session.sessionId,
        attemptsCount: nextAttempts,
        updatedAt: now,
      };
    } else {
      existingResult.attemptsCount = nextAttempts;
      if (
        outcome === 'won' &&
        !session.flaggedForReview &&
        isBetterResult(
          { score: session.score, completionTime: elapsed, updatedAt: now },
          {
            score: existingResult.bestScore,
            completionTime: existingResult.bestCompletionTime,
            updatedAt: existingResult.updatedAt,
          }
        )
      ) {
        existingResult.bestScore = session.score;
        existingResult.bestCompletionTime = elapsed;
        existingResult.bestSessionId = session.sessionId;
        existingResult.updatedAt = now;
      }
    }
  }

  // Record immutable match history
  if (!state.history[session.uid]) state.history[session.uid] = [];
  const historyItem: GameHistoryRecord = {
    sessionId: session.sessionId,
    uid: session.uid,
    mode: session.mode,
    challengeId: session.challengeId,
    difficulty: session.difficulty,
    attemptNumber: session.attemptNumber,
    score: session.score,
    completionTime: elapsed,
    result: outcome,
    correctFlags: breakdown.correctFlags,
    incorrectFlags: breakdown.incorrectFlags,
    revealedCount: session.revealedIndices.length,
    scoringVersion: session.scoringConfigSnapshot.version,
    createdAt: now,
  };
  state.history[session.uid].unshift(historyItem);
  state.history[session.uid] = state.history[session.uid].slice(0, 200);

    // Update leaderboards transactionally (Practice never submits; Classic never overwrites Daily)
    if (outcome === 'won' && (session.mode === 'daily' || session.mode === 'classic') && !session.flaggedForReview) {
      const weekKey = getUtcWeekKey(nowDate());
      const challengeDate =
        session.mode === 'daily' && session.challengeId.startsWith('daily-')
          ? session.challengeId.slice('daily-'.length)
          : dateKey;
      const periodIds =
        session.mode === 'daily'
          ? [`daily-${challengeDate}`, `weekly-${weekKey}`, 'all-time']
          : [`weekly-${weekKey}`, 'all-time'];

      for (const periodId of periodIds) {
        if (!state.leaderboards[periodId]) state.leaderboards[periodId] = {};
        const prev = state.leaderboards[periodId][session.uid];
        const candidate = { score: session.score, completionTime: elapsed, updatedAt: now };
        if (!prev || isBetterResult(candidate, prev)) {
          state.leaderboards[periodId][session.uid] = {
            uid: session.uid,
            username: session.username,
            avatarId: session.avatarId,
            periodId,
            mode: session.mode,
            difficulty: session.difficulty,
            challengeDate,
            score: session.score,
            completionTime: elapsed,
            accuracy: breakdown.accuracy,
            sessionId: session.sessionId,
            updatedAt: now,
          };
        }
      }
    }

    // Update user career stats & evaluate achievements
    if (userSummary) {
      userSummary.completedGames += 1;
      if (outcome === 'won') userSummary.totalWins += 1;
      userSummary.totalPoints += session.score;
      if (session.score > userSummary.bestScore) userSummary.bestScore = session.score;

      const prevWeight = Math.max(0, userSummary.completedGames - 1);
      userSummary.accuracy =
        Math.round(((userSummary.accuracy * prevWeight + breakdown.accuracy) / userSummary.completedGames) * 10) / 10;

      if (session.mode === 'daily' && outcome === 'won') {
        if (userSummary.lastDailyWinDate !== dateKey) {
          const yesterday = new Date(nowFn() - 86400000).toISOString().slice(0, 10);
          userSummary.dailyStreak = userSummary.lastDailyWinDate === yesterday ? userSummary.dailyStreak + 1 : 1;
          userSummary.lastDailyWinDate = dateKey;
        }
      }

      const allTimeRanked = getSortedLeaderboard('all-time');
      const myRank = allTimeRanked.find((e) => e.uid === session.uid)?.rank ?? null;

      const prevAch = new Set(userSummary.achievements);
      const updatedAch = evaluateAchievements({
        existingAchievements: userSummary.achievements,
        outcome,
        mode: session.mode,
        difficulty: session.difficulty,
        accuracy: breakdown.accuracy,
        correctFlags: breakdown.correctFlags,
        timeBonus: breakdown.timeBonus,
        dailyStreak: userSummary.dailyStreak,
        bestRank: myRank,
      });
      session.newlyAwardedAchievements = updatedAch.filter((a) => !prevAch.has(a));
      userSummary.achievements = updatedAch;
      userSummary.lastActiveAt = now;
    }

    persistState();
  }

  const rateBuckets = new Map<string, { actions: number[]; starts: number[] }>();

  function checkRateLimit(uid: string, type: 'action' | 'start'): boolean {
    const now = nowFn();
    let bucket = rateBuckets.get(uid);
    if (!bucket) {
      bucket = { actions: [], starts: [] };
      rateBuckets.set(uid, bucket);
    }
    bucket.actions = bucket.actions.filter((t) => now - t < 10_000);
    bucket.starts = bucket.starts.filter((t) => now - t < 60_000);

    if (type === 'start') {
      if (bucket.starts.length >= 25) return false;
      bucket.starts.push(now);
    } else {
      if (bucket.actions.length >= 300) return false;
      bucket.actions.push(now);
    }
    return true;
  }

  interface AuthedRequest extends Request {
    user?: DecodedIdToken;
  }

  async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const token = header.slice('Bearer '.length).trim();
    if (!token) {
      res.status(401).json({ error: 'Invalid authentication token' });
      return;
    }
    try {
      const decoded = await verifyToken(token);
      req.user = decoded;

      const now = nowDate().toISOString();
      const adminFlag = isUserAdmin(decoded);
      const existingUser = state.users[decoded.uid];
      if (!existingUser) {
        const displayName =
          (typeof decoded.name === 'string' && decoded.name.trim()) ||
          (typeof decoded.email === 'string' ? decoded.email.split('@')[0] : 'Player');
        state.users[decoded.uid] = {
          uid: decoded.uid,
          username: displayName.slice(0, 32),
          avatarId: 'crest-blue',
          email: typeof decoded.email === 'string' ? decoded.email : '',
          roleDisplay: adminFlag ? 'Administrator' : 'Player',
          disabled: false,
          totalGames: 0,
          completedGames: 0,
          totalWins: 0,
          totalPoints: 0,
          bestScore: 0,
          accuracy: 0,
          dailyStreak: 0,
          achievements: [],
          lastActiveAt: now,
          createdAt: now,
        };
        persistState();
      } else {
        existingUser.lastActiveAt = now;
        existingUser.roleDisplay = adminFlag ? 'Administrator' : 'Player';
      }

      if (state.users[decoded.uid]?.disabled) {
        res.status(403).json({ error: 'Account has been disabled by an administrator.' });
        return;
      }
      next();
    } catch (err) {
      console.error('Token verification failed:', err);
      res.status(401).json({ error: 'Invalid or expired Firebase ID token' });
    }
  }

  function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
    if (!req.user || !isUserAdmin(req.user)) {
      res.status(403).json({ error: 'Administrator privileges required' });
      return;
    }
    next();
  }

  const app = express();
  app.use(express.json({ limit: '64kb' }));

  ensureDailyChallenge();

  // Public overview for Landing Page
  app.get('/api/public-overview', (_req, res) => {
    const dc = ensureDailyChallenge();
    const allTime = getSortedLeaderboard('all-time').slice(0, 5);
    const daily = getSortedLeaderboard(`daily-${getUtcDateKey(nowDate())}`).slice(0, 5);
    res.json({
      dailyChallenge: toPublicDailyChallenge(dc),
      topAllTime: allTime,
      topDaily: daily,
      scoringConfig: state.scoringConfig,
      totalPlayers: Object.keys(state.users).length,
      totalCompletedGames: Object.values(state.sessions).filter(
        (s) => s.status === 'won' || s.status === 'lost'
      ).length,
    });
  });

  // 1. createDailyChallenge (Admin only)
  app.post('/api/fn/createDailyChallenge', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { dateUtc, difficulty } = req.body as { dateUtc?: string; difficulty?: Difficulty };
    const targetDate = dateUtc && /^\d{4}-\d{2}-\d{2}$/.test(dateUtc) ? dateUtc : getUtcDateKey(nowDate());
    const targetDiff: Difficulty =
      difficulty && ['easy', 'medium', 'hard'].includes(difficulty)
        ? difficulty
        : state.scoringConfig.dailyDifficulty;

    const challengeId = `daily-${targetDate}`;
    const spec = DIFFICULTY_SPECS[targetDiff];
    const safeStartCell = { row: Math.floor(spec.rows / 2), col: Math.floor(spec.cols / 2) };
    const nonce = nowFn().toString(36);
    const minePositions = generateMines(spec.rows, spec.cols, spec.mines, {
      seed: `${challengeId}:${targetDiff}:${DAILY_SEED_SALT}:${nonce}`,
      safeRow: safeStartCell.row,
      safeCol: safeStartCell.col,
    });
    const now = nowDate().toISOString();
    state.dailyChallenges[challengeId] = {
      challengeId,
      dateUtc: targetDate,
      difficulty: targetDiff,
      rows: spec.rows,
      cols: spec.cols,
      mines: spec.mines,
      minePositions,
      safeStartCell,
      status: 'active',
      scoringVersion: state.scoringConfig.version,
      createdAt: state.dailyChallenges[challengeId]?.createdAt || now,
      updatedAt: now,
    };
    recordAudit(req.user!, 'createDailyChallenge', `${challengeId} (${targetDiff})`);
    persistState();
    res.json({ dailyChallenge: toPublicDailyChallenge(state.dailyChallenges[challengeId], req.user?.uid) });
  });

  // 2. getDailyChallenge
  app.get('/api/fn/getDailyChallenge', requireAuth, (req: AuthedRequest, res) => {
    const dc = ensureDailyChallenge();
    res.json({
      dailyChallenge: toPublicDailyChallenge(dc, req.user?.uid),
      scoringConfig: state.scoringConfig,
    });
  });

  // Sync user profile display name / avatar
  app.post('/api/fn/syncProfile', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.uid;
    const { username, avatarId } = req.body as { username?: string; avatarId?: string };
    const user = state.users[uid];
    if (user) {
      if (typeof username === 'string' && username.trim().length >= 2 && username.trim().length <= 32) {
        user.username = username.trim();
      }
      if (typeof avatarId === 'string' && /^[a-zA-Z0-9_-]{1,32}$/.test(avatarId)) {
        user.avatarId = avatarId;
      }
      for (const periodMap of Object.values(state.leaderboards)) {
        if (periodMap[uid]) {
          periodMap[uid].username = user.username;
          periodMap[uid].avatarId = user.avatarId;
        }
      }
      persistState();
    }
    res.json({ user, isAdmin: isUserAdmin(req.user!) });
  });

  // 3. startGame & 4. createClassicGame (Unlimited Daily Attempts with unique sessionIds!)
  function handleStartGame(req: AuthedRequest, res: Response) {
    const uid = req.user!.uid;
    if (!checkRateLimit(uid, 'start')) {
      res.status(429).json({ error: 'Rate limit exceeded. Please wait before starting another game.' });
      return;
    }

    const { mode = 'classic', difficulty = 'easy' } = req.body as {
      mode?: GameMode;
      difficulty?: Difficulty;
    };

    if (!['daily', 'classic', 'practice'].includes(mode)) {
      res.status(400).json({ error: 'Invalid game mode' });
      return;
    }
    if (!['easy', 'medium', 'hard'].includes(difficulty)) {
      res.status(400).json({ error: 'Invalid difficulty' });
      return;
    }

    const user = state.users[uid];
    const username = user?.username || 'Player';
    const avatarId = user?.avatarId || 'crest-blue';

    let finalDifficulty = difficulty;
    let challengeId: string = mode;
    let minePositions: number[] = [];
    let boardGenerated = false;
    let safeStartCell: { row: number; col: number } | null = null;
    let attemptNumber = 1;

    if (mode === 'daily') {
      const dc = ensureDailyChallenge();
      if (dc.status !== 'active') {
        res.status(403).json({ error: "Today's Daily Challenge is archived and no longer accepts new runs." });
        return;
      }
      challengeId = dc.challengeId;
      finalDifficulty = dc.difficulty;
      minePositions = [...dc.minePositions];
      boardGenerated = true;
      safeStartCell = dc.safeStartCell;

      const priorDailyCount = Object.values(state.sessions).filter(
        (s) => s.uid === uid && s.mode === 'daily' && s.challengeId === dc.challengeId
      ).length;
      attemptNumber = priorDailyCount + 1;
    } else {
      const priorModeCount = Object.values(state.sessions).filter(
        (s) => s.uid === uid && s.mode === mode
      ).length;
      attemptNumber = priorModeCount + 1;
    }

    if (user) {
      user.totalGames += 1;
    }

    const spec = DIFFICULTY_SPECS[finalDifficulty];
    const sessionId = `sess_${crypto.randomBytes(8).toString('hex')}`;
    const nowMs = nowFn();
    const now = new Date(nowMs).toISOString();

    const session: ServerGameSession = {
      sessionId,
      uid,
      username,
      avatarId,
      mode,
      challengeId,
      difficulty: finalDifficulty,
      attemptNumber,
      rows: spec.rows,
      cols: spec.cols,
      mines: spec.mines,
      minePositions,
      boardGenerated,
      safeStartCell,
      revealedIndices: [],
      flaggedIndices: [],
      incorrectFlagEvents: 0,
      status: 'active',
      score: 0,
      elapsedSeconds: 0,
      paused: false,
      pauseStartedMs: null,
      totalPausedMs: 0,
      startedAtMs: nowMs,
      startedAt: now,
      updatedAt: now,
      completedAt: null,
      explodedCell: null,
      scoringConfigSnapshot: { ...state.scoringConfig },
      serverSignature: signReceipt({ sessionId, uid, status: 'active', attemptNumber, startedAt: now }),
      flaggedForReview: false,
      processedActions: {},
    };

    state.sessions[sessionId] = session;
    persistState();
    res.json({ session: buildClientSessionView(session) });
  }

  app.post('/api/fn/startGame', requireAuth, handleStartGame);
  app.post('/api/fn/createClassicGame', requireAuth, handleStartGame);

  app.get('/api/fn/session/:sessionId', requireAuth, (req: AuthedRequest, res) => {
    const session = state.sessions[req.params.sessionId];
    if (!session) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    if (session.uid !== req.user!.uid && !isUserAdmin(req.user!)) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    res.json({ session: buildClientSessionView(session, session.status !== 'active') });
  });

  app.post('/api/fn/togglePause', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.uid;
    const { sessionId } = req.body as { sessionId?: string };
    if (!sessionId || !state.sessions[sessionId]) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    const session = state.sessions[sessionId];
    if (session.uid !== uid) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    if (session.status !== 'active') {
      res.status(400).json({ error: 'Game already finished' });
      return;
    }
    if (session.mode === 'daily') {
      res.status(400).json({ error: 'Pausing is disabled during Daily Challenge runs.' });
      return;
    }

    if (!session.paused) {
      session.paused = true;
      session.pauseStartedMs = nowFn();
    } else {
      if (session.pauseStartedMs) {
        session.totalPausedMs += nowFn() - session.pauseStartedMs;
      }
      session.paused = false;
      session.pauseStartedMs = null;
    }
    session.updatedAt = nowDate().toISOString();
    persistState();
    res.json({ paused: session.paused, session: buildClientSessionView(session) });
  });

  // 5. revealCell (with idempotent actionId support)
  app.post('/api/fn/revealCell', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.uid;
    if (!checkRateLimit(uid, 'action')) {
      res.status(429).json({ error: 'Too many actions. Slow down slightly.' });
      return;
    }

    const { sessionId, row, col, actionId } = req.body as {
      sessionId?: string;
      row?: number;
      col?: number;
      actionId?: string;
    };
    if (!sessionId || !state.sessions[sessionId]) {
      res.status(404).json({ error: 'Game session not found' });
      return;
    }
    const session = state.sessions[sessionId];
    if (session.uid !== uid) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    if (actionId && session.processedActions?.[actionId]) {
      res.json(session.processedActions[actionId]);
      return;
    }

    if (session.status !== 'active') {
      res.status(409).json({ error: 'Game session is already completed', session: buildClientSessionView(session, true) });
      return;
    }
    if (session.paused) {
      res.status(400).json({ error: 'Resume the game before revealing tiles.' });
      return;
    }
    if (row === undefined || col === undefined || !isInBounds(row, col, session.rows, session.cols)) {
      res.status(400).json({ error: 'Invalid tile coordinates' });
      return;
    }

    if (!session.boardGenerated) {
      session.minePositions = generateMines(session.rows, session.cols, session.mines, {
        safeRow: row,
        safeCol: col,
      });
      session.boardGenerated = true;
      const generatedMineSet = new Set(session.minePositions);
      for (const fIdx of session.flaggedIndices) {
        if (!generatedMineSet.has(fIdx)) {
          session.incorrectFlagEvents += 1;
        }
      }
    }

    const mineSet = new Set(session.minePositions);
    const revealedSet = new Set(session.revealedIndices);
    const flaggedSet = new Set(session.flaggedIndices);
    const idx = toIndex(row, col, session.cols);

    if (revealedSet.has(idx)) {
      res.json({ session: buildClientSessionView(session), newlyRevealed: [] });
      return;
    }
    if (flaggedSet.has(idx)) {
      res.status(400).json({ error: 'Remove the flag before revealing this tile.' });
      return;
    }

    const outcome = executeReveal(session.rows, session.cols, mineSet, revealedSet, flaggedSet, row, col);
    session.revealedIndices = Array.from(revealedSet);
    session.updatedAt = nowDate().toISOString();

    let responsePayload: Record<string, unknown>;
    if (outcome.hitMine) {
      session.explodedCell = { row, col };
      finalizeSessionRecord(session, 'lost');
      responsePayload = { session: buildClientSessionView(session, true), newlyRevealed: [] };
    } else if (outcome.won) {
      finalizeSessionRecord(session, 'won');
      responsePayload = {
        session: buildClientSessionView(session, true),
        newlyRevealed: outcome.newlyRevealed,
      };
    } else {
      responsePayload = {
        session: buildClientSessionView(session),
        newlyRevealed: outcome.newlyRevealed,
      };
    }

    if (actionId) {
      if (outcome.hitMine || outcome.won) {
        session.processedActions = { [actionId]: responsePayload };
      } else {
        if (!session.processedActions) session.processedActions = {};
        session.processedActions[actionId] = responsePayload;
        const keys = Object.keys(session.processedActions);
        if (keys.length > 12) delete session.processedActions[keys[0]];
      }
    }
    persistState();
    res.json(responsePayload);
  });

  // 6. toggleFlag (with idempotent actionId support)
  app.post('/api/fn/toggleFlag', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.uid;
    if (!checkRateLimit(uid, 'action')) {
      res.status(429).json({ error: 'Too many actions. Slow down slightly.' });
      return;
    }

    const { sessionId, row, col, actionId } = req.body as {
      sessionId?: string;
      row?: number;
      col?: number;
      actionId?: string;
    };
    if (!sessionId || !state.sessions[sessionId]) {
      res.status(404).json({ error: 'Game session not found' });
      return;
    }
    const session = state.sessions[sessionId];
    if (session.uid !== uid) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    if (actionId && session.processedActions?.[actionId]) {
      res.json(session.processedActions[actionId]);
      return;
    }
    if (session.status !== 'active') {
      res.status(409).json({ error: 'Game session is already completed' });
      return;
    }
    if (session.paused) {
      res.status(400).json({ error: 'Resume the game before toggling flags.' });
      return;
    }
    if (row === undefined || col === undefined || !isInBounds(row, col, session.rows, session.cols)) {
      res.status(400).json({ error: 'Invalid tile coordinates' });
      return;
    }

    const idx = toIndex(row, col, session.cols);
    const revealedSet = new Set(session.revealedIndices);
    if (revealedSet.has(idx)) {
      res.status(400).json({ error: 'Cannot flag a revealed tile.' });
      return;
    }

    const flaggedSet = new Set(session.flaggedIndices);
    const mineSet = new Set(session.minePositions);

    if (flaggedSet.has(idx)) {
      flaggedSet.delete(idx);
    } else {
      if (flaggedSet.size >= session.mines) {
        res.status(400).json({ error: 'Maximum flag count reached. Remove an existing flag first.' });
        return;
      }
      flaggedSet.add(idx);
      if (session.boardGenerated && !mineSet.has(idx)) {
        session.incorrectFlagEvents += 1;
      }
    }

    session.flaggedIndices = Array.from(flaggedSet);
    session.updatedAt = nowDate().toISOString();
    const payload = { session: buildClientSessionView(session) };

    if (actionId) {
      if (!session.processedActions) session.processedActions = {};
      session.processedActions[actionId] = payload;
      const keys = Object.keys(session.processedActions);
      if (keys.length > 12) delete session.processedActions[keys[0]];
    }
    persistState();
    res.json(payload);
  });

  // 7. finishGame
  app.post('/api/fn/finishGame', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.uid;
    const { sessionId, action } = req.body as { sessionId?: string; action?: 'abandon' | 'verify' };
    if (!sessionId || !state.sessions[sessionId]) {
      res.status(404).json({ error: 'Game session not found' });
      return;
    }
    const session = state.sessions[sessionId];
    if (session.uid !== uid) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    if (session.status !== 'active') {
      res.json({
        duplicate: true,
        session: buildClientSessionView(session, true),
      });
      return;
    }

    if (action === 'abandon') {
      finalizeSessionRecord(session, 'abandoned');
      res.json({ session: buildClientSessionView(session, true) });
      return;
    }

    const totalSafe = session.rows * session.cols - session.mines;
    if (session.revealedIndices.length >= totalSafe) {
      finalizeSessionRecord(session, 'won');
      res.json({ session: buildClientSessionView(session, true) });
      return;
    }

    res.status(400).json({ error: 'Board is not yet cleared.' });
  });

  // 8. getLeaderboard
  app.get('/api/fn/getLeaderboard', requireAuth, (req: AuthedRequest, res) => {
    const period = String(req.query.period || 'all-time');
    const difficulty = String(req.query.difficulty || 'all');
    const rawPage = Number(req.query.page);
    const rawPageSize = Number(req.query.pageSize);
    const page = Number.isFinite(rawPage) ? Math.max(1, Math.floor(rawPage)) : 1;
    const pageSize = Number.isFinite(rawPageSize) ? Math.min(50, Math.max(5, Math.floor(rawPageSize))) : 15;

    let periodId = 'all-time';
    if (period === 'daily') periodId = `daily-${getUtcDateKey(nowDate())}`;
    else if (period === 'weekly') periodId = `weekly-${getUtcWeekKey(nowDate())}`;

    const allEntries = getSortedLeaderboard(periodId, difficulty);
    const total = allEntries.length;
    const start = (page - 1) * pageSize;
    const entries = allEntries.slice(start, start + pageSize);
    const currentUserEntry = allEntries.find((e) => e.uid === req.user!.uid) || null;

    res.json({
      periodId,
      entries,
      total,
      page,
      pageSize,
      currentUserEntry,
    });
  });

  // 9. getPlayerStatistics
  app.get('/api/fn/getPlayerStatistics', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.uid;
    const user = state.users[uid];
    const history = state.history[uid] || [];
    const allTimeRank = getSortedLeaderboard('all-time').find((e) => e.uid === uid)?.rank ?? null;
    res.json({
      user,
      history,
      globalRank: allTimeRank,
      isAdmin: isUserAdmin(req.user!),
    });
  });

  // 10. getGameHistory
  app.get('/api/fn/getGameHistory', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.uid;
    const mode = String(req.query.mode || 'all');
    const difficulty = String(req.query.difficulty || 'all');
    const date = String(req.query.date || '');

    let records = state.history[uid] || [];
    if (mode !== 'all') records = records.filter((r) => r.mode === mode);
    if (difficulty !== 'all') records = records.filter((r) => r.difficulty === difficulty);
    if (date) records = records.filter((r) => r.createdAt.startsWith(date));

    res.json({ history: records });
  });

  // 11. updateGameConfiguration (Admin only)
  app.post('/api/fn/updateGameConfiguration', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const body = req.body as Partial<ScoringConfig>;
    const nextConfig: ScoringConfig = {
      version: typeof body.version === 'string' && body.version.trim() ? body.version.trim().slice(0, 32) : state.scoringConfig.version,
      correctFlagPoints: Number.isInteger(body.correctFlagPoints) ? Math.max(0, Math.min(10000, body.correctFlagPoints!)) : state.scoringConfig.correctFlagPoints,
      incorrectFlagPenalty: Number.isInteger(body.incorrectFlagPenalty) ? Math.min(0, Math.max(-10000, body.incorrectFlagPenalty!)) : state.scoringConfig.incorrectFlagPenalty,
      safeRevealPoints: Number.isInteger(body.safeRevealPoints) ? Math.max(0, Math.min(1000, body.safeRevealPoints!)) : state.scoringConfig.safeRevealPoints,
      boardCompleteBonus: Number.isInteger(body.boardCompleteBonus) ? Math.max(0, Math.min(50000, body.boardCompleteBonus!)) : state.scoringConfig.boardCompleteBonus,
      timeBonusMax: Number.isInteger(body.timeBonusMax) ? Math.max(0, Math.min(1000, body.timeBonusMax!)) : state.scoringConfig.timeBonusMax,
      easyTargetSeconds: Number.isInteger(body.easyTargetSeconds) ? Math.max(20, Math.min(1800, body.easyTargetSeconds!)) : state.scoringConfig.easyTargetSeconds,
      mediumTargetSeconds: Number.isInteger(body.mediumTargetSeconds) ? Math.max(30, Math.min(3600, body.mediumTargetSeconds!)) : state.scoringConfig.mediumTargetSeconds,
      hardTargetSeconds: Number.isInteger(body.hardTargetSeconds) ? Math.max(60, Math.min(7200, body.hardTargetSeconds!)) : state.scoringConfig.hardTargetSeconds,
      dailyDifficulty: body.dailyDifficulty && ['easy', 'medium', 'hard'].includes(body.dailyDifficulty) ? body.dailyDifficulty : state.scoringConfig.dailyDifficulty,
      updatedBy: req.user!.uid,
      updatedAt: nowDate().toISOString(),
    };
    state.scoringConfig = nextConfig;
    recordAudit(req.user!, 'updateGameConfiguration', `version ${nextConfig.version}`);
    persistState();
    res.json({ scoringConfig: state.scoringConfig });
  });

  // 12. awardAchievements (Server validation pass)
  app.post('/api/fn/awardAchievements', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.uid;
    const user = state.users[uid];
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const allTimeRank = getSortedLeaderboard('all-time').find((e) => e.uid === uid)?.rank ?? null;
    const updated = evaluateAchievements({
      existingAchievements: user.achievements,
      outcome: user.totalWins > 0 ? 'won' : 'lost',
      mode: 'classic',
      difficulty: 'easy',
      accuracy: user.accuracy,
      correctFlags: user.totalWins > 0 ? 1 : 0,
      timeBonus: 0,
      dailyStreak: user.dailyStreak,
      bestRank: allTimeRank,
    });
    user.achievements = updated;
    persistState();
    res.json({ achievements: updated });
  });

  // Admin Overview & Audited Controls
  app.get('/api/fn/admin/overview', requireAuth, requireAdmin, (_req, res) => {
    const today = getUtcDateKey(nowDate());
    const weekKey = getUtcWeekKey(nowDate());
    const dailyPeriodId = `daily-${today}`;
    const weeklyPeriodId = `weekly-${weekKey}`;
    const sevenDaysAgo = nowFn() - 7 * 86400000;
    const allUsers = Object.values(state.users);
    const allSessions = Object.values(state.sessions);
    const dau = allUsers.filter((u) => u.lastActiveAt.startsWith(today)).length;
    const wau = allUsers.filter((u) => new Date(u.lastActiveAt).getTime() >= sevenDaysAgo).length;
    const completedGames = allSessions.filter((s) => s.status === 'won').length;
    const failedGames = allSessions.filter((s) => s.status === 'lost').length;
    const activeGames = allSessions.filter((s) => s.status === 'active').length;
    const finishedSessions = allSessions.filter((s) => s.status === 'won' || s.status === 'lost');
    const averageScore =
      finishedSessions.length > 0
        ? Math.round(finishedSessions.reduce((sum, s) => sum + s.score, 0) / finishedSessions.length)
        : 0;

    const todayDailySessions = allSessions.filter(
      (s) => s.mode === 'daily' && s.challengeId === dailyPeriodId
    );
    const dailyParticipation = todayDailySessions.length;
    const todayDailyWins = todayDailySessions.filter((s) => s.status === 'won').length;
    const todayDailyLosses = todayDailySessions.filter((s) => s.status === 'lost').length;
    const todayDailyUniquePlayers = new Set(todayDailySessions.map((s) => s.uid)).size;
    const todayTopScore = todayDailySessions
      .filter((s) => s.status === 'won')
      .reduce((max, s) => Math.max(max, s.score), 0);

    const todayChallenge = ensureDailyChallenge(today);
    const dailyStats = {
      challengeId: todayChallenge.challengeId,
      dateUtc: todayChallenge.dateUtc,
      difficulty: todayChallenge.difficulty,
      totalAttempts: dailyParticipation,
      uniquePlayers: todayDailyUniquePlayers,
      wins: todayDailyWins,
      losses: todayDailyLosses,
      topScore: todayTopScore,
    };

    const difficultyDistribution = {
      easy: allSessions.filter((s) => s.difficulty === 'easy').length,
      medium: allSessions.filter((s) => s.difficulty === 'medium').length,
      hard: allSessions.filter((s) => s.difficulty === 'hard').length,
    };

    const suspiciousSessions = allSessions
      .filter((s) => s.flaggedForReview)
      .slice(-25)
      .map((s) => ({
        sessionId: s.sessionId,
        uid: s.uid,
        username: s.username,
        mode: s.mode,
        difficulty: s.difficulty,
        score: s.score,
        elapsedSeconds: s.elapsedSeconds,
        status: s.status,
        reviewNote: s.reviewNote || 'Flagged by timing heuristic',
        completedAt: s.completedAt,
      }));

    const challenges = Object.values(state.dailyChallenges)
      .sort((a, b) => b.dateUtc.localeCompare(a.dateUtc))
      .map((c) => {
        const cSessions = allSessions.filter(
          (s) => s.mode === 'daily' && s.challengeId === c.challengeId
        );
        return {
          ...toPublicDailyChallenge(c),
          attemptsCount: cSessions.length,
          winsCount: cSessions.filter((s) => s.status === 'won').length,
          lossesCount: cSessions.filter((s) => s.status === 'lost').length,
          topScore: cSessions
            .filter((s) => s.status === 'won')
            .reduce((max, s) => Math.max(max, s.score), 0),
        };
      });

    res.json({
      stats: {
        totalUsers: allUsers.length,
        dailyActiveUsers: dau,
        weeklyActiveUsers: wau,
        totalGames: allSessions.length,
        completedGames,
        failedGames,
        activeGames,
        averageScore,
        dailyParticipation,
        difficultyDistribution,
      },
      dailyStats,
      users: allUsers,
      suspiciousSessions,
      challenges,
      scoringConfig: state.scoringConfig,
      leaderboardPreview: getSortedLeaderboard('all-time').slice(0, 20),
      leaderboards: {
        dailyPeriodId,
        weeklyPeriodId,
        daily: getSortedLeaderboard(dailyPeriodId).slice(0, 50),
        weekly: getSortedLeaderboard(weeklyPeriodId).slice(0, 50),
        allTime: getSortedLeaderboard('all-time').slice(0, 50),
      },
      auditLog: state.auditLog.slice(0, 30),
    });
  });

  app.post('/api/fn/admin/toggleUserDisabled', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { targetUid, disabled } = req.body as { targetUid?: string; disabled?: boolean };
    if (!targetUid || !state.users[targetUid]) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (targetUid === req.user!.uid) {
      res.status(400).json({ error: 'Cannot disable your own admin account' });
      return;
    }
    state.users[targetUid].disabled = Boolean(disabled);
    recordAudit(req.user!, disabled ? 'disableUser' : 'enableUser', targetUid);
    persistState();
    res.json({ user: state.users[targetUid] });
  });

  app.post('/api/fn/admin/reviewSession', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { sessionId, action } = req.body as { sessionId?: string; action?: 'approve' | 'disqualify' };
    if (!sessionId || !state.sessions[sessionId]) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    const session = state.sessions[sessionId];
    if (action === 'approve') {
      session.flaggedForReview = false;
      session.reviewNote = 'Approved by admin';
    } else if (action === 'disqualify') {
      session.flaggedForReview = true;
      session.status = 'abandoned';
      session.reviewNote = 'Disqualified by admin';
      for (const periodMap of Object.values(state.leaderboards)) {
        if (periodMap[session.uid]?.sessionId === sessionId) {
          delete periodMap[session.uid];
        }
      }
      if (session.mode === 'daily') {
        const dcDate = session.challengeId.startsWith('daily-')
          ? session.challengeId.slice('daily-'.length)
          : getUtcDateKey(nowDate());
        const resultKey = `${dcDate}_${session.uid}`;
        const existingResult = state.dailyPlayerResults[resultKey];
        if (existingResult && existingResult.bestSessionId === sessionId) {
          const validWins = Object.values(state.sessions).filter(
            (s) =>
              s.uid === session.uid &&
              s.mode === 'daily' &&
              s.challengeId === session.challengeId &&
              s.status === 'won' &&
              !s.flaggedForReview
          );
          if (validWins.length === 0) {
            existingResult.bestScore = 0;
            existingResult.bestCompletionTime = 86400;
            existingResult.updatedAt = nowDate().toISOString();
          } else {
            validWins.sort((a, b) =>
              isBetterResult(
                { score: a.score, completionTime: a.elapsedSeconds, updatedAt: a.updatedAt },
                { score: b.score, completionTime: b.elapsedSeconds, updatedAt: b.updatedAt }
              )
                ? -1
                : 1
            );
            const best = validWins[0];
            existingResult.bestScore = best.score;
            existingResult.bestCompletionTime = best.elapsedSeconds;
            existingResult.bestSessionId = best.sessionId;
            existingResult.updatedAt = nowDate().toISOString();
          }
        }
      }
    }
    recordAudit(req.user!, `reviewSession:${action}`, sessionId);
    persistState();
    res.json({ ok: true });
  });

  app.post('/api/fn/admin/removeLeaderboardEntry', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { periodId, uid } = req.body as { periodId?: string; uid?: string };
    if (
      typeof periodId !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,64}$/.test(periodId) ||
      typeof uid !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(uid)
    ) {
      res.status(400).json({ error: 'Valid periodId and uid are required.' });
      return;
    }
    if (state.leaderboards[periodId]?.[uid]) {
      delete state.leaderboards[periodId][uid];
      recordAudit(req.user!, 'removeLeaderboardEntry', `${periodId}/${uid}`);
      persistState();
    }
    res.json({ ok: true });
  });

  app.post('/api/fn/admin/resetLeaderboard', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { periodId } = req.body as { periodId?: string };
    if (
      typeof periodId !== 'string' ||
      !(periodId === 'all-time' || /^(daily-\d{4}-\d{2}-\d{2}|weekly-\d{4}-W\d{2})$/.test(periodId))
    ) {
      res.status(400).json({ error: 'Valid leaderboard periodId is required.' });
      return;
    }
    state.leaderboards[periodId] = {};
    recordAudit(req.user!, 'resetLeaderboard', periodId);
    persistState();
    res.json({ ok: true });
  });

  app.post('/api/fn/admin/toggleChallengeStatus', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { challengeId, status } = req.body as { challengeId?: string; status?: 'active' | 'archived' };
    if (
      typeof challengeId !== 'string' ||
      !state.dailyChallenges[challengeId] ||
      (status !== 'active' && status !== 'archived')
    ) {
      res.status(400).json({ error: 'Valid challengeId and status required.' });
      return;
    }
    state.dailyChallenges[challengeId].status = status;
    state.dailyChallenges[challengeId].updatedAt = nowDate().toISOString();
    recordAudit(req.user!, 'toggleChallengeStatus', `${challengeId} -> ${status}`);
    persistState();
    res.json({ dailyChallenge: toPublicDailyChallenge(state.dailyChallenges[challengeId]) });
  });

  return { app, getState: () => state };
}

async function startServer() {
  const { app } = createApiApp();

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Minesweeper Flag Challenge server listening on http://0.0.0.0:${PORT}`);
  });
}

if (process.env.MINESWEEPER_NO_AUTOSTART !== '1') {
  startServer().catch((err) => {
    console.error('Fatal server startup error:', err);
    process.exit(1);
  });
}
