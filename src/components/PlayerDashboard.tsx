import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Award,
  Calendar,
  ChevronRight,
  Clock,
  Flag,
  Play,
  RotateCcw,
  Shield,
  Target,
  Trophy,
} from 'lucide-react';
import { useUtcCountdown } from '../hooks/useUtcCountdown';
import type {
  Difficulty,
  GameHistoryRecord,
  GameMode,
  LeaderboardEntry,
  PublicDailyChallenge,
  UserProfile,
} from '../types/game';
import { AvatarBadge } from './AvatarBadge';

interface PlayerDashboardProps {
  firebaseUser: User;
  profile: UserProfile | null;
  globalRank: number | null;
  dailyChallenge: PublicDailyChallenge | null;
  recentHistory: GameHistoryRecord[];
  leaderboardPreview: LeaderboardEntry[];
  onStartGame: (mode: GameMode, difficulty: Difficulty) => Promise<void>;
  onNavigate: (tab: 'leaderboard' | 'history' | 'profile' | 'admin') => void;
}

const DIFFICULTIES: Array<{ id: Difficulty; label: string; grid: string; mines: number; desc: string }> = [
  { id: 'easy', label: 'Easy', grid: '9 × 9', mines: 10, desc: 'Fast sprint · 90s par bonus' },
  { id: 'medium', label: 'Medium', grid: '16 × 16', mines: 40, desc: 'Balanced logic · 240s par bonus' },
  { id: 'hard', label: 'Hard', grid: '16 × 30', mines: 99, desc: 'Master grid · 480s par bonus' },
];

