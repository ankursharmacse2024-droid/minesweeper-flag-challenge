import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  Archive,
  Ban,
  BarChart3,
  Calendar,
  CalendarPlus,
  Check,
  CheckCircle2,
  ExternalLink,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { auth, signOut } from '../lib/firebase';
import {
  adminPublishDailyChallengeToFirestore,
  adminRemoveLeaderboardEntryFromFirestore,
  adminResetLeaderboardInFirestore,
  adminSaveConfigurationToFirestore,
  adminToggleUserDisabledInFirestore,
} from '../services/firestoreService';
import {
  type AdminOverviewResponse,
  createDailyChallengeApi,
  removeLeaderboardEntryApi,
  resetLeaderboardApi,
  reviewSessionApi,
  toggleChallengeStatusApi,
  toggleUserDisabledApi,
  updateGameConfigurationApi,
} from '../services/gameApi';
import type { Difficulty, ScoringConfig } from '../types/game';

type AdminSection = 'overview' | 'daily' | 'leaderboards' | 'players' | 'settings';

interface AdminPanelProps {
  adminUser: User;
  data: AdminOverviewResponse;
  onRefresh: () => Promise<void>;
}

const NAV_ITEMS: Array<{ id: AdminSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'daily', label: 'Daily Challenges', icon: Calendar },
  { id: 'leaderboards', label: 'Leaderboards', icon: Trophy },
  { id: 'players', label: 'Players', icon: Users },
  { id: 'settings', label: 'Settings & Audit', icon: Settings },
];

