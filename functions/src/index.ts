import * as crypto from 'crypto';
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';

initializeApp();
const FIRESTORE_DATABASE_ID = 'ai-studio-91bf627d-6cc8-4979-8732-2a2c72cb1562';
const db = getFirestore(FIRESTORE_DATABASE_ID);

type Difficulty = 'easy' | 'medium' | 'hard';
type GameMode = 'daily' | 'classic' | 'practice';

interface ScoringConfigDoc {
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
}

const DIFFICULTY_SPECS: Record<Difficulty, { rows: number; cols: number; mines: number }> = {
  easy: { rows: 9, cols: 9, mines: 10 },
  medium: { rows: 16, cols: 16, mines: 40 },
  hard: { rows: 16, cols: 30, mines: 99 },
};

const DEFAULT_CONFIG: ScoringConfigDoc = {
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

function getUtcDateKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function getUtcWeekKey(date = new Date()): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function toIndex(row: number, col: number, cols: number): number {
  return row * cols + col;
}

function fromIndex(index: number, cols: number): { row: number; col: number } {
  return { row: Math.floor(index / cols), col: index % cols };
}

function isInBounds(row: number, col: number, rows: number, cols: number): boolean {
  return Number.isInteger(row) && Number.isInteger(col) && row >= 0 && row < rows && col >= 0 && col < cols;
}

function getNeighbors(row: number, col: number, rows: number, cols: number): Array<{ row: number; col: number }> {
  const out: Array<{ row: number; col: number }> = [];
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const nr = row + dr;
      const nc = col + dc;
      if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) out.push({ row: nr, col: nc });
    }
  }
  return out;
}

function seededRng(seed: string): () => number {
  const digest = crypto.createHash('sha256').update(seed).digest();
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

function generateBoardMines(
  rows: number,
  cols: number,
  mines: number,
  seed?: string,
  safeRow?: number,
  safeCol?: number
): number[] {
  const protectedSet = new Set<number>();
  if (safeRow !== undefined && safeCol !== undefined && isInBounds(safeRow, safeCol, rows, cols)) {
    protectedSet.add(toIndex(safeRow, safeCol, cols));
    if (rows * cols - 9 >= mines) {
      for (const n of getNeighbors(safeRow, safeCol, rows, cols)) {
        protectedSet.add(toIndex(n.row, n.col, cols));
      }
    }
  }

  const pool: number[] = [];
  for (let i = 0; i < rows * cols; i++) {
    if (!protectedSet.has(i)) pool.push(i);
  }
  const rng = seed ? seededRng(seed) : () => crypto.randomInt(0, 1_000_000) / 1_000_000;
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, mines).sort((a, b) => a - b);
}

function computeAdjacent(row: number, col: number, rows: number, cols: number, mineSet: Set<number>): number {
  let count = 0;
  for (const n of getNeighbors(row, col, rows, cols)) {
    if (mineSet.has(toIndex(n.row, n.col, cols))) count++;
  }
  return count;
}

function computeDifficultyTimeBonus(difficulty: Difficulty, elapsedSeconds: number, cfg: ScoringConfigDoc): number {
  const target =
    difficulty === 'easy'
      ? cfg.easyTargetSeconds
      : difficulty === 'medium'
        ? cfg.mediumTargetSeconds
        : cfg.hardTargetSeconds;
  if (target <= 0) return 0;
  const ratio = Math.max(0, Math.min(1, (target - Math.max(0, elapsedSeconds)) / target));
  return Math.round(ratio * cfg.timeBonusMax);
}

function calculateScore(params: {
  difficulty: Difficulty;
  revealedSafeCount: number;
  mineSet: Set<number>;
  flaggedSet: Set<number>;
  incorrectFlagEvents: number;
  won: boolean;
  elapsedSeconds: number;
  cfg: ScoringConfigDoc;
}) {
  let correctFlags = 0;
  let currentlyIncorrect = 0;
  for (const idx of params.flaggedSet) {
    if (params.mineSet.has(idx)) correctFlags++;
    else currentlyIncorrect++;
  }
  const effectiveIncorrect = Math.max(currentlyIncorrect, params.incorrectFlagEvents);
  const timeBonus = params.won
    ? computeDifficultyTimeBonus(params.difficulty, params.elapsedSeconds, params.cfg)
    : 0;
  const rawScore =
    params.revealedSafeCount * params.cfg.safeRevealPoints +
    correctFlags * params.cfg.correctFlagPoints +
    effectiveIncorrect * params.cfg.incorrectFlagPenalty +
    (params.won ? params.cfg.boardCompleteBonus : 0) +
    timeBonus;

  const totalScore = Math.max(0, rawScore);
  const totalFlags = correctFlags + effectiveIncorrect;
  const accuracy =
    totalFlags > 0 ? Math.round((correctFlags / totalFlags) * 1000) / 10 : params.won ? 100 : 0;

  return { correctFlags, incorrectFlags: currentlyIncorrect, timeBonus, totalScore, accuracy };
}

