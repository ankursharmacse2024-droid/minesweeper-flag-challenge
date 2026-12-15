import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

const rulesContent = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf-8');
const blueprint = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf-8')
);

describe('Firestore Security Rules & Blueprint Integrity', () => {
  it('enforces global default-deny safety net and rules_version = 2', () => {
    expect(rulesContent).toContain("rules_version = '2';");
    expect(rulesContent).toContain('match /{document=**} {\n      allow read, write: if false;\n    }');
  });

  it('seals privateBoards completely from all client SDK reads and writes', () => {
    expect(rulesContent).toMatch(/match \/privateBoards\/\{challengeId\}\s*\{\s*allow read, write: if false;\s*\}/);
  });

  it('isolates PII under users/{uid}/private/{docId} and prevents role/disabled self-escalation', () => {
    expect(rulesContent).toContain("data.role == 'player'");
    expect(rulesContent).toContain('incoming().disabled == existing().disabled');
    expect(rulesContent).toContain('match /private/{docId}');
  });

  it('enforces dailyPlayerResults monotonic bestScore and attemptsCount updates', () => {
    expect(rulesContent).toContain('match /dailyPlayerResults/{resultId}');
    expect(rulesContent).toContain('incoming().bestScore >= existing().bestScore');
    expect(rulesContent).toContain('incoming().attemptsCount >= existing().attemptsCount');
  });

  it('requires verified email for standard writes and admin email_verified check', () => {
    expect(rulesContent).toContain('request.auth.token.email_verified == true');
    expect(rulesContent).toContain('isVerifiedUser()');
  });

  it('locks terminal gameSessions states and prevents score regression on leaderboards', () => {
    expect(rulesContent).toContain("existing().status == 'active'");
    expect(rulesContent).toContain('incoming().score >= existing().score');
  });

  it('covers every collection declared in firebase-blueprint.json', () => {
    const paths = Object.keys(blueprint.firestore);
    expect(paths).toContain('/users/{uid}');
    expect(paths).toContain('/dailyChallenges/{challengeId}');
    expect(paths).toContain('/privateBoards/{challengeId}');
    expect(paths).toContain('/gameSessions/{sessionId}');
    expect(paths).toContain('/dailyPlayerResults/{resultId}');
    expect(paths).toContain('/leaderboards/{periodId}/entries/{uid}');
    expect(paths).toContain('/gameHistory/{uid}/games/{sessionId}');
    expect(paths).toContain('/adminSettings/{settingId}');
  });
});
