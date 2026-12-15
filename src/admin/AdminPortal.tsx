import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { auth } from '../lib/firebase';
import { type AdminOverviewResponse, getAdminOverviewApi } from '../services/gameApi';
import { AdminLoginPage } from './AdminLoginPage';
import { AdminPanel } from './AdminPanel';

function AdminPortalShell() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const verifyAdminAccess = useCallback(async (user: User | null) => {
    if (!user) {
      setOverview(null);
      setAuthError(null);
      return;
    }

    setVerifying(true);
    setAuthError(null);
    try {
      const res = await getAdminOverviewApi();
      setOverview(res);
    } catch (err) {
      setOverview(null);
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Access denied. Only the authorized administrator account may enter.'
      );
    } finally {
      setVerifying(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      await verifyAdminAccess(user);
    });
    return unsubscribe;
  }, [verifyAdminAccess]);

  if (!authReady || (firebaseUser && verifying && !overview)) {
    return (
      <div className="min-h-screen bg-[#070B19] text-slate-300 flex items-center justify-center text-sm">
        Verifying Administrator Session...
      </div>
    );
  }

  if (!firebaseUser || !overview) {
    return (
      <AdminLoginPage
        currentUser={firebaseUser}
        authError={authError}
        onRetryVerification={async () => {
          await verifyAdminAccess(auth.currentUser);
        }}
      />
    );
  }

  return (
    <AdminPanel
      adminUser={firebaseUser}
      data={overview}
      onRefresh={async () => {
        await verifyAdminAccess(auth.currentUser);
      }}
    />
  );
}

export default function AdminPortal() {
  return (
    <ErrorBoundary>
      <AdminPortalShell />
    </ErrorBoundary>
  );
}
