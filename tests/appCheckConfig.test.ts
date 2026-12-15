import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import firebaseConfig from '../firebase-applet-config.json';
import { appCheckEnabled } from '../src/lib/firebase';

const PROJECT_ROOT = path.resolve(__dirname, '..');

describe('Firebase App Check Configuration & Security Invariants', () => {
  it('points to the provisioned Firebase project and dedicated Firestore database without fake keys', () => {
    expect(firebaseConfig.projectId).toBe('central-office-wj4jh');
    expect(firebaseConfig.firestoreDatabaseId).toBe('ai-studio-91bf627d-6cc8-4979-8732-2a2c72cb1562');
    expect(firebaseConfig.appId).toBe('1:184386401254:web:a606301474c0efcadedc27');

    // Never invent placeholder keys like "demo-key" or "YOUR_SITE_KEY"
    const recaptchaKey = (firebaseConfig as { recaptchaSiteKey?: string }).recaptchaSiteKey || '';
    expect(recaptchaKey).not.toMatch(/demo|placeholder|your_|fake|test-key/i);

    const envExample = fs.readFileSync(path.join(PROJECT_ROOT, '.env.example'), 'utf8');
    expect(envExample).toContain('VITE_FIREBASE_APPCHECK_SITE_KEY=""');
  });

  it('keeps appCheckEnabled consistent with the configured site key without throwing in non-browser or unconfigured runs', () => {
    const envSiteKey = (import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY as string | undefined) || '';
    const configSiteKey = (firebaseConfig as { recaptchaSiteKey?: string }).recaptchaSiteKey || '';
    const expectedEnabled = Boolean(envSiteKey || configSiteKey);
    expect(appCheckEnabled).toBe(expectedEnabled);
  });

  it('preserves enforceAppCheck: true across all 12 Cloud Functions callables without weakening security', () => {
    const fnSource = fs.readFileSync(path.join(PROJECT_ROOT, 'functions/src/index.ts'), 'utf8');
    const onCallMatches = fnSource.match(/onCall\s*\(/g) || [];
    const enforcedMatches = fnSource.match(/onCall\s*\(\s*\{\s*enforceAppCheck:\s*true\s*\}/g) || [];
    expect(onCallMatches.length).toBe(12);
    expect(enforcedMatches.length).toBe(12);
    expect(fnSource).not.toMatch(/enforceAppCheck:\s*false/);
  });
});
