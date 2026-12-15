import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Eye, History, X } from 'lucide-react';
import type { Difficulty, GameHistoryRecord, GameMode } from '../types/game';

interface HistoryPageProps {
  history: GameHistoryRecord[];
}

export function HistoryPage({ history }: HistoryPageProps) {
  const [modeFilter, setModeFilter] = useState<GameMode | 'all'>('all');
  const [difficultyFilter, setDifficultyFilter] = useState<Difficulty | 'all'>('all');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [selectedRecord, setSelectedRecord] = useState<GameHistoryRecord | null>(null);
  const [page, setPage] = useState(1);
  const pageSize = 12;

  const filtered = useMemo(() => {
    return history.filter((item) => {
      if (modeFilter !== 'all' && item.mode !== modeFilter) return false;
      if (difficultyFilter !== 'all' && item.difficulty !== difficultyFilter) return false;
      if (dateFilter) {
        const matchesCreated = item.createdAt.startsWith(dateFilter);
        const matchesChallenge = item.challengeId === `daily-${dateFilter}`;
        if (!matchesCreated && !matchesChallenge) return false;
      }
      return true;
    });
  }, [history, modeFilter, difficultyFilter, dateFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const rows = filtered.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-cyan-400 font-medium">Immutable Match Ledger</p>
          <h1 className="text-3xl font-bold text-white mt-0.5">Game History</h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#0F172A] border border-slate-800 rounded-xl">
            {(['all', 'daily', 'classic', 'practice'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setModeFilter(m);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors ${
                  modeFilter === m ? 'bg-sky-500 text-slate-950' : 'text-slate-300 hover:text-white'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by difficulty"
            value={difficultyFilter}
            onChange={(e) => {
              setDifficultyFilter(e.target.value as Difficulty | 'all');
              setPage(1);
            }}
            className="px-3 py-2 rounded-xl bg-[#0F172A] border border-slate-800 text-xs font-semibold text-slate-200 focus:outline-none focus:border-sky-500"
          >
            <option value="all">All Difficulties</option>
            <option value="easy">Easy (9×9)</option>
            <option value="medium">Medium (16×16)</option>
            <option value="hard">Hard (16×30)</option>
          </select>

          <div className="flex items-center gap-1.5">
            <input
              type="date"
              aria-label="Filter by UTC date"
              value={dateFilter}
              onChange={(e) => {
                setDateFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-1.5 rounded-xl bg-[#0F172A] border border-slate-800 text-xs font-mono text-slate-200 focus:outline-none focus:border-sky-500"
            />
            {dateFilter && (
              <button
                type="button"
                onClick={() => {
                  setDateFilter('');
                  setPage(1);
                }}
                className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-300"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="bg-[#0F172A] border border-slate-800 rounded-2xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <History className="w-8 h-8 text-slate-600 mx-auto" />
            <p className="text-sm font-semibold text-slate-300">No matches in this filter</p>
            <p className="text-xs text-slate-500">
              Complete a game or adjust your mode, difficulty, or date filters.
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 text-xs text-slate-400">
                    <th className="py-3.5 px-4 font-medium">Date</th>
                    <th className="py-3.5 px-4 font-medium">Session ID</th>
                    <th className="py-3.5 px-4 font-medium">Mode / Attempt</th>
                    <th className="py-3.5 px-4 font-medium">Difficulty</th>
                    <th className="py-3.5 px-4 font-medium text-right">Correct / Wrong Flags</th>
                    <th className="py-3.5 px-4 font-medium text-right">Time</th>
                    <th className="py-3.5 px-4 font-medium text-right">Score</th>
                    <th className="py-3.5 px-4 font-medium text-right">Result</th>
                    <th className="py-3.5 px-4 font-medium text-right">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-sm">
                  {rows.map((item) => (
                    <tr key={item.sessionId} className="hover:bg-slate-900/50">
                      <td className="py-3.5 px-4 text-slate-300 text-xs font-mono tabular-nums whitespace-nowrap">
                        {new Date(item.createdAt).toLocaleString()}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-mono text-slate-400 tabular-nums">
                        {item.sessionId.slice(0, 14)}…
                      </td>
                      <td className="py-3.5 px-4 text-white font-medium capitalize whitespace-nowrap">
                        {item.mode} · #{item.attemptNumber}
                        {item.challengeId && item.mode === 'daily' ? (
                          <span className="block text-[11px] font-mono text-slate-400">
                            {item.challengeId}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-3.5 px-4 text-slate-300 capitalize">{item.difficulty}</td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        <span className="text-emerald-400">+{item.correctFlags}</span>
                        <span className="text-slate-600 mx-1">/</span>
                        <span className="text-rose-400">-{item.incorrectFlags}</span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-slate-300 tabular-nums">
                        {item.completionTime}s
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-bold text-sky-400 tabular-nums">
                        {item.score.toLocaleString()}
                      </td>
                      <td className="py-3.5 px-4 text-right font-semibold">
                        <span className={item.result === 'won' ? 'text-emerald-400' : 'text-rose-400'}>
                          {item.result === 'won' ? 'Won' : 'Lost'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedRecord(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between px-5 py-3.5 border-t border-slate-800 text-xs text-slate-400">
                <span className="tabular-nums">
                  Page {page} of {totalPages} · {filtered.length} matches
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

      {selectedRecord && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="history-detail-title"
        >
          <div className="w-full max-w-lg bg-[#0F172A] border border-slate-800 rounded-2xl p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-mono text-cyan-400">{selectedRecord.sessionId}</p>
                <h2 id="history-detail-title" className="text-xl font-bold text-white capitalize mt-0.5">
                  {selectedRecord.mode} · {selectedRecord.difficulty} (Attempt #{selectedRecord.attemptNumber})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRecord(null)}
                className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
                aria-label="Close summary"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="bg-slate-900 rounded-xl p-3">
                <p className="text-slate-400">Final Score</p>
                <p className="text-lg font-mono font-bold text-sky-400 tabular-nums mt-0.5">
                  {selectedRecord.score.toLocaleString()} pts
                </p>
              </div>
              <div className="bg-slate-900 rounded-xl p-3">
                <p className="text-slate-400">Result & Time</p>
                <p className="text-lg font-mono font-bold text-white tabular-nums mt-0.5">
                  {selectedRecord.result.toUpperCase()} · {selectedRecord.completionTime}s
                </p>
              </div>
              <div className="bg-slate-900 rounded-xl p-3">
                <p className="text-slate-400">Correct Flags</p>
                <p className="text-base font-mono font-semibold text-emerald-400 tabular-nums mt-0.5">
                  {selectedRecord.correctFlags}
                </p>
              </div>
              <div className="bg-slate-900 rounded-xl p-3">
                <p className="text-slate-400">Incorrect Flags</p>
                <p className="text-base font-mono font-semibold text-rose-400 tabular-nums mt-0.5">
                  {selectedRecord.incorrectFlags}
                </p>
              </div>
              <div className="bg-slate-900 rounded-xl p-3">
                <p className="text-slate-400">Safe Tiles Revealed</p>
                <p className="text-base font-mono font-semibold text-white tabular-nums mt-0.5">
                  {selectedRecord.revealedCount}
                </p>
              </div>
              <div className="bg-slate-900 rounded-xl p-3">
                <p className="text-slate-400">Scoring Version</p>
                <p className="text-base font-mono font-semibold text-slate-200 mt-0.5">
                  {selectedRecord.scoringVersion}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs text-slate-400 pt-3 border-t border-slate-800">
              <span>Challenge: {selectedRecord.challengeId}</span>
              <span className="font-mono">{new Date(selectedRecord.createdAt).toLocaleString()}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
