import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { Award, Calendar, Check, Flame, Shield, Trophy } from 'lucide-react';
import { updateUserProfileIdentity } from '../services/firestoreService';
import { syncProfileApi } from '../services/gameApi';
import type { GameHistoryRecord, UserProfile } from '../types/game';
import { AVATAR_OPTIONS, AvatarBadge } from './AvatarBadge';

interface ProfilePageProps {
  firebaseUser: User;
  profile: UserProfile | null;
  globalRank: number | null;
  history: GameHistoryRecord[];
  onProfileUpdated: () => Promise<void>;
}

const ACHIEVEMENT_CATALOG: Array<{ id: string; title: string; desc: string }> = [
  { id: 'first_victory', title: 'First Victory', desc: 'Win your first Minesweeper match on any difficulty.' },
  { id: 'perfect_flags', title: 'Perfect Flags', desc: 'Win a board with 100% flag accuracy and zero mis-flags.' },
  { id: 'daily_challenger', title: 'Daily Challenger', desc: 'Complete and win an official UTC Daily Flag Challenge.' },
  { id: 'seven_day_streak', title: '7-Day Streak', desc: 'Win a Daily Challenge 7 consecutive UTC days in a row.' },
  { id: 'thirty_day_streak', title: '30-Day Streak', desc: 'Win a Daily Challenge 30 consecutive UTC days in a row.' },
  { id: 'speed_master', title: 'Speed Master', desc: 'Earn 80+ completion speed bonus points in a single win.' },
  { id: 'easy_expert', title: 'Easy Expert', desc: 'Clear an Easy (9×9, 10 mines) board.' },
  { id: 'medium_master', title: 'Medium Master', desc: 'Clear a Medium (16×16, 40 mines) board.' },
  { id: 'hard_master', title: 'Hard Master', desc: 'Clear a Hard (16×30, 99 mines) board.' },
  { id: 'top_100_player', title: 'Top 100 Player', desc: 'Reach the top 100 on the All-Time Global Leaderboard.' },
  { id: 'top_10_player', title: 'Top 10 Player', desc: 'Reach the top 10 on the All-Time Global Leaderboard.' },
];