export function PlayerDashboard({
  firebaseUser,
  profile,
  globalRank,
  dailyChallenge,
  recentHistory,
  leaderboardPreview,
  onStartGame,
  onNavigate,
}: PlayerDashboardProps) {
  const [selectedDifficulty, setSelectedDifficulty] = useState<Difficulty>('easy');
  const [selectedMode, setSelectedMode] = useState<'classic' | 'practice'>('classic');
  const [starting, setStarting] = useState(false);
  const [showAttempts, setShowAttempts] = useState(false);
  const countdown = useUtcCountdown(dailyChallenge?.nextResetUtc);

  const totalGames = profile?.totalGames ?? 0;
  const totalWins = profile?.totalWins ?? 0;
  const winRate = totalGames > 0 ? Math.round((totalWins / totalGames) * 100) : 0;
  const attemptsCount = dailyChallenge?.attemptsCount ?? 0;
  const dailyBest = dailyChallenge?.playerDailyResult?.bestScore ?? 0;

  async function handleLaunch(mode: GameMode, difficulty: Difficulty) {
    setStarting(true);
    try {
      await onStartGame(mode, difficulty);
    } finally {
      setStarting(false);
    }
  }

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-8 space-y-8">
      {/* Welcome Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <AvatarBadge avatarId={profile?.avatarId} size="lg" />
          <div>
            <p className="text-xs text-cyan-400 font-medium">
              Command Center · Global Rank {globalRank ? `#${globalRank}` : 'Unranked'}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-white">
              Welcome back, {profile?.username || firebaseUser.displayName || 'Player'}
            </h1>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('profile')}
          className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-200 transition-colors whitespace-nowrap shrink-0"
        >
          Customize Profile
        </button>
      </div>

      {/* Career Stats Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#0F172A] border border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-400">Total Games</p>
          <p className="text-2xl font-mono font-bold text-white tabular-nums mt-1">{totalGames}</p>
          <p className="text-xs text-slate-400 mt-1 tabular-nums">{totalWins} wins · {winRate}% win rate</p>
        </div>
        <div className="bg-[#0F172A] border border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-400">Total Points</p>
          <p className="text-2xl font-mono font-bold text-sky-400 tabular-nums mt-1">
            {(profile?.totalPoints ?? 0).toLocaleString()}
          </p>
          <p className="text-xs text-slate-400 mt-1">Global Rank {globalRank ? `#${globalRank}` : '—'}</p>
        </div>
        <div className="bg-[#0F172A] border border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-400">Best Score</p>
          <p className="text-2xl font-mono font-bold text-amber-400 tabular-nums mt-1">
            {(profile?.bestScore ?? 0).toLocaleString()}
          </p>
          <p className="text-xs text-slate-400 mt-1">Single-board record</p>
        </div>
        <div className="bg-[#0F172A] border border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-400">Flag Accuracy</p>
          <p className="text-2xl font-mono font-bold text-emerald-400 tabular-nums mt-1">
            {profile?.accuracy ?? 0}%
          </p>
          <p className="text-xs text-slate-400 mt-1">
            {profile?.achievements?.length ?? 0} achievements · {profile?.dailyStreak ?? 0}d streak
          </p>
        </div>
      </section>

      {/* Daily Challenge + Classic/Practice Selector */}
      <section className="grid lg:grid-cols-12 gap-6 items-stretch">
        {/* Daily Challenge Card (Unlimited Attempts) */}
        <div className="lg:col-span-5 bg-[#0F172A] border border-sky-500/40 rounded-2xl p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5 text-cyan-400 font-semibold">
                <Calendar className="w-4 h-4" />
                Daily Flag Challenge
              </span>
              <span className="font-mono tabular-nums">{dailyChallenge?.dateUtc || 'UTC Today'}</span>
            </div>
            <h2 className="text-2xl font-bold text-white">Today’s Shared Board</h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              Unlimited attempts allowed. Replay anytime to push your best validated score—losses never erase your top daily clear.
            </p>
            <div className="grid grid-cols-3 gap-3 pt-1">
              <div className="bg-slate-900/90 rounded-xl p-3">
                <p className="text-[11px] text-slate-400">Difficulty</p>
                <p className="text-sm font-mono font-semibold text-white capitalize tabular-nums mt-0.5">
                  {dailyChallenge?.difficulty ?? 'medium'} ({dailyChallenge ? `${dailyChallenge.rows}×${dailyChallenge.cols}` : '16×16'})
                </p>
              </div>
              <div className="bg-slate-900/90 rounded-xl p-3">
                <p className="text-[11px] text-slate-400">Daily Best</p>
                <p className="text-sm font-mono font-semibold text-sky-400 tabular-nums mt-0.5">
                  {dailyBest > 0 ? `${dailyBest.toLocaleString()} pts` : '—'}
                </p>
              </div>
              <div className="bg-slate-900/90 rounded-xl p-3">
                <p className="text-[11px] text-slate-400">Attempts / Reset</p>
                <p className="text-sm font-mono font-semibold text-cyan-400 tabular-nums mt-0.5">
                  {attemptsCount} · {countdown}
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <button
              type="button"
              disabled={starting || !dailyChallenge}
              onClick={() => handleLaunch('daily', dailyChallenge?.difficulty || 'medium')}
              className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-sm transition-colors disabled:opacity-60"
            >
              {attemptsCount > 0 ? <RotateCcw className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
              {starting
                ? 'Preparing Board...'
                : attemptsCount > 0
                  ? `Replay Challenge (Attempt #${attemptsCount + 1})`
                  : 'Start Challenge'}
            </button>

            {dailyChallenge?.previousAttempts && dailyChallenge.previousAttempts.length > 0 && (
              <div>
                <button
                  type="button"
                  onClick={() => setShowAttempts((v) => !v)}
                  className="text-xs text-slate-400 hover:text-sky-400 transition-colors"
                >
                  {showAttempts
                    ? 'Hide previous daily attempts'
                    : `Inspect ${dailyChallenge.previousAttempts.length} previous daily attempt(s)`}
                </button>
                {showAttempts && (
                  <div className="mt-2 max-h-36 overflow-y-auto divide-y divide-slate-800/80 bg-slate-900/70 border border-slate-800 rounded-xl px-3">
                    {dailyChallenge.previousAttempts.map((att) => (
                      <div key={att.sessionId} className="py-2 flex items-center justify-between text-xs font-mono">
                        <span className="text-slate-300">
                          #{att.attemptNumber} · {att.status.toUpperCase()}
                        </span>
                        <span className="text-sky-400 tabular-nums">
                          {att.score} pts · {att.elapsedSeconds}s
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Classic / Practice Selector */}
        <div className="lg:col-span-7 bg-[#0F172A] border border-slate-800 rounded-2xl p-6 flex flex-col justify-between space-y-6">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-white">Classic & Practice Arena</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Fresh random boards with guaranteed first-click safety.
                </p>
              </div>
              <div className="flex items-center gap-1 p-1 bg-slate-900 rounded-xl border border-slate-800">
                <button
                  type="button"
                  onClick={() => setSelectedMode('classic')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    selectedMode === 'classic'
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Classic Mode
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedMode('practice')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    selectedMode === 'practice'
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Practice Mode
                </button>
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              {DIFFICULTIES.map((diff) => {
                const active = selectedDifficulty === diff.id;
                return (
                  <button
                    key={diff.id}
                    type="button"
                    onClick={() => setSelectedDifficulty(diff.id)}
                    className={`text-left p-4 rounded-xl border transition-colors ${
                      active
                        ? 'bg-sky-500/15 border-sky-400 text-white'
                        : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <p className="text-base font-bold">{diff.label}</p>
                    <p className="text-sm font-mono text-sky-400 tabular-nums mt-1">
                      {diff.grid} · {diff.mines} mines
                    </p>
                    <p className="text-xs text-slate-400 mt-2">{diff.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-slate-800">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              {selectedMode === 'classic' ? (
                <>
                  <Trophy className="w-4 h-4 text-amber-400" />
                  <span>Scores post to Weekly & All-Time rankings (never overwrites Daily)</span>
                </>
              ) : (
                <>
                  <Target className="w-4 h-4 text-cyan-400" />
                  <span>Unranked Practice — zero impact on competitive leaderboards</span>
                </>
              )}
            </div>
            <button
              type="button"
              disabled={starting}
              onClick={() => handleLaunch(selectedMode, selectedDifficulty)}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-white hover:bg-slate-200 text-slate-950 font-bold text-sm transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              Start {selectedMode === 'classic' ? 'Classic' : 'Practice'} Game
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>

      {/* Recent Matches & Leaderboard Preview */}
      <section className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-[#0F172A] border border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-sky-400" />
              <h3 className="text-lg font-bold text-white">Recent Game History</h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs font-semibold text-sky-400 hover:text-sky-300"
            >
              Full History
            </button>
          </div>

          {recentHistory.length > 0 ? (
            <div className="divide-y divide-slate-800/80">
              {recentHistory.slice(0, 5).map((item) => (
                <div key={item.sessionId} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-white capitalize">
                      {item.mode} · {item.difficulty} · Attempt #{item.attemptNumber}
                    </p>
                    <p className="text-xs text-slate-400">
                      {new Date(item.createdAt).toLocaleDateString()} · {item.correctFlags} correct flags
                    </p>
                  </div>
                  <div className="text-right">
                    <p
                      className={`text-sm font-mono font-bold tabular-nums ${
                        item.result === 'won' ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {item.result === 'won' ? 'WON' : 'LOST'} · {item.score} pts
                    </p>
                    <p className="text-xs font-mono text-slate-400 tabular-nums">
                      {item.completionTime}s
                    </p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-10 text-center border border-dashed border-slate-800 rounded-xl">
              <Flag className="w-7 h-7 text-slate-600 mx-auto mb-2" />
              <p className="text-sm text-slate-400">Complete your first game to build your match log.</p>
            </div>
          )}
        </div>

        <div className="lg:col-span-6 bg-[#0F172A] border border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-amber-400" />
              <h3 className="text-lg font-bold text-white">Leaderboard Preview</h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('leaderboard')}
              className="text-xs font-semibold text-sky-400 hover:text-sky-300"
            >
              Leaderboard
            </button>
          </div>

          {leaderboardPreview.length > 0 ? (
            <div className="divide-y divide-slate-800/80">
              {leaderboardPreview.slice(0, 5).map((entry, idx) => (
                <div
                  key={`${entry.uid}-${idx}`}
                  className={`py-3 px-2 rounded-lg flex items-center justify-between gap-3 ${
                    entry.uid === firebaseUser.uid ? 'bg-sky-500/10' : ''
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-6 text-xs font-mono font-bold text-slate-400 tabular-nums">
                      #{entry.rank ?? idx + 1}
                    </span>
                    <AvatarBadge avatarId={entry.avatarId} size="sm" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{entry.username}</p>
                      <p className="text-xs text-slate-400 capitalize">
                        {entry.difficulty} · {entry.mode}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-mono font-bold text-sky-400 tabular-nums">
                      {entry.score.toLocaleString()} pts
                    </p>
                    <p className="text-xs font-mono text-slate-400 tabular-nums">
                      {entry.completionTime}s
                    </p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-10 text-center border border-dashed border-slate-800 rounded-xl">
              <Shield className="w-7 h-7 text-slate-600 mx-auto mb-2" />
              <p className="text-sm text-slate-400">No ranked entries yet for this period.</p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
