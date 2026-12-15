import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Award,
  Bomb,
  CheckCircle2,
  Flag,
  HelpCircle,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Trophy,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import { soundFx } from '../lib/sound';
import {
  finishGameApi,
  revealCellApi,
  toggleFlagApi,
  togglePauseApi,
} from '../services/gameApi';
import type { Difficulty, GameMode, GameSessionClientView } from '../types/game';

interface GameBoardProps {
  session: GameSessionClientView;
  onSessionChange: (next: GameSessionClientView) => void;
  onSessionCompleted: (completed: GameSessionClientView) => Promise<void>;
  onRestart: (mode: GameMode, difficulty: Difficulty) => Promise<void>;
  onExit: () => void;
  onOpenLeaderboard: () => void;
}

const NUMBER_COLORS: Record<number, string> = {
  1: 'text-sky-400',
  2: 'text-emerald-400',
  3: 'text-rose-400',
  4: 'text-indigo-400',
  5: 'text-amber-400',
  6: 'text-cyan-300',
  7: 'text-slate-200',
  8: 'text-fuchsia-400',
};

export function GameBoard({
  session,
  onSessionChange,
  onSessionCompleted,
  onRestart,
  onExit,
  onOpenLeaderboard,
}: GameBoardProps) {
  const [paused, setPaused] = useState(false);
  const [flagMode, setFlagMode] = useState(false);
  const [muted, setMuted] = useState(() => soundFx.isMuted());
  const [elapsed, setElapsed] = useState(session.elapsedSeconds);
  const [busyCoord, setBusyCoord] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showInstructions, setShowInstructions] = useState(false);
  const [focusedCell, setFocusedCell] = useState<{ row: number; col: number }>({
    row: session.safeStartCell?.row ?? 0,
    col: session.safeStartCell?.col ?? 0,
  });
  const completionHandledRef = useRef<string | null>(null);

  useEffect(() => {
    setPaused(false);
    setErrorMsg(null);
    setBusyCoord(null);
    setFocusedCell({
      row: session.safeStartCell?.row ?? 0,
      col: session.safeStartCell?.col ?? 0,
    });
  }, [session.sessionId, session.safeStartCell?.row, session.safeStartCell?.col]);

  useEffect(() => {
    setElapsed(session.elapsedSeconds);
    if (session.status !== 'active') {
      setPaused(false);
    }
  }, [session.sessionId, session.elapsedSeconds, session.status]);

  useEffect(() => {
    if (session.status !== 'active' || paused) return;
    const baseElapsed = session.elapsedSeconds;
    const anchorMs = Date.now();
    const timer = window.setInterval(() => {
      const delta = Math.max(0, Math.floor((Date.now() - anchorMs) / 1000));
      setElapsed(baseElapsed + delta);
    }, 500);
    return () => window.clearInterval(timer);
  }, [session.status, session.sessionId, session.elapsedSeconds, paused]);

  const revealedMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of session.revealedCells) {
      map.set(`${c.row},${c.col}`, c.adjacent);
    }
    return map;
  }, [session.revealedCells]);

  const flaggedSet = useMemo(() => {
    const set = new Set<string>();
    for (const c of session.flaggedCells) {
      set.add(`${c.row},${c.col}`);
    }
    return set;
  }, [session.flaggedCells]);

  const mineSet = useMemo(() => {
    const set = new Set<string>();
    if (session.mineLocations) {
      for (const m of session.mineLocations) {
        set.add(`${m.row},${m.col}`);
      }
    }
    return set;
  }, [session.mineLocations]);

  const handleToggleMute = () => {
    setMuted(soundFx.toggleMute());
  };

  const handleTogglePause = async () => {
    if (session.mode === 'daily' || session.status !== 'active') return;
    setErrorMsg(null);
    try {
      const res = await togglePauseApi(session.sessionId);
      setPaused(res.paused);
      onSessionChange(res.session);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to toggle pause.');
    }
  };

  const handleReveal = useCallback(
    async (row: number, col: number) => {
      const key = `${row},${col}`;
      if (session.status !== 'active' || paused || busyCoord) return;
      if (revealedMap.has(key) || flaggedSet.has(key)) return;

      setErrorMsg(null);
      setBusyCoord(key);
      try {
        const res = await revealCellApi(session.sessionId, row, col);
        onSessionChange(res.session);

        if (res.session.status === 'lost') {
          soundFx.playExplosion();
          if (completionHandledRef.current !== res.session.sessionId) {
            completionHandledRef.current = res.session.sessionId;
            await onSessionCompleted(res.session);
          }
        } else if (res.session.status === 'won') {
          soundFx.playVictory();
          if (completionHandledRef.current !== res.session.sessionId) {
            completionHandledRef.current = res.session.sessionId;
            await onSessionCompleted(res.session);
          }
        } else {
          soundFx.playReveal(res.newlyRevealed.length);
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Action failed.');
      } finally {
        setBusyCoord(null);
      }
    },
    [session.status, session.sessionId, paused, busyCoord, revealedMap, flaggedSet, onSessionChange, onSessionCompleted]
  );

  const handleFlag = useCallback(
    async (row: number, col: number) => {
      const key = `${row},${col}`;
      if (session.status !== 'active' || paused || busyCoord) return;
      if (revealedMap.has(key)) return;

      const wasFlagged = flaggedSet.has(key);
      setErrorMsg(null);
      setBusyCoord(key);
      try {
        const res = await toggleFlagApi(session.sessionId, row, col);
        soundFx.playFlag(!wasFlagged);
        onSessionChange(res.session);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to toggle flag.');
      } finally {
        setBusyCoord(null);
      }
    },
    [session.status, session.sessionId, paused, busyCoord, revealedMap, flaggedSet, onSessionChange]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (session.status !== 'active') return;

      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        setFocusedCell((c) => ({ row: Math.max(0, c.row - 1), col: c.col }));
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        setFocusedCell((c) => ({ row: Math.min(session.rows - 1, c.row + 1), col: c.col }));
      } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        setFocusedCell((c) => ({ row: c.row, col: Math.max(0, c.col - 1) }));
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        setFocusedCell((c) => ({ row: c.row, col: Math.min(session.cols - 1, c.col + 1) }));
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (flagMode) {
          void handleFlag(focusedCell.row, focusedCell.col);
        } else {
          void handleReveal(focusedCell.row, focusedCell.col);
        }
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        void handleFlag(focusedCell.row, focusedCell.col);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [session.status, session.rows, session.cols, focusedCell, flagMode, handleReveal, handleFlag]);

  const handleRestartClick = async () => {
    setErrorMsg(null);
    if (session.status === 'active') {
      try {
        await finishGameApi(session.sessionId, 'abandon');
      } catch {
        // ignore if already finished
      }
    }
    completionHandledRef.current = null;
    await onRestart(session.mode, session.difficulty);
  };

  const remainingMines = Math.max(0, session.mines - session.flaggedCount);
  const tileSizeClass =
    session.cols <= 9
      ? 'w-11 h-11 text-base'
      : session.cols <= 16
        ? 'w-8 h-8 sm:w-9 sm:h-9 text-sm'
        : 'w-7 h-7 sm:w-8 sm:h-8 text-xs';

  const formatTimer = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-6 space-y-5">
      {/* Top Game HUD */}
      <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onExit}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-200 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Exit
            </button>
            <div>
              <p className="text-xs text-cyan-400 font-medium capitalize">
                {session.mode} Mode · {session.difficulty} ({session.rows}×{session.cols}) · Attempt #{session.attemptNumber}
              </p>
              <p className="text-xs text-slate-400">
                Safe Progress: <span className="font-mono text-white tabular-nums">{session.revealedCount}/{session.totalSafeTiles}</span>
                {session.mode === 'practice' && ' · Unranked Practice'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setFlagMode((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                flagMode
                  ? 'bg-rose-500/20 border-rose-500 text-rose-200'
                  : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white'
              }`}
              title="Toggle Flag Placement Mode (or right-click / press F)"
            >
              <Flag className="w-3.5 h-3.5" />
              {flagMode ? 'Flag Mode: ON' : 'Flag Mode: OFF'}
            </button>

            {session.mode !== 'daily' && (
              <button
                type="button"
                disabled={session.status !== 'active'}
                onClick={handleTogglePause}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-200 transition-colors disabled:opacity-50"
              >
                {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                {paused ? 'Resume' : 'Pause'}
              </button>
            )}

            <button
              type="button"
              onClick={handleRestartClick}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {session.mode === 'daily' ? 'Retry Daily' : 'New Game'}
            </button>

            <button
              type="button"
              onClick={handleToggleMute}
              className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300"
              aria-label={muted ? 'Unmute game sounds' : 'Mute game sounds'}
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setShowInstructions((v) => !v)}
              className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300"
              aria-label="Toggle game instructions"
            >
              <HelpCircle className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Metrics Row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-[#0B1120] border border-slate-800/80 rounded-xl px-4 py-2.5 flex items-center justify-between">
            <span className="text-xs text-slate-400">Mines Left</span>
            <span className="font-mono text-lg font-bold text-rose-400 tabular-nums">{remainingMines}</span>
          </div>
          <div className="bg-[#0B1120] border border-slate-800/80 rounded-xl px-4 py-2.5 flex items-center justify-between">
            <span className="text-xs text-slate-400">Flags Placed</span>
            <span className="font-mono text-lg font-bold text-amber-400 tabular-nums">
              {session.flaggedCount}/{session.mines}
            </span>
          </div>
          <div className="bg-[#0B1120] border border-slate-800/80 rounded-xl px-4 py-2.5 flex items-center justify-between">
            <span className="text-xs text-slate-400">Elapsed</span>
            <span className="font-mono text-lg font-bold text-white tabular-nums">
              {formatTimer(elapsed)}
            </span>
          </div>
          <div className="bg-[#0B1120] border border-slate-800/80 rounded-xl px-4 py-2.5 flex items-center justify-between">
            <span className="text-xs text-slate-400">Server Score</span>
            <span className="font-mono text-lg font-bold text-sky-400 tabular-nums">
              {session.score.toLocaleString()}
            </span>
          </div>
        </div>

        {showInstructions && (
          <div className="p-3.5 rounded-xl bg-slate-900/90 border border-slate-800 text-xs text-slate-300 flex flex-wrap items-center justify-between gap-2">
            <span>
              Left-click (or Space/Enter) reveals a tile. Right-click (or F / Flag Mode) places or removes a flag.
            </span>
            <span className="text-cyan-400">
              Arrow keys / WASD navigate tiles · Reveal all {session.totalSafeTiles} safe tiles to win.
            </span>
          </div>
        )}

        {errorMsg && (
          <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      {/* Interactive Board Arena */}
      <div className="relative bg-[#0B1120] border border-sky-500/30 rounded-2xl p-4 sm:p-6 overflow-x-auto touch-pan-x">
        <div className="flex justify-center min-w-max">
          <div
            className="grid gap-1 select-none"
            style={{ gridTemplateColumns: `repeat(${session.cols}, minmax(0, 1fr))` }}
            role="grid"
            aria-label="Minesweeper game board"
          >
            {Array.from({ length: session.rows }).map((_, r) =>
              Array.from({ length: session.cols }).map((__, c) => {
                const key = `${r},${c}`;
                const isRevealed = revealedMap.has(key);
                const adjacent = revealedMap.get(key) ?? 0;
                const isFlagged = flaggedSet.has(key);
                const isMine = mineSet.has(key);
                const isExploded =
                  session.explodedCell?.row === r && session.explodedCell?.col === c;
                const isSafeStartHint =
                  session.mode === 'daily' &&
                  session.revealedCount === 0 &&
                  session.safeStartCell?.row === r &&
                  session.safeStartCell?.col === c;
                const isFocused = focusedCell.row === r && focusedCell.col === c;

                let cellStyle =
                  'bg-[#162038] hover:bg-[#1E2C4D] border border-slate-700/80 text-white shadow-inner';

                if (isExploded) {
                  cellStyle = 'bg-rose-600 border border-rose-400 text-white';
                } else if (session.status !== 'active' && isMine && !isFlagged) {
                  cellStyle = 'bg-rose-950/70 border border-rose-700/60 text-rose-300';
                } else if (isRevealed) {
                  cellStyle = 'bg-[#090E1A] border border-slate-800/70 animate-tile-pop';
                } else if (isFlagged) {
                  cellStyle = 'bg-rose-500/15 border border-rose-500/70 text-rose-400';
                } else if (isSafeStartHint) {
                  cellStyle =
                    'bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400 text-sky-300';
                }

                return (
                  <button
                    key={key}
                    type="button"
                    disabled={session.status !== 'active' && !isRevealed}
                    onClick={() => {
                      setFocusedCell({ row: r, col: c });
                      if (flagMode) {
                        void handleFlag(r, c);
                      } else {
                        void handleReveal(r, c);
                      }
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setFocusedCell({ row: r, col: c });
                      void handleFlag(r, c);
                    }}
                    aria-label={`Row ${r + 1} Column ${c + 1}${
                      isRevealed
                        ? `, revealed${adjacent > 0 ? `, ${adjacent} adjacent mines` : ', empty'}`
                        : isFlagged
                          ? ', flagged'
                          : ', unrevealed'
                    }`}
                    className={`${tileSizeClass} rounded-md font-mono font-bold flex items-center justify-center transition-transform duration-100 active:scale-95 ${cellStyle} ${
                      isFocused && session.status === 'active'
                        ? 'ring-2 ring-sky-400 ring-offset-1 ring-offset-[#0B1120]'
                        : ''
                    }`}
                  >
                    {isExploded ? (
                      <Bomb className="w-4 h-4 text-white" />
                    ) : session.status !== 'active' && isMine && !isFlagged ? (
                      <Bomb className="w-4 h-4 text-rose-300" />
                    ) : isFlagged ? (
                      <Flag className="w-4 h-4 text-rose-400 fill-rose-500" />
                    ) : isRevealed ? (
                      adjacent > 0 ? (
                        <span className={NUMBER_COLORS[adjacent] || 'text-white'}>{adjacent}</span>
                      ) : null
                    ) : isSafeStartHint ? (
                      <span className="text-[10px] font-sans font-bold text-sky-300">GO</span>
                    ) : null}
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Pause Curtain */}
        {paused && session.status === 'active' && (
          <div className="absolute inset-0 bg-[#070B19]/95 flex flex-col items-center justify-center p-6 text-center z-20 rounded-2xl">
            <Pause className="w-10 h-10 text-sky-400 mb-3" />
            <h3 className="text-xl font-bold text-white">Game Paused</h3>
            <p className="text-sm text-slate-400 mt-1 mb-5">
              Timer is suspended while the board is concealed.
            </p>
            <button
              type="button"
              onClick={handleTogglePause}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-sm transition-colors"
            >
              <Play className="w-4 h-4 fill-current" />
              Resume Match
            </button>
          </div>
        )}
      </div>

      {/* Win / Loss Completion Modal */}
      {(session.status === 'won' || session.status === 'lost') && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="completion-modal-title"
        >
          <div className="w-full max-w-md bg-[#0F172A] border border-slate-800 rounded-2xl p-6 space-y-5 shadow-2xl">
            <div className="flex items-center gap-3">
              {session.status === 'won' ? (
                <div className="w-12 h-12 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
              ) : (
                <div className="w-12 h-12 rounded-xl bg-rose-500/15 text-rose-400 flex items-center justify-center">
                  <XCircle className="w-7 h-7" />
                </div>
              )}
              <div>
                <h2 id="completion-modal-title" className="text-xl font-bold text-white">
                  {session.status === 'won' ? 'Board Cleared!' : 'Mine Detonated'}
                </h2>
                <p className="text-xs text-slate-400 capitalize">
                  {session.mode} Mode · {session.difficulty} · Attempt #{session.attemptNumber}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="bg-slate-900 rounded-xl p-3.5">
                <p className="text-xs text-slate-400">Final Score</p>
                <p className="text-2xl font-mono font-bold text-sky-400 tabular-nums mt-0.5">
                  {session.score.toLocaleString()}
                </p>
              </div>
              <div className="bg-slate-900 rounded-xl p-3.5">
                <p className="text-xs text-slate-400">Completion Time</p>
                <p className="text-2xl font-mono font-bold text-white tabular-nums mt-0.5">
                  {formatTimer(session.elapsedSeconds)}
                </p>
              </div>
              <div className="bg-slate-900 rounded-xl p-3.5">
                <p className="text-xs text-slate-400">Correct Flags</p>
                <p className="text-lg font-mono font-semibold text-emerald-400 tabular-nums mt-0.5">
                  {session.correctFlags} / {session.mines}
                </p>
              </div>
              <div className="bg-slate-900 rounded-xl p-3.5">
                <p className="text-xs text-slate-400">Accuracy / Speed Bonus</p>
                <p className="text-lg font-mono font-semibold text-cyan-400 tabular-nums mt-0.5">
                  {session.accuracy ?? 0}% · +{session.timeBonusAwarded ?? 0}
                </p>
              </div>
            </div>

            {session.newlyAwardedAchievements && session.newlyAwardedAchievements.length > 0 && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-center gap-2">
                <Award className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  Achievement Unlocked: {session.newlyAwardedAchievements.join(', ').replace(/_/g, ' ')}
                </span>
              </div>
            )}

            <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-900/70 border border-slate-800 text-[11px] font-mono text-slate-400">
              <span className="inline-flex items-center gap-1.5 text-emerald-400">
                <ShieldCheck className="w-3.5 h-3.5" />
                Server Verified ({session.scoringVersion})
              </span>
              <span className="truncate max-w-[160px]">
                Receipt {session.serverSignature.slice(0, 12)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleRestartClick}
                className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-sm transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                {session.mode === 'daily' ? 'Retry Daily' : 'Play Again'}
              </button>
              <button
                type="button"
                onClick={onOpenLeaderboard}
                className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold text-sm transition-colors"
              >
                <Trophy className="w-4 h-4 text-amber-400" />
                Leaderboard
              </button>
              <button
                type="button"
                onClick={onExit}
                className="w-full py-2 px-4 rounded-xl border border-slate-800 hover:bg-slate-900 text-slate-300 text-xs font-semibold transition-colors"
              >
                Return to Dashboard
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