function evaluateAllAchievements(params: {
  existing: string[];
  outcome: 'won' | 'lost';
  mode: GameMode;
  difficulty: Difficulty;
  accuracy: number;
  correctFlags: number;
  timeBonus: number;
  dailyStreak: number;
  bestRank: number | null;
}): string[] {
  const earned = new Set(params.existing);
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

async function getConfig(): Promise<ScoringConfigDoc> {
  const snap = await db.doc('adminSettings/gameConfiguration').get();
  return snap.exists ? { ...DEFAULT_CONFIG, ...(snap.data() as Partial<ScoringConfigDoc>) } : DEFAULT_CONFIG;
}

async function assertAdmin(uid: string, token: Record<string, unknown>) {
  if (token.admin === true) return;
  if (token.email === 'technoman100769@gmail.com' && token.email_verified === true) return;
  const adminDoc = await db.doc(`admins/${uid}`).get();
  if (!adminDoc.exists) {
    throw new HttpsError('permission-denied', 'Administrator privileges required.');
  }
}

async function createDailyChallengeRecord(dateUtc: string, difficulty: Difficulty) {
  const challengeId = `daily-${dateUtc}`;
  const spec = DIFFICULTY_SPECS[difficulty];
  const safeStartCell = { row: Math.floor(spec.rows / 2), col: Math.floor(spec.cols / 2) };
  const seed = `${challengeId}:${difficulty}:${process.env.DAILY_BOARD_SALT || 'mfc-utc-v2'}`;
  const minePositions = generateBoardMines(spec.rows, spec.cols, spec.mines, seed, safeStartCell.row, safeStartCell.col);
  const cfg = await getConfig();

  const batch = db.batch();
  batch.set(db.doc(`dailyChallenges/${challengeId}`), {
    challengeId,
    dateUtc,
    difficulty,
    rows: spec.rows,
    cols: spec.cols,
    mines: spec.mines,
    status: 'active',
    scoringVersion: cfg.version,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  batch.set(db.doc(`privateBoards/${challengeId}`), {
    challengeId,
    minePositions,
    safeStartCell,
    seedHash: crypto.createHash('sha256').update(seed).digest('hex'),
    createdAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
  return { challengeId, dateUtc, difficulty, ...spec, safeStartCell, scoringVersion: cfg.version };
}

// 1. generateDailyChallenge (Scheduled at 00:00 UTC)
export const generateDailyChallenge = onSchedule(
  { schedule: '0 0 * * *', timeZone: 'Etc/UTC' },
  async () => {
    const cfg = await getConfig();
    await createDailyChallengeRecord(getUtcDateKey(), cfg.dailyDifficulty || 'medium');
  }
);

// 2. createDailyChallenge (Admin Callable)
export const createDailyChallenge = onCall({ enforceAppCheck: true }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Authentication required.');
  await assertAdmin(req.auth.uid, req.auth.token);
  const dateUtc = typeof req.data?.dateUtc === 'string' ? req.data.dateUtc : getUtcDateKey();
  const cfg = await getConfig();
  const difficulty: Difficulty = ['easy', 'medium', 'hard'].includes(req.data?.difficulty)
    ? req.data.difficulty
    : cfg.dailyDifficulty;
  return createDailyChallengeRecord(dateUtc, difficulty);
});

// 3. getDailyChallenge
export const getDailyChallenge = onCall({ enforceAppCheck: true }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Authentication required.');
  const dateUtc = getUtcDateKey();
  const challengeId = `daily-${dateUtc}`;
  const docSnap = await db.doc(`dailyChallenges/${challengeId}`).get();
  const cfg = await getConfig();
  let challenge: Record<string, unknown>;
  if (docSnap.exists) {
    const privSnap = await db.doc(`privateBoards/${challengeId}`).get();
    challenge = {
      ...docSnap.data(),
      safeStartCell: privSnap.data()?.safeStartCell || {
        row: Math.floor(Number(docSnap.data()?.rows || 16) / 2),
        col: Math.floor(Number(docSnap.data()?.cols || 16) / 2),
      },
    };
  } else {
    challenge = await createDailyChallengeRecord(dateUtc, cfg.dailyDifficulty);
  }
  const resultSnap = await db.doc(`dailyPlayerResults/${dateUtc}_${req.auth.uid}`).get();
  return {
    dailyChallenge: challenge,
    playerDailyResult: resultSnap.exists ? resultSnap.data() : null,
    scoringConfig: cfg,
  };
});

async function startSessionInternal(uid: string, mode: GameMode, requestedDifficulty: Difficulty) {
  const cfg = await getConfig();
  let difficulty = requestedDifficulty;
  let challengeId: string = mode;
  let minePositions: number[] = [];
  let boardGenerated = false;
  let safeStartCell: { row: number; col: number } | null = null;

  if (mode === 'daily') {
    const dateUtc = getUtcDateKey();
    challengeId = `daily-${dateUtc}`;
    let privSnap = await db.doc(`privateBoards/${challengeId}`).get();
    let dcSnap = await db.doc(`dailyChallenges/${challengeId}`).get();
    if (!privSnap.exists || !dcSnap.exists) {
      await createDailyChallengeRecord(dateUtc, cfg.dailyDifficulty);
      privSnap = await db.doc(`privateBoards/${challengeId}`).get();
      dcSnap = await db.doc(`dailyChallenges/${challengeId}`).get();
    }
    difficulty = (dcSnap.data()?.difficulty as Difficulty) || cfg.dailyDifficulty;
    minePositions = (privSnap.data()?.minePositions as number[]) || [];
    safeStartCell = (privSnap.data()?.safeStartCell as { row: number; col: number }) || null;
    boardGenerated = true;
  }

  const priorSnap = await db
    .collection('gameSessions')
    .where('uid', '==', uid)
    .where('challengeId', '==', challengeId)
    .get();
  const attemptNumber = priorSnap.size + 1;

  const spec = DIFFICULTY_SPECS[difficulty];
  const sessionId = `sess_${crypto.randomBytes(8).toString('hex')}`;

  const batch = db.batch();
  batch.set(db.doc(`privateBoards/${sessionId}`), {
    challengeId: sessionId,
    minePositions,
    boardGenerated,
    revealedIndices: [],
    flaggedIndices: [],
    incorrectFlagEvents: 0,
    scoringConfig: cfg,
    processedActions: {},
    createdAt: FieldValue.serverTimestamp(),
  });
  batch.set(db.doc(`gameSessions/${sessionId}`), {
    sessionId,
    uid,
    mode,
    challengeId,
    difficulty,
    attemptNumber,
    rows: spec.rows,
    cols: spec.cols,
    mines: spec.mines,
    status: 'active',
    score: 0,
    elapsedSeconds: 0,
    correctFlags: 0,
    incorrectFlags: 0,
    revealedCount: 0,
    scoringVersion: cfg.version,
    serverSignature: crypto.randomBytes(16).toString('hex'),
    flaggedForReview: false,
    startedAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();

  return {
    sessionId,
    uid,
    mode,
    challengeId,
    difficulty,
    attemptNumber,
    rows: spec.rows,
    cols: spec.cols,
    mines: spec.mines,
    safeStartCell,
    scoringVersion: cfg.version,
  };
}

// 4. startGame & 5. createClassicGame
export const startGame = onCall({ enforceAppCheck: true }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Authentication required.');
  const mode: GameMode = ['daily', 'classic', 'practice'].includes(req.data?.mode) ? req.data.mode : 'classic';
  const difficulty: Difficulty = ['easy', 'medium', 'hard'].includes(req.data?.difficulty)
    ? req.data.difficulty
    : 'easy';
  return startSessionInternal(req.auth.uid, mode, difficulty);
});

export const createClassicGame = onCall({ enforceAppCheck: true }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Authentication required.');
  const difficulty: Difficulty = ['easy', 'medium', 'hard'].includes(req.data?.difficulty)
    ? req.data.difficulty
    : 'easy';
  return startSessionInternal(req.auth.uid, 'classic', difficulty);
});

// 6. revealCell
export const revealCell = onCall({ enforceAppCheck: true }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Authentication required.');
  const { sessionId, row, col, actionId } = req.data || {};
  if (typeof sessionId !== 'string' || !Number.isInteger(row) || !Number.isInteger(col)) {
    throw new HttpsError('invalid-argument', 'Valid sessionId, row, and col required.');
  }

  const sessRef = db.doc(`gameSessions/${sessionId}`);
  const privRef = db.doc(`privateBoards/${sessionId}`);

  return db.runTransaction(async (tx) => {
    const [sessSnap, privSnap] = await Promise.all([tx.get(sessRef), tx.get(privRef)]);
    if (!sessSnap.exists || sessSnap.data()?.uid !== req.auth!.uid) {
      throw new HttpsError('permission-denied', 'Session access denied.');
    }
    const sess = sessSnap.data()!;
    const priv = privSnap.data() || {};
    const processedActions: Record<string, unknown> = priv.processedActions || {};
    if (typeof actionId === 'string' && processedActions[actionId]) {
      return processedActions[actionId];
    }
    if (sess.status !== 'active') {
      throw new HttpsError('failed-precondition', 'Session already completed.');
    }
    if (!isInBounds(row, col, sess.rows, sess.cols)) {
      throw new HttpsError('invalid-argument', 'Coordinates out of bounds.');
    }

    let minePositions: number[] = priv.minePositions || [];
    let boardGenerated = Boolean(priv.boardGenerated);
    let incorrectFlagEvents = Number(priv.incorrectFlagEvents || 0);
    const flaggedSet = new Set<number>(priv.flaggedIndices || []);
    if (!boardGenerated) {
      minePositions = generateBoardMines(sess.rows, sess.cols, sess.mines, undefined, row, col);
      boardGenerated = true;
      const generatedMineSet = new Set<number>(minePositions);
      for (const fIdx of flaggedSet) {
        if (!generatedMineSet.has(fIdx)) incorrectFlagEvents += 1;
      }
    }

    const mineSet = new Set<number>(minePositions);
    const revealedSet = new Set<number>(priv.revealedIndices || []);
    const idx = toIndex(row, col, sess.cols);

    if (flaggedSet.has(idx)) {
      throw new HttpsError('failed-precondition', 'Cannot reveal a flagged tile.');
    }

    const startedMs = (sess.startedAt as Timestamp)?.toMillis?.() ?? Date.now();
    const elapsedSeconds = Math.max(0, Math.min(86400, Math.floor((Date.now() - startedMs) / 1000)));
    const cfg: ScoringConfigDoc = priv.scoringConfig || DEFAULT_CONFIG;

    if (mineSet.has(idx)) {
      const breakdown = calculateScore({
        difficulty: sess.difficulty,
        revealedSafeCount: revealedSet.size,
        mineSet,
        flaggedSet,
        incorrectFlagEvents: Number(priv.incorrectFlagEvents || 0),
        won: false,
        elapsedSeconds,
        cfg,
      });
      tx.update(sessRef, {
        status: 'lost',
        score: breakdown.totalScore,
        elapsedSeconds,
        correctFlags: breakdown.correctFlags,
        incorrectFlags: breakdown.incorrectFlags,
        revealedCount: revealedSet.size,
        updatedAt: FieldValue.serverTimestamp(),
      });
      const resPayload = { hitMine: true, status: 'lost', score: breakdown.totalScore };
      if (typeof actionId === 'string') {
        processedActions[actionId] = resPayload;
        tx.update(privRef, { minePositions, boardGenerated, processedActions });
      }
      return resPayload;
    }

    const newlyRevealed: Array<{ row: number; col: number; adjacent: number }> = [];
    const queue: number[] = revealedSet.has(idx) ? [] : [idx];
    const visited = new Set<number>([idx]);

    while (queue.length > 0) {
      const curr = queue.shift()!;
      if (revealedSet.has(curr) || flaggedSet.has(curr) || mineSet.has(curr)) continue;
      const pos = fromIndex(curr, sess.cols);
      const adjacent = computeAdjacent(pos.row, pos.col, sess.rows, sess.cols, mineSet);
      revealedSet.add(curr);
      newlyRevealed.push({ row: pos.row, col: pos.col, adjacent });
      if (adjacent === 0) {
        for (const n of getNeighbors(pos.row, pos.col, sess.rows, sess.cols)) {
          const nIdx = toIndex(n.row, n.col, sess.cols);
          if (!visited.has(nIdx) && !revealedSet.has(nIdx) && !flaggedSet.has(nIdx) && !mineSet.has(nIdx)) {
            visited.add(nIdx);
            queue.push(nIdx);
          }
        }
      }
    }

    const totalSafe = sess.rows * sess.cols - mineSet.size;
    const won = revealedSet.size >= totalSafe;
    const breakdown = calculateScore({
      difficulty: sess.difficulty,
      revealedSafeCount: revealedSet.size,
      mineSet,
      flaggedSet,
      incorrectFlagEvents,
      won,
      elapsedSeconds,
      cfg,
    });

    tx.update(sessRef, {
      status: won ? 'won' : 'active',
      score: breakdown.totalScore,
      elapsedSeconds,
      correctFlags: breakdown.correctFlags,
      incorrectFlags: breakdown.incorrectFlags,
      revealedCount: revealedSet.size,
      updatedAt: FieldValue.serverTimestamp(),
    });

    const resPayload = {
      hitMine: false,
      won,
      newlyRevealed,
      score: breakdown.totalScore,
      elapsedSeconds,
    };
    if (typeof actionId === 'string') processedActions[actionId] = resPayload;
    tx.update(privRef, {
      minePositions,
      boardGenerated,
      revealedIndices: Array.from(revealedSet),
      incorrectFlagEvents,
      processedActions,
    });

    return resPayload;
  });
});

// 7. toggleFlag
export const toggleFlag = onCall({ enforceAppCheck: true }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Authentication required.');
  const { sessionId, row, col, actionId } = req.data || {};
  if (typeof sessionId !== 'string' || !Number.isInteger(row) || !Number.isInteger(col)) {
    throw new HttpsError('invalid-argument', 'Valid coordinates required.');
  }

  const sessRef = db.doc(`gameSessions/${sessionId}`);
  const privRef = db.doc(`privateBoards/${sessionId}`);

  return db.runTransaction(async (tx) => {
    const [sessSnap, privSnap] = await Promise.all([tx.get(sessRef), tx.get(privRef)]);
    if (!sessSnap.exists || sessSnap.data()?.uid !== req.auth!.uid) {
      throw new HttpsError('permission-denied', 'Session access denied.');
    }
    const sess = sessSnap.data()!;
    const priv = privSnap.data() || {};
    const processedActions: Record<string, unknown> = priv.processedActions || {};
    if (typeof actionId === 'string' && processedActions[actionId]) {
      return processedActions[actionId];
    }
    if (sess.status !== 'active') {
      throw new HttpsError('failed-precondition', 'Session already completed.');
    }
    if (!isInBounds(row, col, sess.rows, sess.cols)) {
      throw new HttpsError('invalid-argument', 'Coordinates out of bounds.');
    }

    const minePositions: number[] = priv.minePositions || [];
    const boardGenerated = Boolean(priv.boardGenerated);

    const idx = toIndex(row, col, sess.cols);
    const revealedSet = new Set<number>(priv.revealedIndices || []);
    if (revealedSet.has(idx)) {
      throw new HttpsError('failed-precondition', 'Cannot flag a revealed tile.');
    }

    const flaggedSet = new Set<number>(priv.flaggedIndices || []);
    const mineSet = new Set<number>(minePositions);
    let incorrectFlagEvents = Number(priv.incorrectFlagEvents || 0);

    if (flaggedSet.has(idx)) {
      flaggedSet.delete(idx);
    } else {
      if (flaggedSet.size >= sess.mines) {
        throw new HttpsError('failed-precondition', 'Maximum flag limit reached.');
      }
      flaggedSet.add(idx);
      if (boardGenerated && !mineSet.has(idx)) incorrectFlagEvents += 1;
    }

    const cfg: ScoringConfigDoc = priv.scoringConfig || DEFAULT_CONFIG;
    const breakdown = calculateScore({
      difficulty: sess.difficulty,
      revealedSafeCount: revealedSet.size,
      mineSet,
      flaggedSet,
      incorrectFlagEvents,
      won: false,
      elapsedSeconds: sess.elapsedSeconds || 0,
      cfg,
    });

    tx.update(sessRef, {
      score: breakdown.totalScore,
      correctFlags: breakdown.correctFlags,
      incorrectFlags: breakdown.incorrectFlags,
      updatedAt: FieldValue.serverTimestamp(),
    });

    const resPayload = {
      ok: true,
      flaggedCount: flaggedSet.size,
      score: breakdown.totalScore,
    };
    if (typeof actionId === 'string') processedActions[actionId] = resPayload;
    tx.update(privRef, {
      minePositions,
      boardGenerated,
      flaggedIndices: Array.from(flaggedSet),
      incorrectFlagEvents,
      processedActions,
    });
    return resPayload;
  });
});

// 8. finishGame
export const finishGame = onCall({ enforceAppCheck: true }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Authentication required.');
  const { sessionId } = req.data || {};
  if (typeof sessionId !== 'string') {
    throw new HttpsError('invalid-argument', 'sessionId required.');
  }
  const sessRef = db.doc(`gameSessions/${sessionId}`);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(sessRef);
    if (!snap.exists || snap.data()?.uid !== req.auth!.uid) {
      throw new HttpsError('permission-denied', 'Session not found.');
    }
    const data = snap.data()!;
    if (data.status !== 'active') {
      return { duplicate: true, status: data.status, score: data.score };
    }
    tx.update(sessRef, { status: 'abandoned', updatedAt: FieldValue.serverTimestamp() });
    return { duplicate: false, status: 'abandoned', score: data.score };
  });
});

