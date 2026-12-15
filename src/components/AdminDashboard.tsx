import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  BarChart3,
  CalendarPlus,
  Check,
  CheckCircle2,
  FileText,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Trash2,
  Users,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import {
  adminPublishDailyChallengeToFirestore,
  adminSaveConfigurationToFirestore,
} from '../services/firestoreService';
import {
  type AdminOverviewResponse,
  createDailyChallengeApi,
  getAdminOverviewApi,
  reviewSessionApi,
  toggleUserDisabledApi,
  updateGameConfigurationApi,
} from '../services/gameApi';
import type { Difficulty, ScoringConfig } from '../types/game';

export function AdminDashboard() {
  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [userSearch, setUserSearch] = useState('');

  const [configDraft, setConfigDraft] = useState<ScoringConfig | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);

  const [challengeDate, setChallengeDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [challengeDiff, setChallengeDiff] = useState<Difficulty>('medium');
  const [creatingChallenge, setCreatingChallenge] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getAdminOverviewApi();
      setData(res);
      setConfigDraft(res.scoringConfig);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin metrics.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const filteredUsers = useMemo(() => {
    if (!data) return [];
    const q = userSearch.trim().toLowerCase();
    if (!q) return data.users;
    return data.users.filter(
      (u) =>
        u.username.toLowerCase().includes(q) ||
        (u.email && u.email.toLowerCase().includes(q)) ||
        u.uid.toLowerCase().includes(q)
    );
  }, [data, userSearch]);

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!configDraft) return;
    setSavingConfig(true);
    setNotice(null);
    setError(null);
    try {
      const res = await updateGameConfigurationApi(configDraft);
      if (auth.currentUser?.emailVerified) {
        await adminSaveConfigurationToFirestore(auth.currentUser.uid, res.scoringConfig);
      }
      setConfigDraft(res.scoringConfig);
      setNotice('Scoring and difficulty target configuration saved.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update configuration.');
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleCreateChallenge(e: React.FormEvent) {
    e.preventDefault();
    setCreatingChallenge(true);
    setNotice(null);
    setError(null);
    try {
      const res = await createDailyChallengeApi(challengeDate, challengeDiff);
      if (auth.currentUser?.emailVerified) {
        await adminPublishDailyChallengeToFirestore(res.dailyChallenge);
      }
      setNotice(
        `Generated Daily Challenge ${res.dailyChallenge.challengeId} (${res.dailyChallenge.difficulty}).`
      );
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create challenge.');
    } finally {
      setCreatingChallenge(false);
    }
  }

  async function handleToggleDisable(uid: string, nextDisabled: boolean) {
    setError(null);
    try {
      await toggleUserDisabledApi(uid, nextDisabled);
      setNotice(nextDisabled ? 'Account disabled.' : 'Account re-enabled.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update account status.');
    }
  }

  async function handleReviewSession(sessionId: string, action: 'approve' | 'disqualify') {
    setError(null);
    try {
      await reviewSessionApi(sessionId, action);
      setNotice(action === 'approve' ? 'Session verified.' : 'Session disqualified from leaderboards.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to review session.');
    }
  }

  if (loading && !data) {
    return (
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12 text-center text-sm text-slate-400">
        Loading Administrator Console...
      </div>
    );
  }

  const distTotal = data
    ? Math.max(
        1,
        data.stats.difficultyDistribution.easy +
          data.stats.difficultyDistribution.medium +
          data.stats.difficultyDistribution.hard
      )
    : 1;

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs text-cyan-400 font-medium">Server-Verified Administration</p>
          <h1 className="text-3xl font-bold text-white mt-0.5">Admin Dashboard</h1>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-200"
        >
          <RefreshCw className="w-4 h-4" />
          Refresh Metrics
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-sm text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Analytics KPIs */}
      {data && (
        <section className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
            <div className="bg-[#0F172A] border border-slate-800 rounded-xl p-4">
              <p className="text-[11px] text-slate-400">Total Users</p>
              <p className="text-xl font-mono font-bold text-white tabular-nums mt-1">
                {data.stats.totalUsers}
              </p>
            </div>
            <div className="bg-[#0F172A] border border-slate-800 rounded-xl p-4">
              <p className="text-[11px] text-slate-400">DAU (UTC)</p>
              <p className="text-xl font-mono font-bold text-sky-400 tabular-nums mt-1">
                {data.stats.dailyActiveUsers}
              </p>
            </div>
            <div className="bg-[#0F172A] border border-slate-800 rounded-xl p-4">
              <p className="text-[11px] text-slate-400">WAU (7d)</p>
              <p className="text-xl font-mono font-bold text-cyan-400 tabular-nums mt-1">
                {data.stats.weeklyActiveUsers}
              </p>
            </div>
            <div className="bg-[#0F172A] border border-slate-800 rounded-xl p-4">
              <p className="text-[11px] text-slate-400">Total Games</p>
              <p className="text-xl font-mono font-bold text-white tabular-nums mt-1">
                {data.stats.totalGames}
              </p>
            </div>
            <div className="bg-[#0F172A] border border-slate-800 rounded-xl p-4">
              <p className="text-[11px] text-slate-400">Completed Wins</p>
              <p className="text-xl font-mono font-bold text-emerald-400 tabular-nums mt-1">
                {data.stats.completedGames}
              </p>
            </div>
            <div className="bg-[#0F172A] border border-slate-800 rounded-xl p-4">
              <p className="text-[11px] text-slate-400">Lost Games</p>
              <p className="text-xl font-mono font-bold text-rose-400 tabular-nums mt-1">
                {data.stats.failedGames}
              </p>
            </div>
            <div className="bg-[#0F172A] border border-slate-800 rounded-xl p-4">
              <p className="text-[11px] text-slate-400">Avg Score</p>
              <p className="text-xl font-mono font-bold text-amber-400 tabular-nums mt-1">
                {data.stats.averageScore.toLocaleString()}
              </p>
            </div>
            <div className="bg-[#0F172A] border border-slate-800 rounded-xl p-4">
              <p className="text-[11px] text-slate-400">Daily Runs</p>
              <p className="text-xl font-mono font-bold text-sky-300 tabular-nums mt-1">
                {data.stats.dailyParticipation}
              </p>
            </div>
          </div>

          <div className="bg-[#0F172A] border border-slate-800 rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-sky-400" />
              <h2 className="text-sm font-bold text-white">Difficulty Distribution</h2>
            </div>
            <div className="grid sm:grid-cols-3 gap-4 text-xs">
              {(
                [
                  ['Easy (9×9)', data.stats.difficultyDistribution.easy, 'bg-emerald-500'],
                  ['Medium (16×16)', data.stats.difficultyDistribution.medium, 'bg-sky-500'],
                  ['Hard (16×30)', data.stats.difficultyDistribution.hard, 'bg-rose-500'],
                ] as const
              ).map(([label, count, colorClass]) => {
                const pct = Math.round((count / distTotal) * 100);
                return (
                  <div key={label} className="space-y-1.5">
                    <div className="flex items-center justify-between text-slate-300 font-mono tabular-nums">
                      <span>{label}</span>
                      <span>
                        {count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-900 overflow-hidden">
                      <div className={`h-full ${colorClass}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Scoring Config & Challenge Management */}
      <div className="grid lg:grid-cols-12 gap-6">
        {configDraft && (
          <form
            onSubmit={handleSaveConfig}
            className="lg:col-span-7 bg-[#0F172A] border border-slate-800 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center gap-2">
              <Settings className="w-5 h-5 text-sky-400" />
              <h2 className="text-lg font-bold text-white">Scoring & Time-Bonus Configuration</h2>
            </div>

            <div className="grid sm:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Version Tag</label>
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
                <label className="block text-slate-400 mb-1">Wrong Flag (penalty)</label>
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
                <label className="block text-slate-400 mb-1">Clear Bonus (+pts)</label>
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
                <label className="block text-slate-400 mb-1">Max Speed Bonus (0–N)</label>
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
                <label className="block text-slate-400 mb-1">Easy Target (sec)</label>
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
                <label className="block text-slate-400 mb-1">Medium Target (sec)</label>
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
                <label className="block text-slate-400 mb-1">Hard Target (sec)</label>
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
                <label className="block text-slate-400 mb-1">Default UTC Daily Difficulty</label>
                <select
                  value={configDraft.dailyDifficulty}
                  onChange={(e) =>
                    setConfigDraft({ ...configDraft, dailyDifficulty: e.target.value as Difficulty })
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
              {savingConfig ? 'Saving...' : 'Save Game Configuration'}
            </button>
          </form>
        )}

        {/* Challenge Management */}
        <div className="lg:col-span-5 bg-[#0F172A] border border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <CalendarPlus className="w-5 h-5 text-amber-400" />
            <h2 className="text-lg font-bold text-white">Challenge Management</h2>
          </div>

          <form onSubmit={handleCreateChallenge} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-400 mb-1">UTC Date</label>
                <input
                  type="date"
                  value={challengeDate}
                  onChange={(e) => setChallengeDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Difficulty</label>
                <select
                  value={challengeDiff}
                  onChange={(e) => setChallengeDiff(e.target.value as Difficulty)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-white"
                >
                  <option value="easy">Easy (9×9)</option>
                  <option value="medium">Medium (16×16)</option>
                  <option value="hard">Hard (16×30)</option>
                </select>
              </div>
            </div>
            <button
              type="submit"
              disabled={creatingChallenge}
              className="w-full py-2.5 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs transition-colors disabled:opacity-60"
            >
              {creatingChallenge ? 'Generating Seed...' : 'Generate / Update Daily Challenge'}
            </button>
          </form>

          <div className="pt-3 border-t border-slate-800 space-y-2 max-h-52 overflow-y-auto">
            {data?.challenges.map((c) => (
              <div key={c.challengeId} className="flex items-center justify-between text-xs py-1.5">
                <span className="font-mono text-white">{c.challengeId}</span>
                <span className="text-slate-400 capitalize">
                  {c.difficulty} ({c.rows}×{c.cols} · {c.mines}m)
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Suspicious Game Review Queue */}
      <section className="bg-[#0F172A] border border-slate-800 rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldAlert className="w-5 h-5 text-rose-400" />
          <h2 className="text-lg font-bold text-white">Suspicious Game Results Review</h2>
        </div>

        {data && data.suspiciousSessions.length > 0 ? (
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
          <p className="text-xs text-slate-400">No flagged game sessions pending review.</p>
        )}
      </section>

      {/* User Management */}
      <section className="bg-[#0F172A] border border-slate-800 rounded-2xl overflow-hidden">
        <div className="p-6 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-sky-400" />
            <h2 className="text-lg font-bold text-white">User Management</h2>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Search username, email, or UID..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-xs text-slate-400">
                <th className="py-3 px-5 font-medium">Player</th>
                <th className="py-3 px-5 font-medium">Email</th>
                <th className="py-3 px-5 font-medium text-right">Games / Wins</th>
                <th className="py-3 px-5 font-medium text-right">Best Score</th>
                <th className="py-3 px-5 font-medium text-right">Status</th>
                <th className="py-3 px-5 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-sm">
              {filteredUsers.map((u) => (
                <tr key={u.uid} className="hover:bg-slate-900/50">
                  <td className="py-3 px-5 font-semibold text-white">{u.username}</td>
                  <td className="py-3 px-5 text-xs text-slate-400">{u.email || '—'}</td>
                  <td className="py-3 px-5 text-right font-mono text-slate-300 tabular-nums">
                    {u.totalGames} / {u.totalWins}
                  </td>
                  <td className="py-3 px-5 text-right font-mono text-sky-400 tabular-nums">
                    {u.bestScore.toLocaleString()}
                  </td>
                  <td className="py-3 px-5 text-right text-xs font-semibold">
                    <span className={u.disabled ? 'text-rose-400' : 'text-emerald-400'}>
                      {u.disabled ? 'Disabled' : 'Active'}
                    </span>
                  </td>
                  <td className="py-3 px-5 text-right">
                    <button
                      type="button"
                      disabled={u.uid === auth.currentUser?.uid}
                      onClick={() => void handleToggleDisable(u.uid, !u.disabled)}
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
      </section>

      {/* Admin Audit Log */}
      <section className="bg-[#0F172A] border border-slate-800 rounded-2xl overflow-hidden">
        <div className="p-6 border-b border-slate-800 flex items-center gap-2">
          <FileText className="w-5 h-5 text-cyan-400" />
          <h2 className="text-lg font-bold text-white">Administrative Audit Log</h2>
        </div>
        {data && data.auditLog.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-xs text-slate-400">
                  <th className="py-3 px-5 font-medium">Timestamp (UTC)</th>
                  <th className="py-3 px-5 font-medium">Administrator</th>
                  <th className="py-3 px-5 font-medium">Action</th>
                  <th className="py-3 px-5 font-medium">Target</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 text-xs">
                {data.auditLog.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-900/50">
                    <td className="py-3 px-5 font-mono text-slate-400 tabular-nums">
                      {new Date(entry.timestamp).toLocaleString()}
                    </td>
                    <td className="py-3 px-5 text-slate-300">{entry.adminEmail}</td>
                    <td className="py-3 px-5 font-mono text-sky-400">{entry.action}</td>
                    <td className="py-3 px-5 font-mono text-slate-200">{entry.target}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="p-6 text-xs text-slate-400">No administrative actions logged yet.</p>
        )}
      </section>
    </div>
  );
}
