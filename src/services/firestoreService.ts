import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  GameHistoryRecord,
  GameSessionClientView,
  LeaderboardEntry,
  PublicDailyChallenge,
  ScoringConfig,
  UserProfile,
} from '../types/game';

function clampString(value: string, min: number, max: number, fallback: string): string {
  const trimmed = value.trim();
  if (trimmed.length < min) return fallback;
  return trimmed.slice(0, max);
}

export function getUtcDateKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function getUtcWeekKey(date: Date = new Date()): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export async function ensureUserProfileDocs(user: User, preferredUsername?: string): Promise<UserProfile | null> {
  if (!user.emailVerified) return null;

  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);

  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const data = snap.data();
      return {
        uid: data.uid,
        username: data.username,
        avatarId: data.avatarId,
        role: 'player',
        roleDisplay: data.roleDisplay || 'Player',
        disabled: Boolean(data.disabled),
        totalGames: Number(data.totalGames || 0),
        completedGames: Number(data.completedGames || 0),
        totalWins: Number(data.totalWins || 0),
        totalPoints: Number(data.totalPoints || 0),
        bestScore: Number(data.bestScore || 0),
        accuracy: Number(data.accuracy || 0),
        dailyStreak: Number(data.dailyStreak || 0),
        achievements: Array.isArray(data.achievements) ? data.achievements : [],
        createdAt: data.createdAt?.toDate?.()?.toISOString?.() || new Date().toISOString(),
        updatedAt: data.updatedAt?.toDate?.()?.toISOString?.() || new Date().toISOString(),
      };
    }

    const baseName =
      preferredUsername ||
      user.displayName ||
      (user.email ? user.email.split('@')[0] : 'Commander');
    const safeUsername = clampString(baseName, 2, 32, 'Commander');

    await setDoc(userRef, {
      uid: user.uid,
      username: safeUsername,
      avatarId: 'crest-blue',
      role: 'player',
      roleDisplay: 'Player',
      disabled: false,
      totalGames: 0,
      completedGames: 0,
      totalWins: 0,
      totalPoints: 0,
      bestScore: 0,
      accuracy: 0,
      dailyStreak: 0,
      achievements: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const privateRef = doc(db, 'users', user.uid, 'private', 'info');
    await setDoc(privateRef, {
      uid: user.uid,
      email: clampString(user.email || 'player@example.com', 3, 254, 'player@example.com'),
      updatedAt: serverTimestamp(),
    });

    return {
      uid: user.uid,
      username: safeUsername,
      avatarId: 'crest-blue',
      role: 'player',
      roleDisplay: 'Player',
      disabled: false,
      totalGames: 0,
      completedGames: 0,
      totalWins: 0,
      totalPoints: 0,
      bestScore: 0,
      accuracy: 0,
      dailyStreak: 0,
      achievements: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, userPath);
  }
}

