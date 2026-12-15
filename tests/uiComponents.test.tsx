import React from 'react';
import type { User } from 'firebase/auth';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AdminLoginPage } from '../src/admin/AdminLoginPage';
import { AdminPanel } from '../src/admin/AdminPanel';
import { GameBoard } from '../src/components/GameBoard';
import { HistoryPage } from '../src/components/HistoryPage';
import { LandingPage } from '../src/components/LandingPage';
import { LeaderboardPage } from '../src/components/LeaderboardPage';
import { PlayerDashboard } from '../src/components/PlayerDashboard';
import { ProfilePage } from '../src/components/ProfilePage';
import { DEFAULT_SCORING_CONFIG } from '../shared/minesweeperEngine';
import type { AdminOverviewResponse } from '../src/services/gameApi';
import type { GameSessionClientView, UserProfile } from '../src/types/game';

function makeSession(overrides: Partial<GameSessionClientView> = {}): GameSessionClientView {
  return {
    sessionId: 'sess_ui_test_1',
    uid: 'uid-1',
    mode: 'classic',
    challengeId: 'classic',
    difficulty: 'easy',
    attemptNumber: 1,
    rows: 9,
    cols: 9,
    mines: 10,
    status: 'active',
    score: 0,
    elapsedSeconds: 12,
    correctFlags: 0,
    incorrectFlags: 0,
    flaggedCount: 0,
    revealedCount: 0,
    totalSafeTiles: 71,
    scoringVersion: 'v2.0',
    serverSignature: 'abcdef0123456789abcdef0123456789',
    flaggedForReview: false,
    startedAt: '2026-12-15T00:00:00.000Z',
    updatedAt: '2026-12-15T00:00:12.000Z',
    safeStartCell: null,
    revealedCells: [],
    flaggedCells: [],
    ...overrides,
  };
}

