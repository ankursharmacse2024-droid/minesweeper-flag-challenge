# Security Specification — Minesweeper Flag Challenge

## 1. Data Invariants
1. **Identity Isolation**: Every user document (`users/{uid}`), private PII document (`users/{uid}/private/info`), game session (`gameSessions/{sessionId}`), leaderboard entry (`leaderboards/{periodId}/entries/{uid}`), and match history item (`gameHistory/{uid}/games/{sessionId}`) must bind `uid` strictly to `request.auth.uid` on write (unless performed by an admin).
2. **No Self-Elevated Roles**: Users cannot set `role` to anything other than `'player'`, cannot set `disabled: true/false` after creation, and cannot write to `admins/{uid}` or `adminSettings/{settingId}`.
3. **Private Boards Sealed**: `privateBoards/{challengeId}` is unreadable and unwritable by all client SDK callers. Mine positions are only generated and checked server-side.
4. **Terminal State Locking**: Once a `gameSessions/{sessionId}` reaches `'won'`, `'lost'`, or `'abandoned'`, non-admin clients cannot mutate it again, preventing duplicate submissions or score tampering.
5. **PII Isolation**: User email addresses reside exclusively in `users/{uid}/private/info` readable only by the owner or verified admins; `users/{uid}` never stores email or phone fields.
6. **Temporal Integrity**: `createdAt`, `startedAt`, and `updatedAt` timestamps must equal `request.time` on creation/update, and `createdAt`/`startedAt` are immutable after creation.
7. **Secure List Queries**: `gameSessions` list queries require `resource.data.uid == request.auth.uid || isAdmin()` so players cannot enumerate other players' active sessions.

## 2. The "Dirty Dozen" Attack Payloads
1. **Role Escalation on Registration**: `users/attacker` create payload with `role: "admin"` -> **PERMISSION_DENIED** (`role == 'player'` enforced).
2. **Self-Unban / Disabled Tampering**: `users/attacker` update payload flipping `disabled: false` -> **PERMISSION_DENIED** (`disabled` excluded from client `affectedKeys().hasOnly(...)`).
3. **Shadow Ghost Field Injection**: `users/attacker` create/update payload adding `isVerified: true` -> **PERMISSION_DENIED** (`hasOnly` key allowlist rejects unknown keys).
4. **Private Mine Board Exfiltration**: `get` / `list` on `privateBoards/daily-2026-12-15` by authenticated player -> **PERMISSION_DENIED** (`allow read, write: if false`).
5. **PII Cross-User Read**: `get` on `users/victim/private/info` by `attacker` -> **PERMISSION_DENIED** (`isOwner(uid) || isAdmin()`).
6. **Spoofed Unverified Admin Claim**: Authenticated token with `email: "technoman100769@gmail.com"` and `email_verified: false` accessing `adminSettings/gameConfiguration` -> **PERMISSION_DENIED** (`email_verified == true` required).
7. **Session Outcome Replay**: Update on `gameSessions/sess_1` where existing `status == "won"` trying to increase `score` -> **PERMISSION_DENIED** (terminal state lock).
8. **Cross-User Leaderboard Poisoning**: Write to `leaderboards/all-time/entries/victim` by `attacker` -> **PERMISSION_DENIED** (`uid == request.auth.uid` and path `{uid}` match required).
9. **Oversized ID Poisoning**: Document creation with 1,500-character `sessionId` or non-alphanumeric path chars -> **PERMISSION_DENIED** (`isValidId` <= 128 chars & regex).
10. **Client Timestamp Backdating**: Creating `gameHistory/attacker/games/sess_1` with `createdAt` set to a forged past timestamp instead of `request.time` -> **PERMISSION_DENIED**.
11. **Arbitrary Score Bounds Overflow**: Writing `score: 999999999` or negative `completionTime: -5` to `leaderboards` -> **PERMISSION_DENIED** (numeric range checks).
12. **Global Session Enumeration**: `list` query on `gameSessions` without `where('uid', '==', auth.uid)` -> **PERMISSION_DENIED** (`resource.data.uid == request.auth.uid || isAdmin()`).
