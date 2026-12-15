import React, { useState } from 'react';
import { Calendar, ChevronRight, Flag, Layers, ShieldCheck, Timer, Trophy, Zap } from 'lucide-react';
import { useUtcCountdown } from '../hooks/useUtcCountdown';
import type { PublicOverviewResponse } from '../services/gameApi';
import { AvatarBadge } from './AvatarBadge';

interface LandingPageProps {
  overview: PublicOverviewResponse | null;
  onPlayNow: () => void;
  onOpenAuth: () => void;
  onNavigateLeaderboard: () => void;
}

const HERO_IMAGE =
  '/assets/aistudio/ncxLPZRQuQqaUDVpquBr5fBMV9G1w40k2OojuxPRrmM76L1pRniPanKCJRDZHVbTju79h6hv0A6UulfdIu5WYomrxzj_tHfOub1rW4Ga0M5W4nqqSL6eVHjiI0a01TzF5g1WVQf09iFDIWqu0KXHGoBjccv3dqG1GBFTTFjL8C0eDfZuKHnB6Hgcbqua3SVn_00d1c46d.jpg';
const DAILY_IMAGE = '/assets/aistudio/8_b74a972b.jpg';

export function LandingPage({
  overview,
  onPlayNow,
  onOpenAuth,
  onNavigateLeaderboard,
}: LandingPageProps) {
  const countdown = useUtcCountdown(overview?.dailyChallenge?.nextResetUtc);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [dailyImgFailed, setDailyImgFailed] = useState(false);

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-10 space-y-16">
      {/* Hero Split */}
      <section className="grid lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-7 flex flex-col justify-between bg-[#0F172A] border border-slate-800/90 rounded-2xl p-8 space-y-8">
          <div className="space-y-4">
            <p className="text-xs font-medium text-cyan-400 tracking-wide">
              Think Fast. Flag Smart. Rule the Board.
            </p>
            <h1
              className="text-4xl sm:text-5xl font-extrabold text-white leading-[1.06] tracking-tight"
              style={{ textWrap: 'balance' }}
            >
              THINK FAST. FLAG SMART.
            </h1>
            <p className="text-base text-slate-300 leading-relaxed max-w-xl">
              Compete individually on the exact same UTC Daily Flag Challenge board shared worldwide. Replay as many times as you want to beat your personal best—every tile reveal, flag, and speed bonus is validated on the server.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onPlayNow}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-sm transition-colors whitespace-nowrap shrink-0"
            >
              Play Now
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onOpenAuth}
              className="px-5 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold text-sm transition-colors whitespace-nowrap shrink-0"
            >
              Continue with Google
            </button>
          </div>

          <div className="grid grid-cols-3 gap-4 pt-6 border-t border-slate-800/80 text-sm">
            <div>
              <p className="text-xs text-slate-400">Daily Board</p>
              <p className="font-mono font-semibold text-white tabular-nums mt-0.5">
                {overview?.dailyChallenge
                  ? `${overview.dailyChallenge.rows}×${overview.dailyChallenge.cols} · ${overview.dailyChallenge.mines} mines`
                  : '16×16 · 40 mines'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Next UTC Reset</p>
              <p className="font-mono font-semibold text-cyan-400 tabular-nums mt-0.5">{countdown}</p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Registered Players</p>
              <p className="font-mono font-semibold text-white tabular-nums mt-0.5">
                {overview?.totalPlayers ?? 0}
              </p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl overflow-hidden border border-slate-800/90 bg-[#0B1120] relative min-h-[320px]">
          {!heroImgFailed ? (
            <img
              src={HERO_IMAGE}
              alt="Minesweeper Flag Challenge tactical board artwork"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-gradient-to-br from-[#0F172A] to-[#070B19]">
              <Flag className="w-12 h-12 text-rose-500 mb-3" />
              <p className="text-lg font-bold text-white">Minesweeper Flag Challenge</p>
              <p className="text-sm text-slate-400 mt-1">Think Fast. Flag Smart. Rule the Board.</p>
            </div>
          )}
          <div className="absolute inset-x-0 bottom-0 p-5 bg-gradient-to-t from-slate-950 via-slate-950/80 to-transparent">
            <p className="text-xs text-cyan-300 font-medium">
              Free Competitive Play · Server-Validated Scoring
            </p>
          </div>
        </div>
      </section>

      {/* How to Play */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-white">How to Play</h2>
            <p className="text-sm text-slate-400 mt-1">
              Deduce mine coordinates from adjacent counts and maximize flag precision.
            </p>
          </div>
          <p className="text-xs font-mono text-slate-400 tabular-nums">
            Safe +{overview?.scoringConfig.safeRevealPoints ?? 10} · Correct Flag +{overview?.scoringConfig.correctFlagPoints ?? 100} · Wrong Flag {overview?.scoringConfig.incorrectFlagPenalty ?? -50} · Clear +{overview?.scoringConfig.boardCompleteBonus ?? 250} · Speed 0–{overview?.scoringConfig.timeBonusMax ?? 100}
          </p>
        </div>

        <div className="grid md:grid-cols-3 gap-6">
          <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-6 space-y-3">
            <div className="w-10 h-10 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center">
              <Zap className="w-5 h-5" />
            </div>
            <h3 className="text-lg font-semibold text-white">01. Reveal Safe Tiles</h3>
            <p className="text-sm text-slate-300 leading-relaxed">
              Left-click or press Enter to reveal tiles. Empty areas flood-fill automatically, and Classic & Practice boards protect your first click.
            </p>
          </div>

          <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-6 space-y-3">
            <div className="w-10 h-10 rounded-xl bg-rose-500/15 text-rose-400 flex items-center justify-center">
              <Flag className="w-5 h-5" />
            </div>
            <h3 className="text-lg font-semibold text-white">02. Flag Confirmed Mines</h3>
            <p className="text-sm text-slate-300 leading-relaxed">
              Right-click or toggle Flag Mode to mark mines. Each correct flag earns +100 pts; mis-flagging deducts 50 pts.
            </p>
          </div>

          <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-6 space-y-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 text-cyan-400 flex items-center justify-center">
              <Timer className="w-5 h-5" />
            </div>
            <h3 className="text-lg font-semibold text-white">03. Replay & Beat Your Best</h3>
            <p className="text-sm text-slate-300 leading-relaxed">
              Clear every non-mine cell to win (+250 plus 0–100 speed bonus). Unlimited Daily Challenge attempts—only your best score ranks.
            </p>
          </div>
        </div>
      </section>

      {/* Difficulty Tiers & Modes */}
      <section className="space-y-6">
        <div className="flex items-center gap-2.5">
          <Layers className="w-5 h-5 text-sky-400" />
          <h2 className="text-2xl font-bold text-white">Difficulty Tiers & Game Modes</h2>
        </div>
        <div className="grid md:grid-cols-3 gap-6">
          <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-6 space-y-2">
            <p className="text-xs font-mono text-emerald-400">9 × 9 GRID · 10 MINES</p>
            <h3 className="text-lg font-bold text-white">Easy</h3>
            <p className="text-sm text-slate-300 leading-relaxed">
              71 safe tiles with a 90s speed-bonus par target. Ideal for warming up flag accuracy and rapid opening logic.
            </p>
          </div>
          <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-6 space-y-2">
            <p className="text-xs font-mono text-sky-400">16 × 16 GRID · 40 MINES</p>
            <h3 className="text-lg font-bold text-white">Medium</h3>
            <p className="text-sm text-slate-300 leading-relaxed">
              216 safe tiles with a 240s speed-bonus target. The standard competitive tier for Daily Flag Challenge battles.
            </p>
          </div>
          <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-6 space-y-2">
            <p className="text-xs font-mono text-rose-400">16 × 30 GRID · 99 MINES</p>
            <h3 className="text-lg font-bold text-white">Hard</h3>
            <p className="text-sm text-slate-300 leading-relaxed">
              381 safe tiles with a 480s speed-bonus target. Deep constraint deduction built for veteran sweepers.
            </p>
          </div>
        </div>
      </section>

      {/* Daily Challenge & Leaderboard Preview Split */}
      <section className="grid lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-5 bg-[#0F172A] border border-slate-800 rounded-2xl overflow-hidden flex flex-col">
          <div className="h-44 relative bg-[#070B19]">
            {!dailyImgFailed ? (
              <img
                src={DAILY_IMAGE}
                alt="Daily Challenge UTC countdown visual"
                referrerPolicy="no-referrer"
                onError={() => setDailyImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-sky-950 to-slate-950">
                <Calendar className="w-10 h-10 text-sky-400" />
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#0F172A] via-transparent to-transparent" />
          </div>
          <div className="p-6 flex-1 flex flex-col justify-between space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>UTC Daily Flag Challenge</span>
                <span className="font-mono text-cyan-400 tabular-nums">{overview?.dailyChallenge?.dateUtc || 'Today'}</span>
              </div>
              <h3 className="text-xl font-bold text-white">Identical Seed. Unlimited Retries.</h3>
              <p className="text-sm text-slate-300 leading-relaxed">
                Every challenger faces the same hidden mine layout per UTC date. Replay to refine your route—your highest validated score stands on the Daily Leaderboard.
              </p>
            </div>
            <div className="flex items-center justify-between pt-4 border-t border-slate-800">
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span>Authoritative Backend</span>
              </div>
              <button
                type="button"
                onClick={onPlayNow}
                className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
              >
                Enter Daily Challenge
              </button>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 bg-[#0F172A] border border-slate-800 rounded-2xl p-6 flex flex-col justify-between space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <Trophy className="w-5 h-5 text-amber-400" />
              <h3 className="text-xl font-bold text-white">Global Leaderboard Preview</h3>
            </div>
            <button
              type="button"
              onClick={onNavigateLeaderboard}
              className="text-xs font-semibold text-sky-400 hover:text-sky-300 transition-colors whitespace-nowrap shrink-0"
            >
              View Full Rankings
            </button>
          </div>

          {overview && overview.topAllTime.length > 0 ? (
            <div className="divide-y divide-slate-800/80">
              {overview.topAllTime.map((entry, idx) => (
                <div key={`${entry.uid}-${idx}`} className="py-3 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-6 text-sm font-mono font-bold text-slate-400 tabular-nums">
                      #{idx + 1}
                    </span>
                    <AvatarBadge avatarId={entry.avatarId} size="sm" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{entry.username}</p>
                      <p className="text-xs text-slate-400">
                        {entry.difficulty.toUpperCase()} · {entry.mode} · {entry.challengeDate}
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
            <div className="flex-1 flex flex-col items-center justify-center py-10 text-center border border-dashed border-slate-800 rounded-xl">
              <Trophy className="w-8 h-8 text-slate-600 mb-2" />
              <p className="text-sm font-medium text-slate-300">No ranked clears posted yet</p>
              <p className="text-xs text-slate-500 mt-1">
                Sign in with Google and clear your first board to claim #1 on the global leaderboard.
              </p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
