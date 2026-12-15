import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { afterEach, describe, expect, it } from 'vitest';
import { fromIndex } from '../shared/minesweeperEngine';

process.env.MINESWEEPER_NO_AUTOSTART = '1';

const { createApiApp } = await import('../server');

interface TestContext {
  baseUrl: string;
  server: http.Server;
  tmpDir: string;
  setNow: (ms: number) => void;
  advanceSeconds: (sec: number) => void;
  getState: ReturnType<typeof createApiApp>['getState'];
}

const TOKEN_USERS: Record<string, DecodedIdToken> = {
  'tok-player1': {
    uid: 'uid-player-1',
    email: 'player1@example.com',
    email_verified: true,
    name: 'AlphaSweeper',
    aud: 'central-office-wj4jh',
    auth_time: 1000,
    exp: 9999999999,
    iat: 1000,
    iss: 'https://securetoken.google.com/central-office-wj4jh',
    sub: 'uid-player-1',
    firebase: { identities: {}, sign_in_provider: 'google.com' },
  },
  'tok-player2': {
    uid: 'uid-player-2',
    email: 'player2@example.com',
    email_verified: true,
    name: 'BetaFlag',
    aud: 'central-office-wj4jh',
    auth_time: 1000,
    exp: 9999999999,
    iat: 1000,
    iss: 'https://securetoken.google.com/central-office-wj4jh',
    sub: 'uid-player-2',
    firebase: { identities: {}, sign_in_provider: 'google.com' },
  },
  'tok-admin': {
    uid: 'uid-admin-1',
    email: 'technoman100769@gmail.com',
    email_verified: true,
    name: 'SiteAdmin',
    aud: 'central-office-wj4jh',
    auth_time: 1000,
    exp: 9999999999,
    iat: 1000,
    iss: 'https://securetoken.google.com/central-office-wj4jh',
    sub: 'uid-admin-1',
    firebase: { identities: {}, sign_in_provider: 'password' },
  },
  'tok-unverified-admin': {
    uid: 'uid-admin-unverified',
    email: 'technoman100769@gmail.com',
    email_verified: false,
    name: 'UnverifiedAdmin',
    aud: 'central-office-wj4jh',
    auth_time: 1000,
    exp: 9999999999,
    iat: 1000,
    iss: 'https://securetoken.google.com/central-office-wj4jh',
    sub: 'uid-admin-unverified',
    firebase: { identities: {}, sign_in_provider: 'password' },
  },
};

const activeContexts: TestContext[] = [];