export function AdminPanel({ adminUser, data, onRefresh }: AdminPanelProps) {
  const [section, setSection] = useState<AdminSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Scoring settings form
  const [configDraft, setConfigDraft] = useState<ScoringConfig>(data.scoringConfig);
  const [savingConfig, setSavingConfig] = useState(false);

  useEffect(() => {
    setConfigDraft(data.scoringConfig);
  }, [data.scoringConfig]);

  // Daily challenge generator
  const [challengeDate, setChallengeDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [challengeDiff, setChallengeDiff] = useState<Difficulty>(data.scoringConfig.dailyDifficulty || 'medium');
  const [creatingChallenge, setCreatingChallenge] = useState(false);

  // Leaderboard management
  const [lbTab, setLbTab] = useState<'allTime' | 'weekly' | 'daily'>('allTime');
  const [confirmResetPeriod, setConfirmResetPeriod] = useState<string | null>(null);

  // Player management
  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'active' | 'disabled'>('all');

  async function triggerRefresh() {
    setRefreshing(true);
    setError(null);
    try {
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to refresh metrics.');
    } finally {
      setRefreshing(false);
    }
  }

  async function handleLogout() {
    await signOut(auth);
  }

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return data.users.filter((u) => {
      if (userFilter === 'active' && u.disabled) return false;
      if (userFilter === 'disabled' && !u.disabled) return false;
      if (!q) return true;
      return (
        u.username.toLowerCase().includes(q) ||
        (u.email && u.email.toLowerCase().includes(q)) ||
        u.uid.toLowerCase().includes(q)
      );
    });
  }, [data.users, userSearch, userFilter]);

  const activeLbPeriodId =
    lbTab === 'daily'
      ? data.leaderboards.dailyPeriodId
      : lbTab === 'weekly'
        ? data.leaderboards.weeklyPeriodId
        : 'all-time';
  const activeLbEntries = data.leaderboards[lbTab];

  const finishedTotal = data.stats.completedGames + data.stats.failedGames;
  const overallWinRate =
    finishedTotal > 0 ? Math.round((data.stats.completedGames / finishedTotal) * 100) : 0;

  const distTotal = Math.max(
    1,
    data.stats.difficultyDistribution.easy +
      data.stats.difficultyDistribution.medium +
      data.stats.difficultyDistribution.hard
  );

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    setSavingConfig(true);
    setError(null);
    setNotice(null);
    try {
      const res = await updateGameConfigurationApi(configDraft);
      if (adminUser.emailVerified) {
        await adminSaveConfigurationToFirestore(adminUser.uid, res.scoringConfig).catch(() => {});
      }
      setConfigDraft(res.scoringConfig);
      setNotice('Difficulty & scoring settings saved.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleCreateChallenge(e: React.FormEvent) {
    e.preventDefault();
    setCreatingChallenge(true);
    setError(null);
    setNotice(null);
    try {
      const res = await createDailyChallengeApi(challengeDate, challengeDiff);
      if (adminUser.emailVerified) {
        await adminPublishDailyChallengeToFirestore(res.dailyChallenge).catch(() => {});
      }
      setNotice(`Daily Challenge ${res.dailyChallenge.challengeId} (${res.dailyChallenge.difficulty}) ready.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create Daily Challenge.');
    } finally {
      setCreatingChallenge(false);
    }
  }

  async function handleToggleChallengeStatus(challengeId: string, nextStatus: 'active' | 'archived') {
    setError(null);
    setNotice(null);
    try {
      const res = await toggleChallengeStatusApi(challengeId, nextStatus);
      if (adminUser.emailVerified) {
        await adminPublishDailyChallengeToFirestore(res.dailyChallenge).catch(() => {});
      }
      setNotice(`Challenge ${challengeId} marked ${nextStatus}.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update challenge status.');
    }
  }

  async function handleToggleUserDisabled(uid: string, nextDisabled: boolean) {
    setError(null);
    setNotice(null);
    try {
      await toggleUserDisabledApi(uid, nextDisabled);
      if (adminUser.emailVerified) {
        await adminToggleUserDisabledInFirestore(uid, nextDisabled).catch(() => {});
      }
      setNotice(nextDisabled ? 'Player account disabled.' : 'Player account re-enabled.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update player status.');
    }
  }

  async function handleRemoveLbEntry(periodId: string, uid: string) {
    setError(null);
    setNotice(null);
    try {
      await removeLeaderboardEntryApi(periodId, uid);
      if (adminUser.emailVerified) {
        await adminRemoveLeaderboardEntryFromFirestore(periodId, uid).catch(() => {});
      }
      setNotice(`Removed entry from ${periodId}.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove leaderboard entry.');
    }
  }

  async function handleResetLeaderboard(periodId: string) {
    setError(null);
    setNotice(null);
    try {
      await resetLeaderboardApi(periodId);
      if (adminUser.emailVerified) {
        await adminResetLeaderboardInFirestore(periodId).catch(() => {});
      }
      setConfirmResetPeriod(null);
      setNotice(`Leaderboard ${periodId} cleared.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset leaderboard.');
    }
  }

  async function handleReviewSession(sessionId: string, action: 'approve' | 'disqualify') {
    setError(null);
    setNotice(null);
    try {
      await reviewSessionApi(sessionId, action);
      setNotice(action === 'approve' ? 'Session verified.' : 'Session disqualified.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to review session.');
    }
  }

  return (
    <div className="min-h-screen bg-[#070B19] text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-slate-800/80 bg-[#0B1120]">
        <div className="h-16 px-5 border-b border-slate-800/80 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-sky-500/15 border border-sky-500/40 flex items-center justify-center text-sky-400">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-white truncate">Admin Console</p>
            <p className="text-[11px] text-cyan-400 truncate">Minesweeper Flag</p>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                  active
                    ? 'bg-sky-500/15 text-sky-400 border border-sky-500/30'
                    : 'text-slate-300 hover:text-white hover:bg-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/80 space-y-3">
          <div className="text-xs">
            <p className="text-slate-500">Signed in as</p>
            <p className="font-mono text-slate-200 truncate">{adminUser.email}</p>
          </div>
          <a
            href="/"
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-300 transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Open Player Game
          </a>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-xs font-semibold text-rose-300 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-16 border-b border-slate-800/80 bg-[#070B19]/95 sticky top-0 z-30 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden p-2 rounded-lg text-slate-300 hover:bg-slate-900"
              aria-label="Toggle admin menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <div>
              <h1 className="text-base sm:text-lg font-bold text-white">
                {NAV_ITEMS.find((n) => n.id === section)?.label}
              </h1>
              <p className="text-[11px] text-slate-400 hidden sm:block">
                Authorized Admin · {adminUser.email}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void triggerRefresh()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-200 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="lg:hidden inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs font-semibold text-rose-300"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </header>

        {/* Mobile Nav Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-b border-slate-800 bg-[#0B1120] px-4 py-3 space-y-1.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSection(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium ${
                    section === item.id ? 'bg-sky-500/15 text-sky-400' : 'text-slate-300'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </button>
              );
            })}
            <a
              href="/"
              className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium text-slate-400 hover:text-white"
            >
              <ExternalLink className="w-4 h-4" />
              Open Player Game
            </a>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 max-w-[1280px] w-full mx-auto space-y-6">
          {error && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-200 flex items-center justify-between gap-4">
              <span className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                {error}
              </span>
              <button
                type="button"
                onClick={() => setError(null)}
                className="text-xs text-rose-300 hover:text-white"
              >
                Dismiss
              </button>
            </div>
          )}

          {notice && (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-sm text-emerald-200 flex items-center justify-between gap-4">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                {notice}
              </span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="text-xs text-emerald-300 hover:text-white"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* OVERVIEW SECTION */}
          {section === 'overview' && (
            <div className="space-y-6">
              {/* Primary KPI Strip */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-5">
                  <p className="text-xs text-slate-400">Total Registered Players</p>
                  <p className="text-2xl font-mono font-bold text-white tabular-nums mt-1">
                    {data.stats.totalUsers.toLocaleString()}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">Verified Firebase accounts</p>
                </div>
                <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-5">
                  <p className="text-xs text-slate-400">Active Players</p>
                  <p className="text-2xl font-mono font-bold text-sky-400 tabular-nums mt-1">
                    {data.stats.dailyActiveUsers} <span className="text-sm text-slate-400">DAU</span>
                  </p>
                  <p className="text-xs text-slate-400 mt-1 tabular-nums">
                    {data.stats.weeklyActiveUsers} WAU · {data.stats.activeGames} live boards
                  </p>
                </div>
                <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-5">
                  <p className="text-xs text-slate-400">Total Games Played</p>
                  <p className="text-2xl font-mono font-bold text-white tabular-nums mt-1">
                    {data.stats.totalGames.toLocaleString()}
                  </p>
                  <p className="text-xs text-slate-400 mt-1 tabular-nums">
                    Avg score: {data.stats.averageScore.toLocaleString()} pts
                  </p>
                </div>
                <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-5">
                  <p className="text-xs text-slate-400">Wins & Losses</p>
                  <p className="text-2xl font-mono font-bold tabular-nums mt-1">
                    <span className="text-emerald-400">{data.stats.completedGames}</span>
                    <span className="text-slate-600 mx-1">/</span>
                    <span className="text-rose-400">{data.stats.failedGames}</span>
                  </p>
                  <p className="text-xs text-slate-400 mt-1 tabular-nums">
                    {overallWinRate}% win rate
                  </p>
                </div>
              </div>

              {/* Today's Daily Challenge Stats + Difficulty Breakdown */}
              <div className="grid lg:grid-cols-12 gap-6">
                <div className="lg:col-span-6 bg-[#0F172A] border border-slate-800 rounded-2xl p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Calendar className="w-5 h-5 text-cyan-400" />
                      <h2 className="text-base font-bold text-white">Today’s Daily Challenge Stats</h2>
                    </div>
                    <span className="text-xs font-mono text-cyan-400">
                      {data.dailyStats.challengeId}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                    <div className="bg-slate-900 rounded-xl p-3">
                      <p className="text-slate-400">Difficulty</p>
                      <p className="text-base font-bold text-white capitalize mt-0.5">
                        {data.dailyStats.difficulty}
                      </p>
                    </div>
                    <div className="bg-slate-900 rounded-xl p-3">
                      <p className="text-slate-400">Total Attempts</p>
                      <p className="text-base font-mono font-bold text-sky-400 tabular-nums mt-0.5">
                        {data.dailyStats.totalAttempts}
                      </p>
                    </div>
                    <div className="bg-slate-900 rounded-xl p-3">
                      <p className="text-slate-400">Unique Players</p>
                      <p className="text-base font-mono font-bold text-white tabular-nums mt-0.5">
                        {data.dailyStats.uniquePlayers}
                      </p>
                    </div>
                    <div className="bg-slate-900 rounded-xl p-3">
                      <p className="text-slate-400">Daily Wins</p>
                      <p className="text-base font-mono font-bold text-emerald-400 tabular-nums mt-0.5">
                        {data.dailyStats.wins}
                      </p>
                    </div>
                    <div className="bg-slate-900 rounded-xl p-3">
                      <p className="text-slate-400">Daily Losses</p>
                      <p className="text-base font-mono font-bold text-rose-400 tabular-nums mt-0.5">
                        {data.dailyStats.losses}
                      </p>
                    </div>
                    <div className="bg-slate-900 rounded-xl p-3">
                      <p className="text-slate-400">Top Daily Score</p>
                      <p className="text-base font-mono font-bold text-amber-400 tabular-nums mt-0.5">
                        {data.dailyStats.topScore.toLocaleString()}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-6 bg-[#0F172A] border border-slate-800 rounded-2xl p-6 space-y-4">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="w-5 h-5 text-sky-400" />
                    <h2 className="text-base font-bold text-white">Difficulty Distribution</h2>
                  </div>

                  <div className="space-y-4 text-xs">
                    {(
                      [
                        ['Easy (9×9 · 10 mines)', data.stats.difficultyDistribution.easy, 'bg-emerald-500'],
                        ['Medium (16×16 · 40 mines)', data.stats.difficultyDistribution.medium, 'bg-sky-500'],
                        ['Hard (16×30 · 99 mines)', data.stats.difficultyDistribution.hard, 'bg-rose-500'],
                      ] as const
                    ).map(([label, count, color]) => {
                      const pct = Math.round((count / distTotal) * 100);
                      return (
                        <div key={label} className="space-y-1.5">
                          <div className="flex items-center justify-between font-mono text-slate-300 tabular-nums">
                            <span>{label}</span>
                            <span>
                              {count} games ({pct}%)
                            </span>
                          </div>
                          <div className="h-2.5 rounded-full bg-slate-900 overflow-hidden">
                            <div className={`h-full ${color}`} style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* DAILY CHALLENGES SECTION */}
          {section === 'daily' && (
            <div className="grid lg:grid-cols-12 gap-6">
              <form
                onSubmit={handleCreateChallenge}
                className="lg:col-span-4 bg-[#0F172A] border border-slate-800 rounded-2xl p-6 space-y-4 self-start"
              >
                <div className="flex items-center gap-2">
                  <CalendarPlus className="w-5 h-5 text-amber-400" />
                  <h2 className="text-base font-bold text-white">Generate Daily Challenge</h2>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Deterministically generates a shared server seed for the chosen UTC date.
                </p>

                <div className="space-y-3 text-xs">
                  <div>
                    <label className="block text-slate-300 mb-1">UTC Calendar Date</label>
                    <input
                      type="date"
                      value={challengeDate}
                      onChange={(e) => setChallengeDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-300 mb-1">Board Difficulty</label>
                    <select
                      value={challengeDiff}
                      onChange={(e) => setChallengeDiff(e.target.value as Difficulty)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white"
                    >
                      <option value="easy">Easy (9×9 · 10 mines)</option>
                      <option value="medium">Medium (16×16 · 40 mines)</option>
                      <option value="hard">Hard (16×30 · 99 mines)</option>
                    </select>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={creatingChallenge}
                  className="w-full py-2.5 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs transition-colors disabled:opacity-60"
                >
                  {creatingChallenge ? 'Generating Seed...' : 'Generate / Update Challenge'}
                </button>
              </form>

              <div className="lg:col-span-8 bg-[#0F172A] border border-slate-800 rounded-2xl overflow-hidden">
                <div className="p-5 border-b border-slate-800 flex items-center justify-between">
                  <h2 className="text-base font-bold text-white">Daily Challenge History & Metrics</h2>
                  <span className="text-xs font-mono text-slate-400">{data.challenges.length} days</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-800 text-xs text-slate-400">
                        <th className="py-3 px-4 font-medium">Challenge ID</th>
                        <th className="py-3 px-4 font-medium">Difficulty</th>
                        <th className="py-3 px-4 font-medium text-right">Attempts</th>
                        <th className="py-3 px-4 font-medium text-right">Wins / Losses</th>
                        <th className="py-3 px-4 font-medium text-right">Top Score</th>
                        <th className="py-3 px-4 font-medium text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70 text-xs">
                      {data.challenges.map((c) => (
                        <tr key={c.challengeId} className="hover:bg-slate-900/50">
                          <td className="py-3 px-4 font-mono text-white">{c.challengeId}</td>
                          <td className="py-3 px-4 text-slate-300 capitalize">
                            {c.difficulty} ({c.rows}×{c.cols})
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-slate-300 tabular-nums">
                            {c.attemptsCount ?? 0}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">
                            <span className="text-emerald-400">{c.winsCount ?? 0}</span>
                            <span className="text-slate-600 mx-1">/</span>
                            <span className="text-rose-400">{c.lossesCount ?? 0}</span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-sky-400 tabular-nums">
                            {(c.topScore ?? 0).toLocaleString()}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                void handleToggleChallengeStatus(
                                  c.challengeId,
                                  c.status === 'active' ? 'archived' : 'active'
                                )
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold ${
                                c.status === 'active'
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : 'bg-slate-800 text-slate-400'
                              }`}
                            >
                              <Archive className="w-3 h-3" />
                              {c.status}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* LEADERBOARDS SECTION */}
          {section === 'leaderboards' && (
            <div className="space-y-6">
              <div className="bg-[#0F172A] border border-slate-800 rounded-2xl overflow-hidden">
                <div className="p-5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-xl">
                    {(
                      [
                        ['allTime', 'All-Time'],
                        ['weekly', 'Weekly'],
                        ['daily', 'Daily UTC'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          setLbTab(id);
                          setConfirmResetPeriod(null);
                        }}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                          lbTab === id ? 'bg-sky-500 text-slate-950' : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {confirmResetPeriod === activeLbPeriodId ? (
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-rose-300">Clear {activeLbPeriodId}?</span>
                      <button
                        type="button"
                        onClick={() => void handleResetLeaderboard(activeLbPeriodId)}
                        className="px-3 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-bold"
                      >
                        Confirm Reset
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmResetPeriod(null)}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmResetPeriod(activeLbPeriodId)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs font-semibold text-rose-300"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reset {activeLbPeriodId}
                    </button>
                  )}
                </div>

                {activeLbEntries.length === 0 ? (
                  <p className="p-8 text-center text-xs text-slate-500">
                    No ranked entries for {activeLbPeriodId}.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-800 text-xs text-slate-400">
                          <th className="py-3 px-4 font-medium">Rank</th>
                          <th className="py-3 px-4 font-medium">Player</th>
                          <th className="py-3 px-4 font-medium">Mode / Diff</th>
                          <th className="py-3 px-4 font-medium text-right">Score</th>
                          <th className="py-3 px-4 font-medium text-right">Time</th>
                          <th className="py-3 px-4 font-medium text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70 text-sm">
                        {activeLbEntries.map((entry, idx) => (
                          <tr key={entry.uid} className="hover:bg-slate-900/50">
                            <td className="py-3 px-4 font-mono text-slate-400 tabular-nums">
                              #{entry.rank ?? idx + 1}
                            </td>
                            <td className="py-3 px-4 font-semibold text-white">{entry.username}</td>
                            <td className="py-3 px-4 text-xs text-slate-300 capitalize">
                              {entry.mode} · {entry.difficulty}
                            </td>
                            <td className="py-3 px-4 text-right font-mono font-bold text-sky-400 tabular-nums">
                              {entry.score.toLocaleString()}
                            </td>
                            <td className="py-3 px-4 text-right font-mono text-slate-300 tabular-nums">
                              {entry.completionTime}s
                            </td>
                            <td className="py-3 px-4 text-right">
                              <button
                                type="button"
                                onClick={() => void handleRemoveLbEntry(activeLbPeriodId, entry.uid)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs font-semibold"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Remove
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Suspicious Game Review Queue */}
              <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-5 h-5 text-rose-400" />
                  <h2 className="text-base font-bold text-white">Suspicious Runs Review Queue</h2>
                </div>
                {data.suspiciousSessions.length > 0 ? (
                  <div className="divide-y divide-slate-800/70">
                    {data.suspiciousSessions.map((s) => (
                      <div
                        key={s.sessionId}
                        className="py-3 flex flex-wrap items-center justify-between gap-4 text-sm"
                      >
                        <div>
                          <p className="font-semibold text-white">
                            {s.username} ·{' '}
                            <span className="font-mono text-xs text-slate-400">{s.sessionId}</span>
                          </p>
                          <p className="text-xs text-rose-300 mt-0.5">
                            {s.reviewNote} · {s.score} pts in {s.elapsedSeconds}s ({s.mode} / {s.difficulty})
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleReviewSession(s.sessionId, 'approve')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-xs font-semibold"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleReviewSession(s.sessionId, 'disqualify')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs font-semibold"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Disqualify
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">No suspicious sessions flagged for review.</p>
                )}
              </div>
            </div>
          )}

          {/* PLAYERS SECTION */}
          {section === 'players' && (
            <div className="bg-[#0F172A] border border-slate-800 rounded-2xl overflow-hidden">
              <div className="p-5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4">
                <div className="relative w-full sm:w-72">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search player, email, or UID..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                  />
                </div>
                <div className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-xl">
                  {(['all', 'active', 'disabled'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setUserFilter(f)}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold capitalize ${
                        userFilter === f ? 'bg-sky-500 text-slate-950' : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 text-xs text-slate-400">
                      <th className="py-3 px-4 font-medium">Player</th>
                      <th className="py-3 px-4 font-medium">Email</th>
                      <th className="py-3 px-4 font-medium text-right">Games / Wins</th>
                      <th className="py-3 px-4 font-medium text-right">Best Score</th>
                      <th className="py-3 px-4 font-medium text-right">Accuracy / Streak</th>
                      <th className="py-3 px-4 font-medium text-right">Status</th>
                      <th className="py-3 px-4 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 text-sm">
                    {filteredUsers.map((u) => (
                      <tr key={u.uid} className="hover:bg-slate-900/50">
                        <td className="py-3 px-4 font-semibold text-white">
                          {u.username}
                          {u.roleDisplay === 'Administrator' && (
                            <span className="ml-2 text-[10px] font-mono text-amber-400">ADMIN</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-400">{u.email || '—'}</td>
                        <td className="py-3 px-4 text-right font-mono text-slate-300 tabular-nums">
                          {u.totalGames} / {u.totalWins}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-sky-400 tabular-nums">
                          {u.bestScore.toLocaleString()}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs text-slate-300 tabular-nums">
                          {u.accuracy}% · {u.dailyStreak}d
                        </td>
                        <td className="py-3 px-4 text-right text-xs font-semibold">
                          <span className={u.disabled ? 'text-rose-400' : 'text-emerald-400'}>
                            {u.disabled ? 'Disabled' : 'Active'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            disabled={u.uid === adminUser.uid}
                            onClick={() => void handleToggleUserDisabled(u.uid, !u.disabled)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 disabled:opacity-40"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            {u.disabled ? 'Enable' : 'Disable'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SETTINGS & AUDIT SECTION */}
          {section === 'settings' && (
            <div className="space-y-6">
              <form
                onSubmit={handleSaveConfig}
                className="bg-[#0F172A] border border-slate-800 rounded-2xl p-6 space-y-5"
              >
                <div className="flex items-center gap-2">
                  <Settings className="w-5 h-5 text-sky-400" />
                  <h2 className="text-base font-bold text-white">
                    Game Difficulty & Scoring Settings
                  </h2>
                </div>

                <div className="grid sm:grid-cols-3 gap-4 text-xs">
                  <div>
                    <label className="block text-slate-400 mb-1">Scoring Version Tag</label>
                    <input
                      type="text"
                      value={configDraft.version}
                      onChange={(e) => setConfigDraft({ ...configDraft, version: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Correct Flag (+pts)</label>
                    <input
                      type="number"
                      value={configDraft.correctFlagPoints}
                      onChange={(e) =>
                        setConfigDraft({ ...configDraft, correctFlagPoints: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Wrong Flag Penalty</label>
                    <input
                      type="number"
                      value={configDraft.incorrectFlagPenalty}
                      onChange={(e) =>
                        setConfigDraft({ ...configDraft, incorrectFlagPenalty: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Safe Tile Reveal (+pts)</label>
                    <input
                      type="number"
                      value={configDraft.safeRevealPoints}
                      onChange={(e) =>
                        setConfigDraft({ ...configDraft, safeRevealPoints: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Board Complete Bonus</label>
                    <input
                      type="number"
                      value={configDraft.boardCompleteBonus}
                      onChange={(e) =>
                        setConfigDraft({ ...configDraft, boardCompleteBonus: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Max Time Bonus (0–N)</label>
                    <input
                      type="number"
                      value={configDraft.timeBonusMax}
                      onChange={(e) =>
                        setConfigDraft({ ...configDraft, timeBonusMax: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Easy Par Time (sec)</label>
                    <input
                      type="number"
                      value={configDraft.easyTargetSeconds}
                      onChange={(e) =>
                        setConfigDraft({ ...configDraft, easyTargetSeconds: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Medium Par Time (sec)</label>
                    <input
                      type="number"
                      value={configDraft.mediumTargetSeconds}
                      onChange={(e) =>
                        setConfigDraft({ ...configDraft, mediumTargetSeconds: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Hard Par Time (sec)</label>
                    <input
                      type="number"
                      value={configDraft.hardTargetSeconds}
                      onChange={(e) =>
                        setConfigDraft({ ...configDraft, hardTargetSeconds: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-white font-mono"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-slate-400 mb-1">Default Daily Challenge Difficulty</label>
                    <select
                      value={configDraft.dailyDifficulty}
                      onChange={(e) =>
                        setConfigDraft({
                          ...configDraft,
                          dailyDifficulty: e.target.value as Difficulty,
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-white"
                    >
                      <option value="easy">Easy (9×9 · 10 mines)</option>
                      <option value="medium">Medium (16×16 · 40 mines)</option>
                      <option value="hard">Hard (16×30 · 99 mines)</option>
                    </select>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={savingConfig}
                  className="px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs transition-colors disabled:opacity-60"
                >
                  {savingConfig ? 'Saving...' : 'Save Difficulty & Scoring Settings'}
                </button>
              </form>

              <div className="bg-[#0F172A] border border-slate-800 rounded-2xl overflow-hidden">
                <div className="p-5 border-b border-slate-800 flex items-center gap-2">
                  <FileText className="w-5 h-5 text-cyan-400" />
                  <h2 className="text-base font-bold text-white">Administrative Audit Log</h2>
                </div>
                {data.auditLog.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-800 text-xs text-slate-400">
                          <th className="py-3 px-4 font-medium">Timestamp</th>
                          <th className="py-3 px-4 font-medium">Admin</th>
                          <th className="py-3 px-4 font-medium">Action</th>
                          <th className="py-3 px-4 font-medium">Target</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70 text-xs">
                        {data.auditLog.map((entry) => (
                          <tr key={entry.id} className="hover:bg-slate-900/50">
                            <td className="py-3 px-4 font-mono text-slate-400 tabular-nums">
                              {new Date(entry.timestamp).toLocaleString()}
                            </td>
                            <td className="py-3 px-4 text-slate-300">{entry.adminEmail}</td>
                            <td className="py-3 px-4 font-mono text-sky-400">{entry.action}</td>
                            <td className="py-3 px-4 font-mono text-slate-200">{entry.target}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="p-6 text-xs text-slate-400">No administrative actions recorded yet.</p>
                )}
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