// 9. getLeaderboard
export const getLeaderboard = onCall({ enforceAppCheck: true }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Authentication required.');
  const period =
    req.data?.period === 'daily'
      ? `daily-${getUtcDateKey()}`
      : req.data?.period === 'weekly'
        ? `weekly-${getUtcWeekKey()}`
        : 'all-time';

  const snap = await db
    .collection(`leaderboards/${period}/entries`)
    .orderBy('score', 'desc')
    .orderBy('completionTime', 'asc')
    .orderBy('updatedAt', 'asc')
    .limit(50)
    .get();
  return { period, entries: snap.docs.map((d, idx) => ({ ...d.data(), rank: idx + 1 })) };
});

// 10. getPlayerStatistics
export const getPlayerStatistics = onCall({ enforceAppCheck: true }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Authentication required.');
  const userSnap = await db.doc(`users/${req.auth.uid}`).get();
  const histSnap = await db
    .collection(`gameHistory/${req.auth.uid}/games`)
    .orderBy('createdAt', 'desc')
    .limit(25)
    .get();
  return { profile: userSnap.data() || null, history: histSnap.docs.map((d) => d.data()) };
});

// 11. getGameHistory
export const getGameHistory = onCall({ enforceAppCheck: true }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Authentication required.');
  const mode = typeof req.data?.mode === 'string' ? req.data.mode : 'all';
  const difficulty = typeof req.data?.difficulty === 'string' ? req.data.difficulty : 'all';
  const snap = await db
    .collection(`gameHistory/${req.auth.uid}/games`)
    .orderBy('createdAt', 'desc')
    .limit(100)
    .get();
  let items = snap.docs.map((d) => d.data());
  if (mode !== 'all') items = items.filter((item) => item.mode === mode);
  if (difficulty !== 'all') items = items.filter((item) => item.difficulty === difficulty);
  return { history: items };
});

