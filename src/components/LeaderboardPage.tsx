import React, { useEffect, useMemo, useState } from 'react';
import { Award, ChevronLeft, ChevronRight, Crown, Medal, Trophy } from 'lucide-react';
import {
  getUtcDateKey,
  getUtcWeekKey,
  subscribeToLeaderboard,
} from '../services/firestoreService';
import { getLeaderboardApi } from '../services/gameApi';
import type { Difficulty, LeaderboardEntry, LeaderboardPeriod } from '../types/game';
import { AvatarBadge } from './AvatarBadge';

interface LeaderboardPageProps {
  currentUid: string;
}

export function LeaderboardPage({ currentUid }: LeaderboardPageProps) {
  const [period, setPeriod] = useState<LeaderboardPeriod>('daily');
  const [difficulty, setDifficulty] = useState<Difficulty | 'all'>('all');
  const [page, setPage] = useState(1);
  const [apiEntries, setApiEntries] = useState<LeaderboardEntry[]>([]);
  const [firestoreEntries, setFirestoreEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const pageSize = 12;

  const periodId = useMemo(() => {
    if (period === 'daily') return `daily-${getUtcDateKey()}`;
    if (period === 'weekly') return `weekly-${getUtcWeekKey()}`;
    return 'all-time';
  }, [period]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    getLeaderboardApi(period, difficulty, 1, 50)
      .then((res) => {
        if (active) setApiEntries(res.entries);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load rankings.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [period, difficulty]);

  useEffect(() => {
    const unsubscribe = subscribeToLeaderboard(
      periodId,
      (rows) => {
        setFirestoreEntries(rows);
      },
      () => {
        // Fallback smoothly to authoritative backend entries
      }
    );
    return unsubscribe;
  }, [periodId]);

  const mergedEntries = useMemo(() => {
    const byUid = new Map<string, LeaderboardEntry>();
    for (const row of apiEntries) {
      byUid.set(row.uid, row);
    }
    for (const row of firestoreEntries) {
      if (difficulty !== 'all' && row.difficulty !== difficulty) continue;
      const existing = byUid.get(row.uid);
      const isBetterRow =
        !existing ||
        row.score > existing.score ||
        (row.score === existing.score && row.completionTime < existing.completionTime) ||
        (row.score === existing.score &&
          row.completionTime === existing.completionTime &&
          new Date(row.updatedAt).getTime() < new Date(existing.updatedAt).getTime());
      if (isBetterRow) {
        byUid.set(row.uid, row);
      }
    }
    const list = Array.from(byUid.values()).sort(
      (a, b) =>
        b.score - a.score ||
        a.completionTime - b.completionTime ||
        new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime()
    );
    return list.map((entry, idx) => ({ ...entry, rank: idx + 1 }));
  }, [apiEntries, firestoreEntries, difficulty]);

  const totalPages = Math.max(1, Math.ceil(mergedEntries.length / pageSize));
  const pagedEntries = mergedEntries.slice((page - 1) * pageSize, page * pageSize);
  const myEntry = mergedEntries.find((e) => e.uid === currentUid) || null;
  const topThree = mergedEntries.slice(0, 3);

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-cyan-400 font-medium">Real-Time Rankings · Score → Time → Timestamp</p>
          <h1 className="text-3xl font-bold text-white mt-0.5">Global Leaderboard</h1>
        </div>
        {myEntry && (
          <div className="bg-[#0F172A] border border-sky-500/40 rounded-xl px-4 py-2.5 flex items-center gap-4 text-sm">
            <span className="text-slate-400">Your Rank:</span>
            <span className="font-mono font-bold text-sky-400 tabular-nums">#{myEntry.rank}</span>
            <span className="font-mono font-semibold text-white tabular-nums">
              {myEntry.score.toLocaleString()} pts
            </span>
          </div>
        )}
      </div>

      {/* Period & Difficulty Filters */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-[#0F172A] border border-slate-800 rounded-xl">
          {(
            [
              { id: 'daily', label: 'Daily Challenge' },
              { id: 'weekly', label: 'This Week' },
              { id: 'all-time', label: 'All-Time' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setPeriod(tab.id);
                setPage(1);
              }}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                period === tab.id
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#0F172A] border border-slate-800 rounded-xl">
          {(['all', 'easy', 'medium', 'hard'] as const).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => {
                setDifficulty(d);
                setPage(1);
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors whitespace-nowrap shrink-0 ${
                difficulty === d
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {d}
            </button>
          ))}
        </div>
      </div>

      {/* Top 3 Podium */}
      {topThree.length > 0 && (
        <div className="grid md:grid-cols-3 gap-4 items-end">
          {[topThree[1], topThree[0], topThree[2]].map((entry, slotIdx) => {
            if (!entry) return <div key={`empty-${slotIdx}`} className="hidden md:block" />;
            const isFirst = entry.rank === 1;
            const isSelf = entry.uid === currentUid;
            return (
              <div
                key={entry.uid}
                className={`bg-[#0F172A] rounded-2xl p-6 border text-center space-y-3 ${
                  isFirst
                    ? 'border-amber-400/50 md:pb-8'
                    : entry.rank === 2
                      ? 'border-slate-600/60'
                      : 'border-amber-700/50'
                } ${isSelf ? 'ring-2 ring-sky-400/60' : ''}`}
              >
                <div className="flex justify-center">
                  {isFirst ? (
                    <Crown className="w-7 h-7 text-amber-400" />
                  ) : entry.rank === 2 ? (
                    <Medal className="w-6 h-6 text-slate-300" />
                  ) : (
                    <Award className="w-6 h-6 text-amber-600" />
                  )}
                </div>
                <div className="flex justify-center">
                  <AvatarBadge avatarId={entry.avatarId} size="lg" />
                </div>
                <div>
                  <p className="text-xs font-mono text-slate-400 tabular-nums">Rank #{entry.rank}</p>
                  <h3 className="text-lg font-bold text-white truncate">{entry.username}</h3>
                  <p className="text-xs text-slate-400 capitalize">
                    {entry.difficulty} · {entry.challengeDate}
                  </p>
                </div>
                <div className="pt-2 border-t border-slate-800">
                  <p className="text-2xl font-mono font-bold text-sky-400 tabular-nums">
                    {entry.score.toLocaleString()}
                  </p>
                  <p className="text-xs font-mono text-slate-400 tabular-nums mt-0.5">
                    {entry.completionTime}s · {entry.accuracy}% accuracy
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Rankings Table */}
      <div className="bg-[#0F172A] border border-slate-800 rounded-2xl overflow-hidden">
        {loading && mergedEntries.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-400">Loading leaderboard...</div>
        ) : error && mergedEntries.length === 0 ? (
          <div className="p-12 text-center text-sm text-rose-300">{error}</div>
        ) : mergedEntries.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Trophy className="w-8 h-8 text-slate-600 mx-auto" />
            <p className="text-sm font-semibold text-slate-300">No ranked entries found</p>
            <p className="text-xs text-slate-500">
              Win a Daily Challenge or Classic game to post a verified score.
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 text-xs text-slate-400">
                    <th className="py-3.5 px-5 font-medium">Rank</th>
                    <th className="py-3.5 px-5 font-medium">Player</th>
                    <th className="py-3.5 px-5 font-medium">Difficulty / Mode</th>
                    <th className="py-3.5 px-5 font-medium">Challenge Date</th>
                    <th className="py-3.5 px-5 font-medium text-right">Time</th>
                    <th className="py-3.5 px-5 font-medium text-right">Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-sm">
                  {pagedEntries.map((entry) => {
                    const isSelf = entry.uid === currentUid;
                    return (
                      <tr
                        key={entry.uid}
                        className={isSelf ? 'bg-sky-500/10' : 'hover:bg-slate-900/50'}
                      >
                        <td className="py-3.5 px-5 font-mono font-bold text-slate-300 tabular-nums">
                          #{entry.rank}
                        </td>
                        <td className="py-3.5 px-5">
                          <div className="flex items-center gap-3">
                            <AvatarBadge avatarId={entry.avatarId} size="sm" />
                            <span className="font-semibold text-white">
                              {entry.username}
                              {isSelf && (
                                <span className="ml-2 text-xs text-sky-400 font-normal">(You)</span>
                              )}
                            </span>
                          </div>
                        </td>
                        <td className="py-3.5 px-5 text-slate-300 capitalize">
                          {entry.difficulty} · {entry.mode}
                        </td>
                        <td className="py-3.5 px-5 font-mono text-xs text-slate-400 tabular-nums">
                          {entry.challengeDate}
                        </td>
                        <td className="py-3.5 px-5 text-right font-mono text-slate-300 tabular-nums">
                          {entry.completionTime}s
                        </td>
                        <td className="py-3.5 px-5 text-right font-mono font-bold text-sky-400 tabular-nums">
                          {entry.score.toLocaleString()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between px-5 py-3.5 border-t border-slate-800 text-xs text-slate-400">
                <span className="tabular-nums">
                  Page {page} of {totalPages} · {mergedEntries.length} players
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 disabled:opacity-40"
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 disabled:opacity-40"
                    aria-label="Next page"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