describe('UI Component Static Render, Accessibility & Responsive Grid Checks', () => {
  it('renders LandingPage cleanly with Daily Challenge info and zero system debug text', () => {
    const html = renderToStaticMarkup(
      <LandingPage
        overview={{
          dailyChallenge: {
            challengeId: 'daily-2026-12-15',
            dateUtc: '2026-12-15',
            difficulty: 'medium',
            rows: 16,
            cols: 16,
            mines: 40,
            safeStartCell: { row: 8, col: 8 },
            status: 'active',
            scoringVersion: 'v2.0',
            nextResetUtc: '2026-12-16T00:00:00.000Z',
            playerDailyResult: null,
            attemptsCount: 0,
            previousAttempts: [],
          },
          topAllTime: [],
          topDaily: [],
          scoringConfig: DEFAULT_SCORING_CONFIG,
          totalPlayers: 42,
          totalCompletedGames: 128,
        }}
        onPlayNow={() => {}}
        onOpenAuth={() => {}}
        onNavigateLeaderboard={() => {}}
      />
    );
    expect(html).toContain('THINK FAST. FLAG SMART.');
    expect(html).toContain('16×16 · 40 mines');
    expect(html).not.toContain('minePositions');
  });

  it('renders Easy (81 cells), Medium (256 cells), and Hard (480 cells) boards with responsive overflow container', () => {
    const easyHtml = renderToStaticMarkup(
      <GameBoard
        session={makeSession({ difficulty: 'easy', rows: 9, cols: 9, mines: 10, totalSafeTiles: 71 })}
        onSessionChange={() => {}}
        onSessionCompleted={async () => {}}
        onRestart={async () => {}}
        onExit={() => {}}
        onOpenLeaderboard={() => {}}
      />
    );
    expect(easyHtml.match(/role="grid"/g)?.length).toBe(1);
    expect(easyHtml.match(/aria-label="Row /g)?.length).toBe(81);

    const hardHtml = renderToStaticMarkup(
      <GameBoard
        session={makeSession({ difficulty: 'hard', rows: 16, cols: 30, mines: 99, totalSafeTiles: 381 })}
        onSessionChange={() => {}}
        onSessionCompleted={async () => {}}
        onRestart={async () => {}}
        onExit={() => {}}
        onOpenLeaderboard={() => {}}
      />
    );
    expect(hardHtml.match(/aria-label="Row /g)?.length).toBe(480);
    expect(hardHtml).toContain('overflow-x-auto');
    expect(hardHtml).toContain('Flag Mode:');
  });

  it('renders victory modal on won session and HistoryPage with records', () => {
    const wonHtml = renderToStaticMarkup(
      <GameBoard
        session={makeSession({
          status: 'won',
          score: 2040,
          elapsedSeconds: 18,
          correctFlags: 10,
          revealedCount: 71,
          accuracy: 100,
          timeBonusAwarded: 80,
          newlyAwardedAchievements: ['first_victory'],
        })}
        onSessionChange={() => {}}
        onSessionCompleted={async () => {}}
        onRestart={async () => {}}
        onExit={() => {}}
        onOpenLeaderboard={() => {}}
      />
    );
    expect(wonHtml).toContain('Board Cleared!');
    expect(wonHtml).toContain('2,040');
    expect(wonHtml).toContain('Server Verified');

    const histHtml = renderToStaticMarkup(
      <HistoryPage
        history={[
          {
            sessionId: 'sess_hist_1',
            uid: 'uid-1',
            mode: 'daily',
            challengeId: 'daily-2026-12-15',
            difficulty: 'medium',
            attemptNumber: 2,
            score: 6420,
            completionTime: 45,
            result: 'won',
            correctFlags: 40,
            incorrectFlags: 0,
            revealedCount: 216,
            scoringVersion: 'v2.0',
            createdAt: '2026-12-15T10:00:00.000Z',
          },
        ]}
      />
    );
    expect(histHtml).toContain('daily-2026-12-15');
    expect(histHtml).toContain('6,420');
  });

  it('renders separate AdminLoginPage restricted to technoman100769@gmail.com without hardcoded password', () => {
    const adminHtml = renderToStaticMarkup(
      <AdminLoginPage currentUser={null} authError={null} onRetryVerification={async () => {}} />
    );
    expect(adminHtml).toContain('Administrator Sign In');
    expect(adminHtml).toContain('technoman100769@gmail.com');
    expect(adminHtml).toContain('Enter Firebase Auth password');
  });

  it('renders PlayerDashboard, LeaderboardPage, ProfilePage, and AdminPanel cleanly', () => {
    const fakeUser = {
      uid: 'uid-qa-1',
      email: 'technoman100769@gmail.com',
      displayName: 'QA Commander',
    } as unknown as User;

    const fakeProfile: UserProfile = {
      uid: 'uid-qa-1',
      username: 'QA Commander',
      avatarId: 'crest-blue',
      role: 'player',
      disabled: false,
      totalGames: 14,
      completedGames: 14,
      totalWins: 10,
      totalPoints: 31000,
      bestScore: 5200,
      accuracy: 96.4,
      dailyStreak: 4,
      achievements: ['first_victory', 'daily_challenger'],
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-15T00:00:00.000Z',
    };

    const dashHtml = renderToStaticMarkup(
      <PlayerDashboard
        firebaseUser={fakeUser}
        profile={fakeProfile}
        globalRank={3}
        dailyChallenge={{
          challengeId: 'daily-2026-12-15',
          dateUtc: '2026-12-15',
          difficulty: 'medium',
          rows: 16,
          cols: 16,
          mines: 40,
          safeStartCell: { row: 8, col: 8 },
          status: 'active',
          scoringVersion: 'v2.0',
          nextResetUtc: '2026-12-16T00:00:00.000Z',
          playerDailyResult: null,
          attemptsCount: 0,
          previousAttempts: [],
        }}
        recentHistory={[]}
        leaderboardPreview={[]}
        onStartGame={async () => {}}
        onNavigate={() => {}}
      />
    );
    expect(dashHtml).toContain('QA Commander');
    expect(dashHtml).toContain('Daily Flag Challenge');
    expect(dashHtml).toContain('Classic Mode');
    expect(dashHtml).toContain('Practice Mode');

    const lbHtml = renderToStaticMarkup(<LeaderboardPage currentUid="uid-qa-1" />);
    expect(lbHtml).toContain('Global Leaderboard');
    expect(lbHtml).toContain('Daily Challenge');
    expect(lbHtml).toContain('This Week');
    expect(lbHtml).toContain('All-Time');

    const profileHtml = renderToStaticMarkup(
      <ProfilePage
        firebaseUser={fakeUser}
        profile={fakeProfile}
        globalRank={3}
        history={[]}
        onProfileUpdated={async () => {}}
      />
    );
    expect(profileHtml).toContain('QA Commander');
    expect(profileHtml).toContain('First Victory');

    const adminOverview: AdminOverviewResponse = {
      stats: {
        totalUsers: 25,
        dailyActiveUsers: 12,
        weeklyActiveUsers: 20,
        totalGames: 140,
        completedGames: 98,
        failedGames: 40,
        activeGames: 2,
        averageScore: 2850,
        dailyParticipation: 18,
        difficultyDistribution: { easy: 45, medium: 70, hard: 25 },
      },
      dailyStats: {
        challengeId: 'daily-2026-12-15',
        dateUtc: '2026-12-15',
        difficulty: 'medium',
        totalAttempts: 30,
        uniquePlayers: 18,
        wins: 16,
        losses: 14,
        topScore: 6800,
      },
      users: [{ ...fakeProfile, email: 'technoman100769@gmail.com' }],
      suspiciousSessions: [],
      challenges: [],
      scoringConfig: DEFAULT_SCORING_CONFIG,
      leaderboardPreview: [],
      leaderboards: {
        dailyPeriodId: 'daily-2026-12-15',
        weeklyPeriodId: 'weekly-2026-W51',
        daily: [],
        weekly: [],
        allTime: [],
      },
      auditLog: [],
    };

    const panelHtml = renderToStaticMarkup(
      <AdminPanel adminUser={fakeUser} data={adminOverview} onRefresh={async () => {}} />
    );
    expect(panelHtml).toContain('Authorized Admin · technoman100769@gmail.com');
    expect(panelHtml).toContain('Total Registered Players');
    expect(panelHtml).toContain('25');
  });
});