// 12. updateGameConfiguration (Admin)
export const updateGameConfiguration = onCall({ enforceAppCheck: true }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Authentication required.');
  await assertAdmin(req.auth.uid, req.auth.token);
  const current = await getConfig();
  const nextConfig = {
    ...current,
    ...(req.data || {}),
    updatedBy: req.auth.uid,
    updatedAt: FieldValue.serverTimestamp(),
  };
  await db.doc('adminSettings/gameConfiguration').set(nextConfig, { merge: true });
  return { ok: true, scoringConfig: nextConfig };
});

// 13. awardAchievements
export const awardAchievements = onCall({ enforceAppCheck: true }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Authentication required.');
  const uid = req.auth.uid;
  const userRef = db.doc(`users/${uid}`);
  const userSnap = await userRef.get();
  if (!userSnap.exists) throw new HttpsError('not-found', 'User profile not found.');

  const u = userSnap.data()!;
  const lbSnap = await db.collection('leaderboards/all-time/entries').orderBy('score', 'desc').limit(100).get();
  const rankIdx = lbSnap.docs.findIndex((d) => d.id === uid);
  const bestRank = rankIdx >= 0 ? rankIdx + 1 : null;

  const updated = evaluateAllAchievements({
    existing: Array.isArray(u.achievements) ? u.achievements : [],
    outcome: Number(u.totalWins || 0) > 0 ? 'won' : 'lost',
    mode: 'classic',
    difficulty: 'easy',
    accuracy: Number(u.accuracy || 0),
    correctFlags: Number(u.totalWins || 0) > 0 ? 1 : 0,
    timeBonus: 0,
    dailyStreak: Number(u.dailyStreak || 0),
    bestRank,
  });

  await userRef.update({ achievements: updated, updatedAt: FieldValue.serverTimestamp() });
  return { achievements: updated };
});

