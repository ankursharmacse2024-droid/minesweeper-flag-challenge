import React, { useState } from 'react';
import {
  sendEmailVerification,
  signInWithEmailAndPassword,
  type User,
} from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { auth, googleProvider, signInWithPopup, signOut } from '../lib/firebase';

const AUTHORIZED_ADMIN_EMAIL = 'technoman100769@gmail.com';

interface AdminLoginPageProps {
  currentUser: User | null;
  authError: string | null;
  onRetryVerification: () => Promise<void>;
}

function mapAdminAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid administrator email or password. Verify the credentials in Firebase Authentication and try again.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method). Enable Email/Password or sign in with Google below.';
    case 'auth/too-many-requests':
      return 'Too many failed login attempts. Wait a few moments before trying again.';
    case 'auth/user-disabled':
      return 'This account has been disabled in Firebase Authentication.';
    case 'auth/popup-closed-by-user':
      return 'Google Sign-In popup was closed before completing authentication.';
    case 'auth/popup-blocked':
      return 'Popup was blocked by the browser. Allow popups or use Email & Password sign-in.';
    default:
      return err instanceof Error ? err.message : 'Unable to authenticate administrator.';
  }
}

export function AdminLoginPage({
  currentUser,
  authError,
  onRetryVerification,
}: AdminLoginPageProps) {
  const [email, setEmail] = useState(AUTHORIZED_ADMIN_EMAIL);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const isSignedInAsUnverifiedAdmin =
    Boolean(currentUser) &&
    currentUser?.email?.toLowerCase() === AUTHORIZED_ADMIN_EMAIL &&
    !currentUser.emailVerified;

  const isSignedInAsUnauthorizedUser =
    Boolean(currentUser) &&
    currentUser?.email?.toLowerCase() !== AUTHORIZED_ADMIN_EMAIL &&
    Boolean(authError);

  async function handleEmailPasswordLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const normalizedEmail = email.trim().toLowerCase();
    if (normalizedEmail !== AUTHORIZED_ADMIN_EMAIL) {
      setError(`Access restricted. Only ${AUTHORIZED_ADMIN_EMAIL} is authorized to sign in here.`);
      return;
    }
    if (!password) {
      setError('Enter your administrator password.');
      return;
    }

    setLoading(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, normalizedEmail, password);
      setPassword('');
      if (!cred.user.emailVerified) {
        setNotice(
          'Signed in, but this email address is not marked verified yet. Verify your email or link Google Sign-In to unlock admin permissions.'
        );
      }
      await onRetryVerification();
    } catch (err) {
      setError(mapAdminAuthError(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleAdminSignIn() {
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      if (cred.user.email?.toLowerCase() !== AUTHORIZED_ADMIN_EMAIL) {
        await onRetryVerification();
        return;
      }
      await onRetryVerification();
    } catch (err) {
      setError(mapAdminAuthError(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleSendVerification() {
    if (!currentUser) return;
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      await sendEmailVerification(currentUser);
      setNotice(`Verification link sent to ${currentUser.email}. Click it, then choose Refresh Status.`);
    } catch (err) {
      setError(mapAdminAuthError(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleRefreshStatus() {
    if (!currentUser) return;
    setError(null);
    setLoading(true);
    try {
      await currentUser.reload();
      await currentUser.getIdToken(true);
      await onRetryVerification();
    } catch (err) {
      setError(mapAdminAuthError(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleSignOutSwitch() {
    setError(null);
    setNotice(null);
    await signOut(auth);
  }

  const displayedError = error || authError;

  return (
    <div className="min-h-screen bg-[#070B19] text-slate-100 flex flex-col justify-between p-4 sm:p-6">
      <div className="max-w-md w-full mx-auto pt-4 flex items-center justify-between">
        <a
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Game
        </a>
        <span className="text-xs font-mono text-cyan-400">ADMIN PORTAL</span>
      </div>

      <main className="max-w-md w-full mx-auto my-8 bg-[#0F172A] border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-2xl space-y-6">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-sky-500/15 border border-sky-500/40 flex items-center justify-center text-sky-400 shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">Administrator Sign In</h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Minesweeper Flag Challenge · Control Center
            </p>
          </div>
        </div>

        {displayedError && (
          <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 flex items-start gap-2.5 leading-relaxed">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{displayedError}</span>
          </div>
        )}

        {notice && (
          <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 flex items-start gap-2.5 leading-relaxed">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>{notice}</span>
          </div>
        )}

        {isSignedInAsUnauthorizedUser && currentUser && (
          <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
            <p className="text-xs text-slate-300">
              Currently signed in as <span className="font-mono text-white">{currentUser.email}</span>.
              Only the authorized administrator account may access this console.
            </p>
            <button
              type="button"
              onClick={handleSignOutSwitch}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white transition-colors"
            >
              <LogOut className="w-4 h-4" />
              Sign Out & Switch Account
            </button>
          </div>
        )}

        {isSignedInAsUnverifiedAdmin && currentUser && (
          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-3">
            <p className="text-xs text-amber-200 leading-relaxed">
              Signed in as <span className="font-mono font-semibold">{currentUser.email}</span>, but
              Firebase reports <span className="font-mono">email_verified = false</span>. Backend rules
              require verified admin identity.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={handleSendVerification}
                className="py-2 px-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-semibold text-xs transition-colors disabled:opacity-60"
              >
                Send Verification
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={handleRefreshStatus}
                className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-semibold text-xs transition-colors disabled:opacity-60"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh Status
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleEmailPasswordLogin} className="space-y-4">
          <div>
            <label htmlFor="admin-email" className="block text-xs font-medium text-slate-300 mb-1.5">
              Administrator Email
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="admin-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-sm text-white focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>

          <div>
            <label htmlFor="admin-password" className="block text-xs font-medium text-slate-300 mb-1.5">
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="admin-password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter Firebase Auth password"
                className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-sm transition-colors disabled:opacity-60"
          >
            {loading ? 'Authenticating...' : 'Sign In to Admin Panel'}
          </button>
        </form>

        <div className="relative flex items-center py-1">
          <div className="flex-grow border-t border-slate-800" />
          <span className="shrink mx-3 text-[11px] text-slate-500 uppercase tracking-wider">Or</span>
          <div className="flex-grow border-t border-slate-800" />
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={handleGoogleAdminSignIn}
          className="w-full flex items-center justify-center gap-2.5 py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-white font-semibold text-sm transition-colors disabled:opacity-60"
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
            />
            <path
              fill="#34A853"
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            />
            <path
              fill="#FBBC05"
              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
            />
            <path
              fill="#EA4335"
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
            />
          </svg>
          Sign In with Google ({AUTHORIZED_ADMIN_EMAIL})
        </button>

        <p className="text-[11px] text-slate-500 text-center leading-relaxed">
          Credentials are verified exclusively by Firebase Authentication and backend administrator rules.
        </p>
      </main>

      <footer className="max-w-md w-full mx-auto pb-4 text-center text-[11px] text-slate-600">
        Restricted Administrative Interface · Minesweeper Flag Challenge
      </footer>
    </div>
  );
}