export async function updateUserProfileIdentity(
  uid: string,
  username: string,
  avatarId: string
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      username: clampString(username, 2, 32, 'Commander'),
      avatarId: clampString(avatarId, 1, 32, 'crest-blue'),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function syncSessionStartToFirestore(
  user: User,
  session: GameSessionClientView
): Promise<void> {
  if (!user.emailVerified) return;
  const path = `gameSessions/${session.sessionId}`;
  try {
    await setDoc(doc(db, 'gameSessions', session.sessionId), {
      sessionId: session.sessionId,
      uid: user.uid,
      mode: session.mode,
      challengeId: session.challengeId.slice(0, 64),
      difficulty: session.difficulty,
      attemptNumber: session.attemptNumber,
      rows: session.rows,
      cols: session.cols,
      mines: session.mines,
      status: 'active',
      score: 0,
      elapsedSeconds: 0,
      correctFlags: 0,
      incorrectFlags: 0,
      revealedCount: 0,
      scoringVersion: session.scoringVersion.slice(0, 32),
      serverSignature: session.serverSignature.slice(0, 128),
      flaggedForReview: false,
      startedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function syncCompletedSessionToFirestore(
  user: User,
  session: GameSessionClientView,
  profile: UserProfile
): Promise<void> {
  if (!user.emailVerified) return;

  const sessionPath = `gameSessions/${session.sessionId}`;
  try {
    await updateDoc(doc(db, 'gameSessions', session.sessionId), {
      status: session.status,
      score: session.score,
      elapsedSeconds: session.elapsedSeconds,
      correctFlags: session.correctFlags,
      incorrectFlags: session.incorrectFlags,
      revealedCount: session.revealedCount,
      serverSignature: session.serverSignature.slice(0, 128),
      flaggedForReview: session.flaggedForReview,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, sessionPath);
  }

  if (session.status === 'won' || session.status === 'lost') {
    const historyPath = `gameHistory/${user.uid}/games/${session.sessionId}`;
    try {
      await setDoc(doc(db, 'gameHistory', user.uid, 'games', session.sessionId), {
        sessionId: session.sessionId,
        uid: user.uid,
        mode: session.mode,
        challengeId: session.challengeId.slice(0, 64),
        difficulty: session.difficulty,
        attemptNumber: session.attemptNumber,
        score: session.score,
        completionTime: session.elapsedSeconds,
        result: session.status,
        correctFlags: session.correctFlags,
        incorrectFlags: session.incorrectFlags,
        revealedCount: session.revealedCount,
        scoringVersion: session.scoringVersion.slice(0, 32),
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, historyPath);
    }

    const userPath = `users/${user.uid}`;
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        totalGames: profile.totalGames,
        completedGames: profile.completedGames,
        totalWins: profile.totalWins,
        totalPoints: profile.totalPoints,
        bestScore: profile.bestScore,
        accuracy: profile.accuracy,
        dailyStreak: profile.dailyStreak,
        achievements: profile.achievements.slice(0, 50),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, userPath);
    }

    const dateKey = session.challengeId.startsWith('daily-')
      ? session.challengeId.slice('daily-'.length)
      : getUtcDateKey();

    if (session.mode === 'daily') {
      const resultId = `${dateKey}_${user.uid}`;
      const resultPath = `dailyPlayerResults/${resultId}`;
      const resultRef = doc(db, 'dailyPlayerResults', resultId);
      try {
        const snap = await getDoc(resultRef);
        const wonScore = session.status === 'won' && !session.flaggedForReview ? session.score : 0;
        if (!snap.exists()) {
          await setDoc(resultRef, {
            uid: user.uid,
            date: dateKey,
            bestScore: wonScore,
            bestCompletionTime: session.status === 'won' ? session.elapsedSeconds : 86400,
            bestSessionId: session.sessionId,
            attemptsCount: session.attemptNumber,
            updatedAt: serverTimestamp(),
          });
        } else {
          const prev = snap.data();
          const prevScore = Number(prev.bestScore || 0);
          const prevTime = Number(prev.bestCompletionTime || 86400);
          const prevAttempts = Number(prev.attemptsCount || 0);
          const improves =
            session.status === 'won' &&
            !session.flaggedForReview &&
            (wonScore > prevScore || (wonScore === prevScore && session.elapsedSeconds < prevTime));
          await updateDoc(resultRef, {
            bestScore: improves ? wonScore : prevScore,
            bestCompletionTime: improves ? session.elapsedSeconds : prevTime,
            bestSessionId: improves ? session.sessionId : prev.bestSessionId,
            attemptsCount: Math.max(prevAttempts + 1, session.attemptNumber),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, resultPath);
      }
    }

    if (session.status === 'won' && (session.mode === 'daily' || session.mode === 'classic') && !session.flaggedForReview) {
      const periods =
        session.mode === 'daily'
          ? [`daily-${dateKey}`, `weekly-${getUtcWeekKey()}`, 'all-time']
          : [`weekly-${getUtcWeekKey()}`, 'all-time'];

      for (const periodId of periods) {
        const entryPath = `leaderboards/${periodId}/entries/${user.uid}`;
        const entryRef = doc(db, 'leaderboards', periodId, 'entries', user.uid);
        try {
          const existingSnap = await getDoc(entryRef);
          const existingScore = existingSnap.exists() ? Number(existingSnap.data().score || 0) : -1;
          if (!existingSnap.exists() || session.score >= existingScore) {
            await setDoc(entryRef, {
              uid: user.uid,
              username: clampString(profile.username, 2, 32, 'Commander'),
              avatarId: clampString(profile.avatarId, 1, 32, 'crest-blue'),
              periodId,
              mode: session.mode,
              difficulty: session.difficulty,
              challengeDate: dateKey,
              score: session.score,
              completionTime: session.elapsedSeconds,
              accuracy: Number(session.accuracy || 0),
              sessionId: session.sessionId,
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, entryPath);
        }
      }
    }
  }
}

export async function fetchUserHistoryFromFirestore(uid: string): Promise<GameHistoryRecord[]> {
  const path = `gameHistory/${uid}/games`;
  try {
    const q = query(
      collection(db, 'gameHistory', uid, 'games'),
      where('uid', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    const records: GameHistoryRecord[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        sessionId: data.sessionId,
        uid: data.uid,
        mode: data.mode,
        challengeId: data.challengeId,
        difficulty: data.difficulty,
        attemptNumber: Number(data.attemptNumber || 1),
        score: Number(data.score || 0),
        completionTime: Number(data.completionTime || 0),
        result: data.result,
        correctFlags: Number(data.correctFlags || 0),
        incorrectFlags: Number(data.incorrectFlags || 0),
        revealedCount: Number(data.revealedCount || 0),
        scoringVersion: data.scoringVersion,
        createdAt: data.createdAt?.toDate?.()?.toISOString?.() || new Date().toISOString(),
      };
    });
    records.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return records;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export function subscribeToLeaderboard(
  periodId: string,
  onEntries: (entries: LeaderboardEntry[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `leaderboards/${periodId}/entries`;
  const q = query(
    collection(db, 'leaderboards', periodId, 'entries'),
    where('score', '>=', 0),
    orderBy('score', 'desc'),
    limit(50)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: LeaderboardEntry[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          uid: data.uid,
          username: data.username,
          avatarId: data.avatarId,
          periodId: data.periodId,
          mode: data.mode,
          difficulty: data.difficulty,
          challengeDate: data.challengeDate || getUtcDateKey(),
          score: Number(data.score || 0),
          completionTime: Number(data.completionTime || 0),
          accuracy: Number(data.accuracy || 0),
          sessionId: data.sessionId,
          updatedAt: data.updatedAt?.toDate?.()?.toISOString?.() || new Date().toISOString(),
        };
      });
      rows.sort(
        (a, b) =>
          b.score - a.score ||
          a.completionTime - b.completionTime ||
          new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime()
      );
      onEntries(rows.map((r, i) => ({ ...r, rank: i + 1 })));
    },
    (error) => {
      if (onError) onError(error);
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function adminPublishDailyChallengeToFirestore(
  challenge: PublicDailyChallenge
): Promise<void> {
  const path = `dailyChallenges/${challenge.challengeId}`;
  const ref = doc(db, 'dailyChallenges', challenge.challengeId);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        difficulty: challenge.difficulty,
        rows: challenge.rows,
        cols: challenge.cols,
        mines: challenge.mines,
        status: challenge.status,
        scoringVersion: challenge.scoringVersion,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        challengeId: challenge.challengeId,
        dateUtc: challenge.dateUtc,
        difficulty: challenge.difficulty,
        rows: challenge.rows,
        cols: challenge.cols,
        mines: challenge.mines,
        status: challenge.status,
        scoringVersion: challenge.scoringVersion,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function adminSaveConfigurationToFirestore(
  uid: string,
  config: ScoringConfig
): Promise<void> {
  const path = 'adminSettings/gameConfiguration';
  try {
    await setDoc(doc(db, 'adminSettings', 'gameConfiguration'), {
      version: config.version.slice(0, 32),
      correctFlagPoints: config.correctFlagPoints,
      incorrectFlagPenalty: config.incorrectFlagPenalty,
      safeRevealPoints: config.safeRevealPoints,
      boardCompleteBonus: config.boardCompleteBonus,
      timeBonusMax: config.timeBonusMax,
      easyTargetSeconds: config.easyTargetSeconds,
      mediumTargetSeconds: config.mediumTargetSeconds,
      hardTargetSeconds: config.hardTargetSeconds,
      dailyDifficulty: config.dailyDifficulty,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function adminRemoveLeaderboardEntryFromFirestore(
  periodId: string,
  uid: string
): Promise<void> {
  const path = `leaderboards/${periodId}/entries/${uid}`;
  try {
    await deleteDoc(doc(db, 'leaderboards', periodId, 'entries', uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function adminResetLeaderboardInFirestore(periodId: string): Promise<void> {
  const path = `leaderboards/${periodId}/entries`;
  try {
    const snap = await getDocs(query(collection(db, 'leaderboards', periodId, 'entries'), limit(200)));
    await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function adminToggleUserDisabledInFirestore(
  uid: string,
  disabled: boolean
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return;
    await updateDoc(doc(db, 'users', uid), {
      disabled,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

