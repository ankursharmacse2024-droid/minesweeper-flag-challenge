# Minesweeper Flag Challenge

Competitive solo Minesweeper application (`Think Fast. Flag Smart. Rule the Board.`) featuring deterministic UTC Daily Challenges with unlimited replay attempts, Classic and Practice modes, Google Authentication via Firebase Auth, Cloud Firestore persistence, authoritative server-side game validation, real-time global leaderboards, 11 achievements, and an Admin Dashboard.

## Architecture

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide icons (`src/`).
- **Authoritative Game Server**: Express + Firebase Admin ID Token verification (`server.ts`) running `shared/minesweeperEngine.ts` with rate limiting, idempotent `actionId` guards, server-side clock tracking, HMAC receipt signing, and isolated private mine storage.
- **Firebase Integration**:
  - `firebase-applet-config.json`: Project configuration (`central-office-wj4jh` + dedicated Firestore database ID).
  - `firestore.rules` & `firestore.indexes.json`: Hardened security rules and composite indexes.
  - `functions/src/index.ts`: All 14 TypeScript Cloud Functions v2 (12 callable endpoints, 1 scheduled UTC `00:00` daily generator, and 1 Firestore leaderboard trigger) with App Check enforcement.
  - `firebase.json`: Hosting, Firestore, and Cloud Functions deployment configuration.

## Local Development & Tests

```bash
npm install
npm run test     # Run Vitest unit & security invariant tests
npm run lint     # TypeScript type-check
npm run dev      # Start full-stack Vite + Express server on port 3000
npm run build    # Build production frontend & server bundle
```

## Firebase Setup & Deployment

1. **Google Authentication Only**:
   - Open **Firebase Console → Authentication → Sign-in method** and ensure **Google** is enabled and authorized domains include your app domain and localhost.
2. **Firebase App Check**:
   - Configure a reCAPTCHA v3 key in **Firebase Console → App Check** and set `VITE_FIREBASE_APPCHECK_SITE_KEY` (or `recaptchaSiteKey` in `firebase-applet-config.json`).
3. **Blaze Plan for Cloud Functions & Scheduled Jobs**:
   - Scheduled Daily Challenge generation (`generateDailyChallenge` on `0 0 * * *` UTC) and Cloud Functions v2 deployment require the Firebase project to be on the **Blaze (Pay-as-you-go)** plan.
4. **Deploy Firestore Rules, Functions, and Hosting**:
   ```bash
   firebase deploy --only firestore:rules,firestore:indexes
   cd functions && npm install && npm run build && cd ..
   firebase deploy --only functions,hosting
   ```
5. **Emulator Suite Testing**:
   ```bash
   firebase emulators:start --only auth,firestore,functions
   ```