export function ProfilePage({
  firebaseUser,
  profile,
  globalRank,
  history,
  onProfileUpdated,
}: ProfilePageProps) {
  const [username, setUsername] = useState(profile?.username || firebaseUser.displayName || 'Player');
  const [avatarId, setAvatarId] = useState(profile?.avatarId || 'crest-blue');
  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (profile?.username) setUsername(profile.username);
    if (profile?.avatarId) setAvatarId(profile.avatarId);
  }, [profile?.username, profile?.avatarId]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSavedBanner(false);
    const trimmed = username.trim();
    if (trimmed.length < 2 || trimmed.length > 32) {
      setError('Username must be between 2 and 32 characters.');
      return;
    }

    setSaving(true);
    try {
      await syncProfileApi(trimmed, avatarId);
      if (firebaseUser.emailVerified) {
        await updateUserProfileIdentity(firebaseUser.uid, trimmed, avatarId);
      }
      await onProfileUpdated();
      setSavedBanner(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  }

  const earned = new Set(profile?.achievements || []);
  const totalGames = profile?.totalGames ?? 0;
  const completedGames = profile?.completedGames ?? 0;
  const totalWins = profile?.totalWins ?? 0;
  const winRate = completedGames > 0 ? Math.round((totalWins / completedGames) * 100) : 0;
  const regDate = profile?.createdAt
    ? new Date(profile.createdAt).toLocaleDateString()
    : firebaseUser.metadata.creationTime
      ? new Date(firebaseUser.metadata.creationTime).toLocaleDateString()
      : 'Today';

  return (
    <div className="max-w-[1140px] mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-6 sm:p-8 flex flex-wrap items-center justify-between gap-6">
        <div className="flex items-center gap-5">
          {firebaseUser.photoURL ? (
            <img
              src={firebaseUser.photoURL}
              alt={profile?.username || 'Player avatar'}
              referrerPolicy="no-referrer"
              className="w-14 h-14 rounded-full border border-sky-500/40 object-cover shrink-0"
            />
          ) : (
            <AvatarBadge avatarId={profile?.avatarId || avatarId} size="lg" />
          )}
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl sm:text-3xl font-bold text-white">
                {profile?.username || firebaseUser.displayName || 'Player'}
              </h1>
              <span className="text-xs font-mono text-cyan-400">
                {globalRank ? `Rank #${globalRank}` : 'Unranked'}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1 flex flex-wrap items-center gap-2">
              <Calendar className="w-3.5 h-3.5" />
              <span>Joined {regDate}</span>
              <span>·</span>
              <span>{firebaseUser.email}</span>
              <span>·</span>
              <span className="inline-flex items-center gap-1 text-amber-300">
                <Flame className="w-3.5 h-3.5" />
                {profile?.dailyStreak ?? 0}d Daily Streak
              </span>
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-center">
          <div className="bg-slate-900 rounded-xl px-4 py-2.5">
            <p className="text-[11px] text-slate-400">Started / Finished</p>
            <p className="text-lg font-mono font-bold text-white tabular-nums">
              {totalGames} / {completedGames}
            </p>
          </div>
          <div className="bg-slate-900 rounded-xl px-4 py-2.5">
            <p className="text-[11px] text-slate-400">Wins (Rate)</p>
            <p className="text-lg font-mono font-bold text-emerald-400 tabular-nums">
              {totalWins} ({winRate}%)
            </p>
          </div>
          <div className="bg-slate-900 rounded-xl px-4 py-2.5">
            <p className="text-[11px] text-slate-400">Total Points</p>
            <p className="text-lg font-mono font-bold text-cyan-400 tabular-nums">
              {(profile?.totalPoints ?? 0).toLocaleString()}
            </p>
          </div>
          <div className="bg-slate-900 rounded-xl px-4 py-2.5">
            <p className="text-[11px] text-slate-400">Best Score</p>
            <p className="text-lg font-mono font-bold text-sky-400 tabular-nums">
              {(profile?.bestScore ?? 0).toLocaleString()}
            </p>
          </div>
          <div className="bg-slate-900 rounded-xl px-4 py-2.5 col-span-2 sm:col-span-1">
            <p className="text-[11px] text-slate-400">Flag Accuracy</p>
            <p className="text-lg font-mono font-bold text-amber-400 tabular-nums">
              {profile?.accuracy ?? 0}%
            </p>
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleSave}
          className="lg:col-span-5 bg-[#0F172A] border border-slate-800 rounded-2xl p-6 space-y-5 self-start"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-white">Identity & Tactical Crest</h2>
            <AvatarBadge avatarId={avatarId} size="sm" />
          </div>

          {error && (
            <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-3">
              {error}
            </p>
          )}
          {savedBanner && (
            <p className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-lg p-3 flex items-center gap-2">
              <Check className="w-4 h-4" />
              Profile updated across server & Firestore.
            </p>
          )}

          <div>
            <label htmlFor="profile-username" className="block text-xs font-medium text-slate-300 mb-1.5">
              Display Username
            </label>
            <input
              id="profile-username"
              type="text"
              minLength={2}
              maxLength={32}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-sm text-white focus:outline-none focus:border-sky-500"
            />
          </div>

          <div>
            <p className="text-xs font-medium text-slate-300 mb-2">Leaderboard Crest Emblem</p>
            <div className="grid grid-cols-3 gap-2.5">
              {AVATAR_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAvatarId(opt.id)}
                  className={`p-3 rounded-xl border flex flex-col items-center gap-2 transition-colors ${
                    avatarId === opt.id
                      ? 'bg-sky-500/15 border-sky-400'
                      : 'bg-slate-900 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <AvatarBadge avatarId={opt.id} size="sm" />
                  <span className="text-[11px] text-slate-300 truncate max-w-full">{opt.label}</span>
                </button>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-sm transition-colors disabled:opacity-60"
          >
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </form>

        <div className="lg:col-span-7 space-y-6">
          <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Award className="w-5 h-5 text-amber-400" />
                <h2 className="text-lg font-bold text-white">Achievements</h2>
              </div>
              <span className="text-xs font-mono text-slate-400 tabular-nums">
                {earned.size} / {ACHIEVEMENT_CATALOG.length} Unlocked
              </span>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              {ACHIEVEMENT_CATALOG.map((meta) => {
                const unlocked = earned.has(meta.id);
                return (
                  <div
                    key={meta.id}
                    className={`p-4 rounded-xl border ${
                      unlocked
                        ? 'bg-sky-500/10 border-sky-500/40'
                        : 'bg-slate-900/50 border-slate-800/80 opacity-60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-white">{meta.title}</p>
                      {unlocked ? (
                        <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
                      ) : (
                        <Shield className="w-4 h-4 text-slate-600 shrink-0" />
                      )}
                    </div>
                    <p className="text-xs text-slate-400 mt-1">{meta.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-6 space-y-3">
            <h2 className="text-lg font-bold text-white">Latest Match Snapshots</h2>
            {history.length > 0 ? (
              <div className="divide-y divide-slate-800/70">
                {history.slice(0, 5).map((h) => (
                  <div key={h.sessionId} className="py-2.5 flex items-center justify-between text-sm gap-4">
                    <span className="text-slate-300 capitalize">
                      {h.mode} · {h.difficulty} · Attempt #{h.attemptNumber}
                    </span>
                    <span className="font-mono text-xs text-slate-400 tabular-nums">
                      {h.completionTime}s · {h.score.toLocaleString()} pts ({h.result})
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">No matches recorded yet.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
