import { auth } from '../lib/firebase';
import type {
  Difficulty,
  GameHistoryRecord,
  GameMode,
  GameSessionClientView,
  LeaderboardEntry,
  LeaderboardPeriod,
  PublicDailyChallenge,
  ScoringConfig,
  UserProfile,
} from '../types/game';

function createActionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `act_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in with Google to continue.');
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

async function fetchWithRetry<T>(
  url: string,
  init: RequestInit = {},
  retries = 2
): Promise<T> {
  let lastError: Error | null = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetch(url, init);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const msg = typeof data?.error === 'string' ? data.error : `Request failed (${response.status})`;
        const err = new Error(msg) as Error & { status?: number; payload?: unknown };
        err.status = response.status;
        err.payload = data;
        throw err;
      }
      return data as T;
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status && status >= 400 && status < 500) {
        throw err;
      }
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
      }
    }
  }
  throw lastError || new Error('Network error');
}

export interface PublicOverviewResponse {
  dailyChallenge: PublicDailyChallenge;
  topAllTime: LeaderboardEntry[];
  topDaily: LeaderboardEntry[];
  scoringConfig: ScoringConfig;
  totalPlayers: number;
  totalCompletedGames: number;
}

export async function fetchPublicOverview(): Promise<PublicOverviewResponse> {
  return fetchWithRetry<PublicOverviewResponse>('/api/public-overview');
}

export async function getDailyChallengeApi(): Promise<{
  dailyChallenge: PublicDailyChallenge;
  scoringConfig: ScoringConfig;
}> {
  const headers = await getAuthHeaders();
  return fetchWithRetry('/api/fn/getDailyChallenge', { headers });
}

export async function syncProfileApi(username?: string, avatarId?: string): Promise<{
  user: UserProfile;
  isAdmin: boolean;
}> {
  const headers = await getAuthHeaders();
  return fetchWithRetry('/api/fn/syncProfile', {
    method: 'POST',
    headers,
    body: JSON.stringify({ username, avatarId }),
  });
}

export async function startGameApi(mode: GameMode, difficulty: Difficulty): Promise<{
  session: GameSessionClientView;
}> {
  const headers = await getAuthHeaders();
  return fetchWithRetry('/api/fn/startGame', {
    method: 'POST',
    headers,
    body: JSON.stringify({ mode, difficulty }),
  });
}

export async function getSessionApi(sessionId: string): Promise<{
  session: GameSessionClientView;
}> {
  const headers = await getAuthHeaders();
  return fetchWithRetry(`/api/fn/session/${encodeURIComponent(sessionId)}`, { headers });
}

export async function revealCellApi(sessionId: string, row: number, col: number): Promise<{
  session: GameSessionClientView;
  newlyRevealed: Array<{ row: number; col: number; adjacent: number }>;
}> {
  const headers = await getAuthHeaders();
  return fetchWithRetry('/api/fn/revealCell', {
    method: 'POST',
    headers,
    body: JSON.stringify({ sessionId, row, col, actionId: createActionId() }),
  });
}

export async function toggleFlagApi(sessionId: string, row: number, col: number): Promise<{
  session: GameSessionClientView;
}> {
  const headers = await getAuthHeaders();
  return fetchWithRetry('/api/fn/toggleFlag', {
    method: 'POST',
    headers,
    body: JSON.stringify({ sessionId, row, col, actionId: createActionId() }),
  });
}

export async function togglePauseApi(sessionId: string): Promise<{
  paused: boolean;
  session: GameSessionClientView;
}> {
  const headers = await getAuthHeaders();
  return fetchWithRetry('/api/fn/togglePause', {
    method: 'POST',
    headers,
    body: JSON.stringify({ sessionId }),
  });
}

export async function finishGameApi(sessionId: string, action: 'abandon' | 'verify'): Promise<{
  duplicate?: boolean;
  session: GameSessionClientView;
}> {
  const headers = await getAuthHeaders();
  return fetchWithRetry('/api/fn/finishGame', {
    method: 'POST',
    headers,
    body: JSON.stringify({ sessionId, action }),
  });
}

export async function getLeaderboardApi(
  period: LeaderboardPeriod,
  difficulty: Difficulty | 'all' = 'all',
  page = 1,
  pageSize = 15
): Promise<{
  periodId: string;
  entries: LeaderboardEntry[];
  total: number;
  page: number;
  pageSize: number;
  currentUserEntry: LeaderboardEntry | null;
}> {
  const headers = await getAuthHeaders();
  const params = new URLSearchParams({
    period,
    difficulty,
    page: String(page),
    pageSize: String(pageSize),
  });
  return fetchWithRetry(`/api/fn/getLeaderboard?${params.toString()}`, { headers });
}

export async function getPlayerStatisticsApi(): Promise<{
  user: UserProfile;
  history: GameHistoryRecord[];
  globalRank: number | null;
  isAdmin: boolean;
}> {
  const headers = await getAuthHeaders();
  return fetchWithRetry('/api/fn/getPlayerStatistics', { headers });
}

export interface AdminChallengeSummary extends PublicDailyChallenge {
  winsCount?: number;
  lossesCount?: number;
  topScore?: number;
}

export interface AdminOverviewResponse {
  stats: {
    totalUsers: number;
    dailyActiveUsers: number;
    weeklyActiveUsers: number;
    totalGames: number;
    completedGames: number;
    failedGames: number;
    activeGames: number;
    averageScore: number;
    dailyParticipation: number;
    difficultyDistribution: {
      easy: number;
      medium: number;
      hard: number;
    };
  };
  dailyStats: {
    challengeId: string;
    dateUtc: string;
    difficulty: Difficulty;
    totalAttempts: number;
    uniquePlayers: number;
    wins: number;
    losses: number;
    topScore: number;
  };
  users: Array<UserProfile & { email?: string; lastActiveAt?: string }>;
  suspiciousSessions: Array<{
    sessionId: string;
    uid: string;
    username: string;
    mode: GameMode;
    difficulty: Difficulty;
    score: number;
    elapsedSeconds: number;
    status: string;
    reviewNote: string;
    completedAt: string | null;
  }>;
  challenges: AdminChallengeSummary[];
  scoringConfig: ScoringConfig;
  leaderboardPreview: LeaderboardEntry[];
  leaderboards: {
    dailyPeriodId: string;
    weeklyPeriodId: string;
    daily: LeaderboardEntry[];
    weekly: LeaderboardEntry[];
    allTime: LeaderboardEntry[];
  };
  auditLog: Array<{
    id: string;
    adminUid: string;
    adminEmail: string;
    action: string;
    target: string;
    timestamp: string;
  }>;
}

export async function getAdminOverviewApi(): Promise<AdminOverviewResponse> {
  const headers = await getAuthHeaders();
  return fetchWithRetry('/api/fn/admin/overview', { headers });
}

export async function createDailyChallengeApi(
  dateUtc?: string,
  difficulty?: Difficulty
): Promise<{ dailyChallenge: PublicDailyChallenge }> {
  const headers = await getAuthHeaders();
  return fetchWithRetry('/api/fn/createDailyChallenge', {
    method: 'POST',
    headers,
    body: JSON.stringify({ dateUtc, difficulty }),
  });
}

export async function updateGameConfigurationApi(
  config: Partial<ScoringConfig>
): Promise<{ scoringConfig: ScoringConfig }> {
  const headers = await getAuthHeaders();
  return fetchWithRetry('/api/fn/updateGameConfiguration', {
    method: 'POST',
    headers,
    body: JSON.stringify(config),
  });
}

export async function toggleUserDisabledApi(targetUid: string, disabled: boolean): Promise<void> {
  const headers = await getAuthHeaders();
  await fetchWithRetry('/api/fn/admin/toggleUserDisabled', {
    method: 'POST',
    headers,
    body: JSON.stringify({ targetUid, disabled }),
  });
}

export async function reviewSessionApi(
  sessionId: string,
  action: 'approve' | 'disqualify'
): Promise<void> {
  const headers = await getAuthHeaders();
  await fetchWithRetry('/api/fn/admin/reviewSession', {
    method: 'POST',
    headers,
    body: JSON.stringify({ sessionId, action }),
  });
}

export async function removeLeaderboardEntryApi(periodId: string, uid: string): Promise<void> {
  const headers = await getAuthHeaders();
  await fetchWithRetry('/api/fn/admin/removeLeaderboardEntry', {
    method: 'POST',
    headers,
    body: JSON.stringify({ periodId, uid }),
  });
}

export async function resetLeaderboardApi(periodId: string): Promise<void> {
  const headers = await getAuthHeaders();
  await fetchWithRetry('/api/fn/admin/resetLeaderboard', {
    method: 'POST',
    headers,
    body: JSON.stringify({ periodId }),
  });
}

export async function toggleChallengeStatusApi(
  challengeId: string,
  status: 'active' | 'archived'
): Promise<{ dailyChallenge: PublicDailyChallenge }> {
  const headers = await getAuthHeaders();
  return fetchWithRetry('/api/fn/admin/toggleChallengeStatus', {
    method: 'POST',
    headers,
    body: JSON.stringify({ challengeId, status }),
  });
}
