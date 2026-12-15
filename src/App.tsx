import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Flag, LogOut, Menu, X } from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthModal } from './components/AuthModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GameBoard } from './components/GameBoard';
import { HistoryPage } from './components/HistoryPage';
import { LandingPage } from './components/LandingPage';
import { LeaderboardPage } from './components/LeaderboardPage';
import { PlayerDashboard } from './components/PlayerDashboard';
import { ProfilePage } from './components/ProfilePage';
import { auth, signOut } from './lib/firebase';
import {
  ensureUserProfileDocs,
  fetchUserHistoryFromFirestore,
  syncCompletedSessionToFirestore,
  syncSessionStartToFirestore,
} from './services/firestoreService';
import {
  fetchPublicOverview,
  getDailyChallengeApi,
  getLeaderboardApi,
  getPlayerStatisticsApi,
  getSessionApi,
  type PublicOverviewResponse,
  startGameApi,
} from './services/gameApi';
import type {
  Difficulty,
  GameHistoryRecord,
  GameMode,
  GameSessionClientView,
  LeaderboardEntry,
  PublicDailyChallenge,
  UserProfile,
} from './types/game';

type AppTab = 'landing' | 'dashboard' | 'game' | 'leaderboard' | 'history' | 'profile' | 'admin';

function AppShell() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [activeTab, setActiveTab] = useState<AppTab>('landing');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [publicOverview, setPublicOverview] = useState<PublicOverviewResponse | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [globalRank, setGlobalRank] = useState<number | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [dailyChallenge, setDailyChallenge] = useState<PublicDailyChallenge | null>(null);
  const [history, setHistory] = useState<GameHistoryRecord[]>([]);
  const [leaderboardPreview, setLeaderboardPreview] = useState<LeaderboardEntry[]>([]);
  const [activeSession, setActiveSession] = useState<GameSessionClientView | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const loadPublic = useCallback(async () => {
    try {
      const overview = await fetchPublicOverview();
      setPublicOverview(overview);
    } catch (err) {
      console.warn('Public overview load warning:', err);
    }
  }, []);

  const loadAuthenticatedState = useCallback(async (user: User) => {
    setBannerError(null);
    try {
      const [statsRes, dailyRes, lbRes, firestoreProfile] = await Promise.all([
        getPlayerStatisticsApi(),
        getDailyChallengeApi(),
        getLeaderboardApi('all-time', 'all', 1, 5),
        ensureUserProfileDocs(user).catch(() => null),
      ]);

      setIsAdmin(statsRes.isAdmin);
      setGlobalRank(statsRes.globalRank ?? null);
      setDailyChallenge(dailyRes.dailyChallenge);
      setLeaderboardPreview(lbRes.entries);

      const serverUser = statsRes.user;
      if (firestoreProfile && firestoreProfile.totalGames > (serverUser?.totalGames ?? 0)) {
        setProfile(firestoreProfile);
      } else {
        setProfile(serverUser);
      }

      if (user.emailVerified) {
        const fsHistory = await fetchUserHistoryFromFirestore(user.uid).catch(() => []);
        setHistory(
          fsHistory.length > (statsRes.history?.length ?? 0) ? fsHistory : statsRes.history || []
        );
      } else {
        setHistory(statsRes.history || []);
      }

      const savedSessionId = sessionStorage.getItem('mfc_active_session');
      if (savedSessionId) {
        try {
          const resumed = await getSessionApi(savedSessionId);
          if (resumed.session.status === 'active') {
            setActiveSession(resumed.session);
          } else {
            sessionStorage.removeItem('mfc_active_session');
          }
        } catch {
          sessionStorage.removeItem('mfc_active_session');
        }
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to sync player data.');
    }
  }, []);

  useEffect(() => {
    void loadPublic();
  }, [loadPublic]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (user) {
        await loadAuthenticatedState(user);
        setActiveTab((prev) => (prev === 'landing' ? 'dashboard' : prev));
      } else {
        setProfile(null);
        setGlobalRank(null);
        setIsAdmin(false);
        setActiveSession(null);
        setHistory([]);
        sessionStorage.removeItem('mfc_active_session');
        setActiveTab('landing');
      }
    });
    return unsubscribe;
  }, [loadAuthenticatedState]);

  const handleStartGame = useCallback(
    async (mode: GameMode, difficulty: Difficulty) => {
      if (!firebaseUser) {
        setAuthModalOpen(true);
        return;
      }
      setBannerError(null);
      try {
        const res = await startGameApi(mode, difficulty);
        setActiveSession(res.session);
        sessionStorage.setItem('mfc_active_session', res.session.sessionId);
        setActiveTab('game');

        if (firebaseUser.emailVerified) {
          void syncSessionStartToFirestore(firebaseUser, res.session).catch((err) => {
            console.warn('Firestore session start sync warning:', err);
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to start game.';
        setBannerError(msg);
      }
    },
    [firebaseUser]
  );

  const handleSessionCompleted = useCallback(
    async (completed: GameSessionClientView) => {
      sessionStorage.removeItem('mfc_active_session');
      if (!firebaseUser) return;

      const statsRes = await getPlayerStatisticsApi();
      setProfile(statsRes.user);
      setGlobalRank(statsRes.globalRank ?? null);
      setHistory(statsRes.history || []);

      if (firebaseUser.emailVerified && statsRes.user) {
        try {
          await syncCompletedSessionToFirestore(firebaseUser, completed, {
            ...statsRes.user,
          });
        } catch (err) {
          console.warn('Firestore completion sync warning:', err);
        }
      }

      const [dailyRes, lbRes] = await Promise.all([
        getDailyChallengeApi(),
        getLeaderboardApi('all-time', 'all', 1, 5),
      ]);
      setDailyChallenge(dailyRes.dailyChallenge);
      setLeaderboardPreview(lbRes.entries);
      void loadPublic();
    },
    [firebaseUser, loadPublic]
  );

  const handleSignOut = async () => {
    await signOut(auth);
    setActiveTab('landing');
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#070B19] text-slate-300 flex items-center justify-center text-sm">
        Initializing Minesweeper Flag Challenge...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#070B19] text-slate-100 flex flex-col">
      {/* 3-Zone Top Bar */}
      <header className="border-b border-slate-800/80 bg-[#070B19]/95 sticky top-0 z-40">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab(firebaseUser ? 'dashboard' : 'landing')}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0"
          >
            <span className="w-8 h-8 rounded-lg bg-sky-500/15 border border-sky-500/40 flex items-center justify-center text-rose-400">
              <Flag className="w-4 h-4 fill-rose-500" />
            </span>
            <span className="font-display font-bold text-base sm:text-lg tracking-tight text-white">
              Minesweeper Flag Challenge
            </span>
          </button>

          {/* Zone 2: Concise single-line nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-300">
            {firebaseUser ? (
              <>
                <button
                  type="button"
                  onClick={() => setActiveTab('dashboard')}
                  className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'dashboard' ? 'text-sky-400' : ''
                  }`}
                >
                  Dashboard
                </button>
                {activeSession && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('game')}
                    className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${
                      activeTab === 'game' ? 'text-sky-400' : ''
                    }`}
                  >
                    Active Board
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveTab('leaderboard')}
                  className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'leaderboard' ? 'text-sky-400' : ''
                  }`}
                >
                  Leaderboard
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('history')}
                  className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'history' ? 'text-sky-400' : ''
                  }`}
                >
                  History
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('profile')}
                  className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'profile' ? 'text-sky-400' : ''
                  }`}
                >
                  Profile
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('admin')}
                    className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${
                      activeTab === 'admin' ? 'text-amber-400' : 'text-amber-300/90'
                    }`}
                  >
                    Admin
                  </button>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setActiveTab('landing')}
                  className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'landing' ? 'text-sky-400' : ''
                  }`}
                >
                  Overview
                </button>
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="hover:text-white transition-colors whitespace-nowrap shrink-0"
                >
                  Sign In with Google
                </button>
              </>
            )}
          </nav>

          {/* Zone 3: Primary Action */}
          <div className="flex items-center gap-3 shrink-0">
            {firebaseUser ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="hidden md:inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-200 transition-colors whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs transition-colors whitespace-nowrap shrink-0"
              >
                Play Now
              </button>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="md:hidden p-2 rounded-lg text-slate-300 hover:bg-slate-900"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-slate-800 bg-[#0B1120] px-4 py-3 space-y-2">
            {firebaseUser ? (
              <>
                {(
                  [
                    ['dashboard', 'Dashboard'],
                    ...(activeSession ? ([['game', 'Active Board']] as Array<[AppTab, string]>) : []),
                    ['leaderboard', 'Leaderboard'],
                    ['history', 'History'],
                    ['profile', 'Profile'],
                    ...(isAdmin ? ([['admin', 'Admin']] as Array<[AppTab, string]>) : []),
                  ] as Array<[AppTab, string]>
                ).map(([tab, label]) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => {
                      setActiveTab(tab);
                      setMobileMenuOpen(false);
                    }}
                    className="block w-full text-left px-3 py-2 rounded-lg text-sm font-medium text-slate-200 hover:bg-slate-900"
                  >
                    {label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    void handleSignOut();
                  }}
                  className="block w-full text-left px-3 py-2 rounded-lg text-sm font-medium text-rose-300 hover:bg-slate-900"
                >
                  Sign Out
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setAuthModalOpen(true);
                }}
                className="block w-full text-left px-3 py-2 rounded-lg text-sm font-medium text-slate-200 hover:bg-slate-900"
              >
                Sign In with Google
              </button>
            )}
          </div>
        )}
      </header>

      {bannerError && (
        <div className="max-w-[1200px] mx-auto w-full px-4 sm:px-6 pt-4">
          <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-200 flex items-center justify-between gap-4">
            <span>{bannerError}</span>
            <button
              type="button"
              onClick={() => setBannerError(null)}
              className="text-xs font-semibold text-rose-300 hover:text-white"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <main className="flex-1">
        {!firebaseUser || activeTab === 'landing' ? (
          <LandingPage
            overview={publicOverview}
            onPlayNow={() => {
              if (firebaseUser) {
                setActiveTab('dashboard');
              } else {
                setAuthModalOpen(true);
              }
            }}
            onOpenAuth={() => setAuthModalOpen(true)}
            onNavigateLeaderboard={() => {
              if (firebaseUser) {
                setActiveTab('leaderboard');
              } else {
                setAuthModalOpen(true);
              }
            }}
          />
        ) : activeTab === 'game' && activeSession ? (
          <GameBoard
            session={activeSession}
            onSessionChange={setActiveSession}
            onSessionCompleted={handleSessionCompleted}
            onRestart={handleStartGame}
            onExit={() => setActiveTab('dashboard')}
            onOpenLeaderboard={() => setActiveTab('leaderboard')}
          />
        ) : activeTab === 'leaderboard' ? (
          <LeaderboardPage currentUid={firebaseUser.uid} />
        ) : activeTab === 'history' ? (
          <HistoryPage history={history} />
        ) : activeTab === 'profile' ? (
          <ProfilePage
            firebaseUser={firebaseUser}
            profile={profile}
            globalRank={globalRank}
            history={history}
            onProfileUpdated={async () => {
              await loadAuthenticatedState(firebaseUser);
            }}
          />
        ) : activeTab === 'admin' && isAdmin ? (
          <AdminDashboard />
        ) : (
          <PlayerDashboard
            firebaseUser={firebaseUser}
            profile={profile}
            globalRank={globalRank}
            dailyChallenge={dailyChallenge}
            recentHistory={history}
            leaderboardPreview={leaderboardPreview}
            onStartGame={handleStartGame}
            onNavigate={(tab) => setActiveTab(tab)}
          />
        )}
      </main>

      <footer className="border-t border-slate-800/80 py-6 text-center text-xs text-slate-500">
        Minesweeper Flag Challenge · Server-Validated Competitive Minesweeper
      </footer>

      {authModalOpen && (
        <AuthModal
          onClose={() => setAuthModalOpen(false)}
          onSuccess={() => {
            setAuthModalOpen(false);
            setActiveTab('dashboard');
          }}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