// 14. updateLeaderboard (Firestore trigger on terminal gameSessions updates)
export const updateLeaderboard = onDocumentWritten(
  { document: 'gameSessions/{sessionId}', database: FIRESTORE_DATABASE_ID },
  async (event) => {
  const after = event.data?.after.data();
  const before = event.data?.before.data();
  if (!after) return;
  if (before?.status === after.status) return;
  if (after.status !== 'won' || after.flaggedForReview === true) return;
  if (after.mode !== 'daily' && after.mode !== 'classic') return;

  const uid = String(after.uid);
  const dateKey =
    typeof after.challengeId === 'string' && after.challengeId.startsWith('daily-')
      ? after.challengeId.slice('daily-'.length)
      : getUtcDateKey();

  const userSnap = await db.doc(`users/${uid}`).get();
  const userData = userSnap.data() || {};

  if (after.mode === 'daily') {
    const resultRef = db.doc(`dailyPlayerResults/${dateKey}_${uid}`);
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(resultRef);
      if (!snap.exists) {
        tx.set(resultRef, {
          uid,
          date: dateKey,
          bestScore: after.score,
          bestCompletionTime: after.elapsedSeconds,
          bestSessionId: after.sessionId,
          attemptsCount: after.attemptNumber || 1,
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        const prev = snap.data()!;
        const improves =
          after.score > prev.bestScore ||
          (after.score === prev.bestScore && after.elapsedSeconds < prev.bestCompletionTime);
        tx.update(resultRef, {
          bestScore: improves ? after.score : prev.bestScore,
          bestCompletionTime: improves ? after.elapsedSeconds : prev.bestCompletionTime,
          bestSessionId: improves ? after.sessionId : prev.bestSessionId,
          attemptsCount: Math.max(Number(prev.attemptsCount || 0) + 1, Number(after.attemptNumber || 1)),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    });
  }

  const periods =
    after.mode === 'daily'
      ? [`daily-${dateKey}`, `weekly-${getUtcWeekKey()}`, 'all-time']
      : [`weekly-${getUtcWeekKey()}`, 'all-time'];

  for (const periodId of periods) {
    const entryRef = db.doc(`leaderboards/${periodId}/entries/${uid}`);
    await db.runTransaction(async (tx) => {
      const existingSnap = await tx.get(entryRef);
      const prev = existingSnap.data();
      const improves =
        !existingSnap.exists ||
        after.score > (prev?.score ?? -1) ||
        (after.score === prev?.score && after.elapsedSeconds < (prev?.completionTime ?? 999999));

      if (improves) {
        tx.set(entryRef, {
          uid,
          username: userData.username || 'Player',
          avatarId: userData.avatarId || 'crest-blue',
          periodId,
          mode: after.mode,
          difficulty: after.difficulty,
          challengeDate: dateKey,
          score: after.score,
          completionTime: after.elapsedSeconds,
          accuracy: Number(userData.accuracy || 100),
          sessionId: after.sessionId,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    });
  }
});