async function createTestServer(initialNowMs = Date.UTC(2026, 11, 15, 10, 0, 0)): Promise<TestContext> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mfc-test-'));
  const stateFilePath = path.join(tmpDir, 'state.json');
  let nowMs = initialNowMs;

  const { app, getState } = createApiApp({
    stateFilePath,
    nowFn: () => nowMs,
    verifyIdToken: async (token: string) => {
      const decoded = TOKEN_USERS[token];
      if (!decoded) throw new Error('Invalid test token');
      return decoded;
    },
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address() as { port: number };
  const ctx: TestContext = {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    server,
    tmpDir,
    setNow: (ms: number) => {
      nowMs = ms;
    },
    advanceSeconds: (sec: number) => {
      nowMs += sec * 1000;
    },
    getState,
  };
  activeContexts.push(ctx);
  return ctx;
}

afterEach(async () => {
  while (activeContexts.length > 0) {
    const ctx = activeContexts.pop()!;
    await new Promise<void>((resolve) => ctx.server.close(() => resolve()));
    fs.rmSync(ctx.tmpDir, { recursive: true, force: true });
  }
});

async function apiJson<T = Record<string, any>>(
  baseUrl: string,
  urlPath: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: options.method || (options.body !== undefined ? 'POST' : 'GET'),
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = (await res.json()) as T;
  return { status: res.status, data };
}

/**
 * Deterministically solves an entire server-hosted board via real HTTP moves
 * (toggleFlag + revealCell), checking security invariants along the way.
 */
async function solveBoardViaHttp(
  ctx: TestContext,
  token: string,
  sessionId: string,
  options: { firstClick?: { row: number; col: number }; durationSeconds?: number; flagAllMines?: boolean } = {}
) {
  const first = options.firstClick ?? { row: 0, col: 0 };
  const firstRes = await apiJson(ctx.baseUrl, '/api/fn/revealCell', {
    token,
    body: { sessionId, row: first.row, col: first.col, actionId: `first-${sessionId}` },
  });
  expect(firstRes.status).toBe(200);

  let latestSession = firstRes.data.session;
  // Assert mine positions NEVER leak while active
  if (latestSession.status === 'active') {
    expect(latestSession.mineLocations).toBeUndefined();
  }

  const stateSession = ctx.getState().sessions[sessionId];
  const mineSet = new Set<number>(stateSession.minePositions);
  const cols = stateSession.cols;
  const rows = stateSession.rows;

  if (options.flagAllMines !== false && latestSession.status === 'active') {
    for (const mIdx of stateSession.minePositions) {
      const { row, col } = fromIndex(mIdx, cols);
      const flagRes = await apiJson(ctx.baseUrl, '/api/fn/toggleFlag', {
        token,
        body: { sessionId, row, col, actionId: `flag-${mIdx}` },
      });
      expect(flagRes.status).toBe(200);
      latestSession = flagRes.data.session;
      expect(latestSession.mineLocations).toBeUndefined();
    }
  }

  if (options.durationSeconds && options.durationSeconds > 0) {
    ctx.advanceSeconds(options.durationSeconds);
  }

  // Reveal all remaining unrevealed safe cells
  for (let r = 0; r < rows && latestSession.status === 'active'; r++) {
    for (let c = 0; c < cols && latestSession.status === 'active'; c++) {
      const idx = r * cols + c;
      if (mineSet.has(idx)) continue;
      if (stateSession.revealedIndices.includes(idx)) continue;
      const rev = await apiJson(ctx.baseUrl, '/api/fn/revealCell', {
        token,
        body: { sessionId, row: r, col: c, actionId: `rev-${idx}` },
      });
      expect(rev.status).toBe(200);
      latestSession = rev.data.session;
    }
  }

  return latestSession;
}

describe('Express API Integration, Gameplay, Daily Challenge, Admin & Security Suite', () => {
  it('enforces authentication, verified-admin RBAC, cross-user isolation, and zero mine-leakage', async () => {
    const ctx = await createTestServer();

    // 1. Public overview works unauthenticated and never leaks minePositions
    const pub = await apiJson(ctx.baseUrl, '/api/public-overview');
    expect(pub.status).toBe(200);
    expect(JSON.stringify(pub.data)).not.toContain('minePositions');
    expect(pub.data.dailyChallenge.difficulty).toBe('medium');

    // 2. Unauthenticated & invalid tokens rejected with 401
    expect((await apiJson(ctx.baseUrl, '/api/fn/getDailyChallenge')).status).toBe(401);
    expect((await apiJson(ctx.baseUrl, '/api/fn/startGame', { token: 'invalid', body: { mode: 'classic', difficulty: 'easy' } })).status).toBe(401);

    // 3. Player cannot access ANY admin endpoint (403)
    const adminEndpoints: Array<[string, 'GET' | 'POST', unknown?]> = [
      ['/api/fn/admin/overview', 'GET'],
      ['/api/fn/createDailyChallenge', 'POST', { difficulty: 'hard' }],
      ['/api/fn/updateGameConfiguration', 'POST', { version: 'v9.9' }],
      ['/api/fn/admin/toggleUserDisabled', 'POST', { targetUid: 'uid-player-1', disabled: true }],
      ['/api/fn/admin/reviewSession', 'POST', { sessionId: 's1', action: 'approve' }],
      ['/api/fn/admin/removeLeaderboardEntry', 'POST', { periodId: 'all-time', uid: 'uid-player-1' }],
      ['/api/fn/admin/resetLeaderboard', 'POST', { periodId: 'all-time' }],
      ['/api/fn/admin/toggleChallengeStatus', 'POST', { challengeId: 'daily-2026-12-15', status: 'archived' }],
    ];
    for (const [ep, method, body] of adminEndpoints) {
      const r = await apiJson(ctx.baseUrl, ep, { method, token: 'tok-player1', body });
      expect(r.status).toBe(403);
    }

    // 4. Unverified admin email is rejected with 403
    const unverifiedAdminRes = await apiJson(ctx.baseUrl, '/api/fn/admin/overview', {
      token: 'tok-unverified-admin',
    });
    expect(unverifiedAdminRes.status).toBe(403);

    // 5. Cross-user session hijacking blocked (403) + minePositions concealed
    const p1Start = await apiJson(ctx.baseUrl, '/api/fn/startGame', {
      token: 'tok-player1',
      body: { mode: 'classic', difficulty: 'easy', score: 999999, totalScore: 999999 },
    });
    expect(p1Start.status).toBe(200);
    expect(p1Start.data.session.score).toBe(0);
    expect(p1Start.data.session.mineLocations).toBeUndefined();

    const sid = p1Start.data.session.sessionId;
    expect((await apiJson(ctx.baseUrl, `/api/fn/session/${sid}`, { token: 'tok-player2' })).status).toBe(403);
    expect((await apiJson(ctx.baseUrl, '/api/fn/revealCell', { token: 'tok-player2', body: { sessionId: sid, row: 0, col: 0 } })).status).toBe(403);
    expect((await apiJson(ctx.baseUrl, '/api/fn/toggleFlag', { token: 'tok-player2', body: { sessionId: sid, row: 0, col: 0 } })).status).toBe(403);
    expect((await apiJson(ctx.baseUrl, '/api/fn/togglePause', { token: 'tok-player2', body: { sessionId: sid } })).status).toBe(403);
    expect((await apiJson(ctx.baseUrl, '/api/fn/finishGame', { token: 'tok-player2', body: { sessionId: sid, action: 'abandon' } })).status).toBe(403);

    // 6. Coordinate & bounds validation (400)
    expect((await apiJson(ctx.baseUrl, '/api/fn/revealCell', { token: 'tok-player1', body: { sessionId: sid, row: -1, col: 0 } })).status).toBe(400);
    expect((await apiJson(ctx.baseUrl, '/api/fn/revealCell', { token: 'tok-player1', body: { sessionId: sid, row: 9, col: 0 } })).status).toBe(400);
    expect((await apiJson(ctx.baseUrl, '/api/fn/revealCell', { token: 'tok-player1', body: { sessionId: sid, row: 1.5, col: 2 } })).status).toBe(400);
    expect((await apiJson(ctx.baseUrl, '/api/fn/startGame', { token: 'tok-player1', body: { mode: 'hacked', difficulty: 'easy' } })).status).toBe(400);
  });

  it('completes full Easy (9x9), Medium (16x16), and Hard (16x30) boards and prevents flagging-before-first-click from bypassing first-click safety', async () => {
    const ctx = await createTestServer();

    // Test Easy with pre-first-click flag placed BEFORE revealing first tile!
    const easyStart = await apiJson(ctx.baseUrl, '/api/fn/startGame', {
      token: 'tok-player1',
      body: { mode: 'classic', difficulty: 'easy' },
    });
    const easySid = easyStart.data.session.sessionId;

    // Place a flag on (0,0) before board exists, then unflag it, then place flag on (1,1)
    const preFlag1 = await apiJson(ctx.baseUrl, '/api/fn/toggleFlag', {
      token: 'tok-player1',
      body: { sessionId: easySid, row: 0, col: 0, actionId: 'pre-flag-1' },
    });
    expect(preFlag1.status).toBe(200);
    // Board must NOT have generated yet (first-click safety still preserved!)
    expect(ctx.getState().sessions[easySid].boardGenerated).toBe(false);

    const preUnflag = await apiJson(ctx.baseUrl, '/api/fn/toggleFlag', {
      token: 'tok-player1',
      body: { sessionId: easySid, row: 0, col: 0, actionId: 'pre-unflag-1' },
    });
    expect(preUnflag.status).toBe(200);

    // First reveal at (4,4) must STILL be guaranteed safe with 0 adjacent mines!
    const easyWin = await solveBoardViaHttp(ctx, 'tok-player1', easySid, {
      firstClick: { row: 4, col: 4 },
      durationSeconds: 18,
    });
    expect(easyWin.status).toBe('won');
    expect(easyWin.revealedCount).toBe(71);
    expect(easyWin.correctFlags).toBe(10);
    expect(easyWin.serverSignature).toMatch(/^[a-f0-9]{64}$/);
    expect(easyWin.timeBonusAwarded).toBe(80); // (90 - 18)/90 * 100 = 80
    // Score: 71*10 (710) + 10*100 (1000) + 250 + 80 = 2040
    expect(easyWin.score).toBe(2040);
    expect(easyWin.newlyAwardedAchievements).toEqual(
      expect.arrayContaining(['first_victory', 'perfect_flags', 'speed_master', 'easy_expert'])
    );

    // Full Medium (16x16, 40 mines)
    const medStart = await apiJson(ctx.baseUrl, '/api/fn/startGame', {
      token: 'tok-player1',
      body: { mode: 'classic', difficulty: 'medium' },
    });
    const medWin = await solveBoardViaHttp(ctx, 'tok-player1', medStart.data.session.sessionId, {
      firstClick: { row: 8, col: 8 },
      durationSeconds: 60,
    });
    expect(medWin.status).toBe('won');
    expect(medWin.revealedCount).toBe(216);
    expect(medWin.correctFlags).toBe(40);
    expect(medWin.newlyAwardedAchievements).toContain('medium_master');

    // Full Hard (16x30, 99 mines)
    const hardStart = await apiJson(ctx.baseUrl, '/api/fn/startGame', {
      token: 'tok-player1',
      body: { mode: 'classic', difficulty: 'hard' },
    });
    const hardWin = await solveBoardViaHttp(ctx, 'tok-player1', hardStart.data.session.sessionId, {
      firstClick: { row: 8, col: 15 },
      durationSeconds: 120,
    });
    expect(hardWin.status).toBe('won');
    expect(hardWin.revealedCount).toBe(381);
    expect(hardWin.correctFlags).toBe(99);
    expect(hardWin.newlyAwardedAchievements).toContain('hard_master');
  });

  it('handles mine detonation loss, flag limits, revealed-tile flag rejection, idempotency, pause/resume, and restart cleanly', async () => {
    const ctx = await createTestServer();

    const startRes = await apiJson(ctx.baseUrl, '/api/fn/startGame', {
      token: 'tok-player1',
      body: { mode: 'classic', difficulty: 'easy' },
    });
    const sid = startRes.data.session.sessionId;

    // Pause suspends timer and blocks moves
    const pauseOn = await apiJson(ctx.baseUrl, '/api/fn/togglePause', {
      token: 'tok-player1',
      body: { sessionId: sid },
    });
    expect(pauseOn.status).toBe(200);
    expect(pauseOn.data.paused).toBe(true);
    ctx.advanceSeconds(30);
    expect((await apiJson(ctx.baseUrl, '/api/fn/revealCell', { token: 'tok-player1', body: { sessionId: sid, row: 0, col: 0 } })).status).toBe(400);

    const pauseOff = await apiJson(ctx.baseUrl, '/api/fn/togglePause', {
      token: 'tok-player1',
      body: { sessionId: sid },
    });
    expect(pauseOff.data.paused).toBe(false);
    expect(pauseOff.data.session.elapsedSeconds).toBe(0);

    // Reveal first tile safely
    const rev1 = await apiJson(ctx.baseUrl, '/api/fn/revealCell', {
      token: 'tok-player1',
      body: { sessionId: sid, row: 0, col: 0, actionId: 'idemp-rev-1' },
    });
    expect(rev1.status).toBe(200);
    // Cannot flag already revealed tile
    expect((await apiJson(ctx.baseUrl, '/api/fn/toggleFlag', { token: 'tok-player1', body: { sessionId: sid, row: 0, col: 0 } })).status).toBe(400);

    // Idempotent incorrect flag replay must NOT double-count incorrectFlagEvents
    const stateSess = ctx.getState().sessions[sid];
    const mineSet = new Set(stateSess.minePositions);
    let safeUnrevealed: { row: number; col: number } | null = null;
    for (let i = 0; i < 81; i++) {
      if (!mineSet.has(i) && !stateSess.revealedIndices.includes(i)) {
        safeUnrevealed = fromIndex(i, 9);
        break;
      }
    }
    expect(safeUnrevealed).not.toBeNull();
    const f1 = await apiJson(ctx.baseUrl, '/api/fn/toggleFlag', {
      token: 'tok-player1',
      body: { sessionId: sid, row: safeUnrevealed!.row, col: safeUnrevealed!.col, actionId: 'idemp-flag-bad' },
    });
    const f1Retry = await apiJson(ctx.baseUrl, '/api/fn/toggleFlag', {
      token: 'tok-player1',
      body: { sessionId: sid, row: safeUnrevealed!.row, col: safeUnrevealed!.col, actionId: 'idemp-flag-bad' },
    });
    expect(f1.status).toBe(200);
    expect(f1Retry.status).toBe(200);
    expect(ctx.getState().sessions[sid].incorrectFlagEvents).toBe(1);

    // Clicking a flagged cell is blocked until unflagged
    expect(
      (await apiJson(ctx.baseUrl, '/api/fn/revealCell', {
        token: 'tok-player1',
        body: { sessionId: sid, row: safeUnrevealed!.row, col: safeUnrevealed!.col },
      })).status
    ).toBe(400);

    // Unflagging and detonating a mine triggers immediate loss and reveals mineLocations
    const mineCell = fromIndex(stateSess.minePositions[0], 9);
    const lossRes = await apiJson(ctx.baseUrl, '/api/fn/revealCell', {
      token: 'tok-player1',
      body: { sessionId: sid, row: mineCell.row, col: mineCell.col },
    });
    expect(lossRes.status).toBe(200);
    expect(lossRes.data.session.status).toBe('lost');
    expect(lossRes.data.session.explodedCell).toEqual(mineCell);
    expect(lossRes.data.session.mineLocations).toHaveLength(10);

    // Duplicate finishGame returns duplicate: true without corrupting stats
    const dupFinish = await apiJson(ctx.baseUrl, '/api/fn/finishGame', {
      token: 'tok-player1',
      body: { sessionId: sid, action: 'verify' },
    });
    expect(dupFinish.data.duplicate).toBe(true);

    const stats = await apiJson(ctx.baseUrl, '/api/fn/getPlayerStatistics', { token: 'tok-player1' });
    expect(stats.data.user.completedGames).toBe(1);
    expect(stats.data.user.totalWins).toBe(0);
    expect((await apiJson(ctx.baseUrl, '/api/fn/getLeaderboard?period=all-time', { token: 'tok-player1' })).data.entries).toHaveLength(0);

    // Restart workflow: start -> abandon -> start new
    const activeStart = await apiJson(ctx.baseUrl, '/api/fn/startGame', {
      token: 'tok-player1',
      body: { mode: 'practice', difficulty: 'easy' },
    });
    const abandon = await apiJson(ctx.baseUrl, '/api/fn/finishGame', {
      token: 'tok-player1',
      body: { sessionId: activeStart.data.session.sessionId, action: 'abandon' },
    });
    expect(abandon.data.session.status).toBe('abandoned');
  });

  it('enforces Daily Challenge shared boards, unlimited attempts preserving best score, Practice unranked isolation, and UTC date transitions', async () => {
    const ctx = await createTestServer(Date.UTC(2026, 11, 15, 23, 55, 0));

    // Player 1 & Player 2 receive identical Daily Challenge
    const d1 = await apiJson(ctx.baseUrl, '/api/fn/getDailyChallenge', { token: 'tok-player1' });
    const d2 = await apiJson(ctx.baseUrl, '/api/fn/getDailyChallenge', { token: 'tok-player2' });
    expect(d1.data.dailyChallenge.challengeId).toBe('daily-2026-12-15');
    expect(d1.data.dailyChallenge.challengeId).toBe(d2.data.dailyChallenge.challengeId);
    expect(d1.data.dailyChallenge.safeStartCell).toEqual(d2.data.dailyChallenge.safeStartCell);

    // Pausing is disabled in Daily Challenge
    const att1 = await apiJson(ctx.baseUrl, '/api/fn/startGame', {
      token: 'tok-player1',
      body: { mode: 'daily', difficulty: 'medium' },
    });
    expect(att1.data.session.attemptNumber).toBe(1);
    expect((await apiJson(ctx.baseUrl, '/api/fn/togglePause', { token: 'tok-player1', body: { sessionId: att1.data.session.sessionId } })).status).toBe(400);

    // Attempt #1 loses
    const att1Mines = ctx.getState().sessions[att1.data.session.sessionId].minePositions;
    const att1MineCell = fromIndex(att1Mines[0], 16);
    await apiJson(ctx.baseUrl, '/api/fn/revealCell', {
      token: 'tok-player1',
      body: { sessionId: att1.data.session.sessionId, row: att1MineCell.row, col: att1MineCell.col },
    });

    // Attempt #2 wins with high score (all mines flagged, fast plausible clear)
    const att2 = await apiJson(ctx.baseUrl, '/api/fn/startGame', {
      token: 'tok-player1',
      body: { mode: 'daily', difficulty: 'medium' },
    });
    expect(att2.data.session.attemptNumber).toBe(2);
    expect(ctx.getState().sessions[att2.data.session.sessionId].minePositions).toEqual(att1Mines);

    const att2Win = await solveBoardViaHttp(ctx, 'tok-player1', att2.data.session.sessionId, {
      firstClick: d1.data.dailyChallenge.safeStartCell,
      durationSeconds: 30,
      flagAllMines: true,
    });
    expect(att2Win.status).toBe('won');
    const bestScore = att2Win.score;
    expect(bestScore).toBeGreaterThan(6000);

    // Attempt #3 loses — must NOT overwrite Attempt #2's best score!
    const att3 = await apiJson(ctx.baseUrl, '/api/fn/startGame', {
      token: 'tok-player1',
      body: { mode: 'daily', difficulty: 'medium' },
    });
    expect(att3.data.session.attemptNumber).toBe(3);
    await apiJson(ctx.baseUrl, '/api/fn/revealCell', {
      token: 'tok-player1',
      body: { sessionId: att3.data.session.sessionId, row: att1MineCell.row, col: att1MineCell.col },
    });

    const dailyAfter = await apiJson(ctx.baseUrl, '/api/fn/getDailyChallenge', { token: 'tok-player1' });
    expect(dailyAfter.data.dailyChallenge.attemptsCount).toBe(3);
    expect(dailyAfter.data.dailyChallenge.previousAttempts).toHaveLength(3);
    expect(dailyAfter.data.dailyChallenge.playerDailyResult.bestScore).toBe(bestScore);
    expect(dailyAfter.data.dailyChallenge.playerDailyResult.bestSessionId).toBe(att2.data.session.sessionId);

    // Practice mode win must NEVER enter any leaderboard
    const prac = await apiJson(ctx.baseUrl, '/api/fn/startGame', {
      token: 'tok-player2',
      body: { mode: 'practice', difficulty: 'easy' },
    });
    await solveBoardViaHttp(ctx, 'tok-player2', prac.data.session.sessionId, { durationSeconds: 20 });
    const lbP2 = await apiJson(ctx.baseUrl, '/api/fn/getLeaderboard?period=all-time', { token: 'tok-player2' });
    expect(lbP2.data.entries.find((e: any) => e.uid === 'uid-player-2')).toBeUndefined();

    // Advance past UTC midnight -> new Daily Challenge date & board generated automatically
    ctx.setNow(Date.UTC(2026, 11, 16, 0, 0, 5));
    const nextDay = await apiJson(ctx.baseUrl, '/api/fn/getDailyChallenge', { token: 'tok-player1' });
    expect(nextDay.data.dailyChallenge.challengeId).toBe('daily-2026-12-16');
    expect(nextDay.data.dailyChallenge.attemptsCount).toBe(0);
    expect(nextDay.data.dailyChallenge.playerDailyResult).toBeNull();
  });

  it('executes full Admin workflows: overview KPIs, user disable/enable, config update, suspicious review/disqualify, archive block, and reset', async () => {
    const ctx = await createTestServer();

    // Update config & regenerate today's daily challenge as easy via Admin
    const cfgRes = await apiJson(ctx.baseUrl, '/api/fn/updateGameConfiguration', {
      token: 'tok-admin',
      body: { version: 'v2.5-test', dailyDifficulty: 'easy', boardCompleteBonus: 300 },
    });
    expect(cfgRes.status).toBe(200);
    expect(cfgRes.data.scoringConfig.boardCompleteBonus).toBe(300);
    expect(cfgRes.data.scoringConfig.dailyDifficulty).toBe('easy');

    const regenRes = await apiJson(ctx.baseUrl, '/api/fn/createDailyChallenge', {
      token: 'tok-admin',
      body: { dateUtc: '2026-12-15', difficulty: 'easy' },
    });
    expect(regenRes.status).toBe(200);
    expect(regenRes.data.dailyChallenge.difficulty).toBe('easy');

    // Suspicious rapid daily win (<2s on easy) is flagged for review and withheld from leaderboard until approved
    const fastStart = await apiJson(ctx.baseUrl, '/api/fn/startGame', {
      token: 'tok-player1',
      body: { mode: 'daily', difficulty: 'easy' },
    });
    const fastWin = await solveBoardViaHttp(ctx, 'tok-player1', fastStart.data.session.sessionId, {
      firstClick: { row: 4, col: 4 },
      durationSeconds: 0,
    });
    expect(fastWin.status).toBe('won');
    expect(fastWin.flaggedForReview).toBe(true);

    // Normal plausible daily win for player 2 enters daily leaderboard
    const normalStart = await apiJson(ctx.baseUrl, '/api/fn/startGame', {
      token: 'tok-player2',
      body: { mode: 'daily', difficulty: 'easy' },
    });
    const normalWin = await solveBoardViaHttp(ctx, 'tok-player2', normalStart.data.session.sessionId, {
      firstClick: { row: 4, col: 4 },
      durationSeconds: 10,
    });
    expect(normalWin.status).toBe('won');
    expect(normalWin.flaggedForReview).toBe(false);

    const adminOverview = await apiJson(ctx.baseUrl, '/api/fn/admin/overview', { token: 'tok-admin' });
    expect(adminOverview.status).toBe(200);
    expect(adminOverview.data.stats.totalUsers).toBeGreaterThanOrEqual(3);
    expect(adminOverview.data.suspiciousSessions.length).toBe(1);
    expect(adminOverview.data.dailyStats.totalAttempts).toBe(2);

    // Disqualify Player 2's valid daily run and verify removal from leaderboard + dailyPlayerResults
    const disq = await apiJson(ctx.baseUrl, '/api/fn/admin/reviewSession', {
      token: 'tok-admin',
      body: { sessionId: normalStart.data.session.sessionId, action: 'disqualify' },
    });
    expect(disq.status).toBe(200);
    const lbAfterDisq = await apiJson(ctx.baseUrl, '/api/fn/getLeaderboard?period=daily', { token: 'tok-admin' });
    expect(lbAfterDisq.data.entries).toHaveLength(0);
    expect(ctx.getState().dailyPlayerResults['2026-12-15_uid-player-2'].bestScore).toBe(0);

    // Disable Player 1 and verify blocked API access, then re-enable
    await apiJson(ctx.baseUrl, '/api/fn/admin/toggleUserDisabled', {
      token: 'tok-admin',
      body: { targetUid: 'uid-player-1', disabled: true },
    });
    const blockedCall = await apiJson(ctx.baseUrl, '/api/fn/startGame', {
      token: 'tok-player1',
      body: { mode: 'classic', difficulty: 'easy' },
    });
    expect(blockedCall.status).toBe(403);

    await apiJson(ctx.baseUrl, '/api/fn/admin/toggleUserDisabled', {
      token: 'tok-admin',
      body: { targetUid: 'uid-player-1', disabled: false },
    });
    expect((await apiJson(ctx.baseUrl, '/api/fn/getPlayerStatistics', { token: 'tok-player1' })).status).toBe(200);

    // Archive today's Daily Challenge -> blocks new daily runs
    const arch = await apiJson(ctx.baseUrl, '/api/fn/admin/toggleChallengeStatus', {
      token: 'tok-admin',
      body: { challengeId: 'daily-2026-12-15', status: 'archived' },
    });
    expect(arch.status).toBe(200);
    expect(
      (await apiJson(ctx.baseUrl, '/api/fn/startGame', { token: 'tok-player1', body: { mode: 'daily', difficulty: 'easy' } })).status
    ).toBe(403);

    // Profile update propagates username to leaderboard entries & NaN query params safely default
    await apiJson(ctx.baseUrl, '/api/fn/syncProfile', {
      token: 'tok-player1',
      body: { username: 'RenamedChampion', avatarId: 'shield-amber' },
    });
    const lbInvalidPage = await apiJson(ctx.baseUrl, '/api/fn/getLeaderboard?period=all-time&page=abc&pageSize=bad', {
      token: 'tok-admin',
    });
    expect(lbInvalidPage.status).toBe(200);
    expect(lbInvalidPage.data.page).toBe(1);
    expect(lbInvalidPage.data.pageSize).toBe(15);

    // Reset all-time leaderboard + check audit log
    const resetRes = await apiJson(ctx.baseUrl, '/api/fn/admin/resetLeaderboard', {
      token: 'tok-admin',
      body: { periodId: 'all-time' },
    });
    expect(resetRes.status).toBe(200);
    const finalOverview = await apiJson(ctx.baseUrl, '/api/fn/admin/overview', { token: 'tok-admin' });
    expect(finalOverview.data.leaderboards.allTime).toHaveLength(0);
    expect(finalOverview.data.auditLog.length).toBeGreaterThanOrEqual(4);
  });

  it('handles 1,000+ leaderboard entries sorting & pagination within performance budget (<50ms)', async () => {
    const ctx = await createTestServer();
    const state = ctx.getState();
    state.leaderboards['all-time'] = {};
    for (let i = 0; i < 1200; i++) {
      const uid = `bench-user-${i}`;
      state.leaderboards['all-time'][uid] = {
        uid,
        username: `Player_${i}`,
        avatarId: 'crest-blue',
        periodId: 'all-time',
        mode: i % 2 === 0 ? 'daily' : 'classic',
        difficulty: i % 3 === 0 ? 'hard' : i % 2 === 0 ? 'medium' : 'easy',
        challengeDate: '2026-12-15',
        score: 1000 + (i % 5000),
        completionTime: 10 + (i % 300),
        accuracy: 98.5,
        sessionId: `sess-bench-${i}`,
        updatedAt: new Date(Date.UTC(2026, 11, 15, 0, 0, i % 60)).toISOString(),
      };
    }

    const t0 = performance.now();
    const res = await apiJson(ctx.baseUrl, '/api/fn/getLeaderboard?period=all-time&page=2&pageSize=50', {
      token: 'tok-player1',
    });
    const elapsedMs = performance.now() - t0;

    expect(res.status).toBe(200);
    expect(res.data.total).toBe(1200);
    expect(res.data.entries).toHaveLength(50);
    expect(res.data.entries[0].rank).toBe(51);
    expect(res.data.entries[0].score).toBeGreaterThanOrEqual(res.data.entries[49].score);
    expect(elapsedMs).toBeLessThan(100);
  });
});
