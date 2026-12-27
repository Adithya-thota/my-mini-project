import test from 'node:test';
import assert from 'node:assert/strict';
import { clearSupabaseClaimReady, isSupabaseClaimReady, waitForSupabaseRole } from '../src/services/firebaseClaimService.js';

test('registration and login retry refreshed tokens until the server claim appears', async () => {
  let attempts = 0;
  const user = { uid: 'faculty-waiting' };
  const token = await waitForSupabaseRole(user, {
    delays: [0, 0],
    maxWaitMs: 1000,
    readToken: async () => {
      attempts += 1;
      return { claims: attempts < 3 ? {} : { role: 'authenticated' } };
    },
  });
  assert.equal(attempts, 3);
  assert.equal(token.claims.role, 'authenticated');
  assert.equal(isSupabaseClaimReady(user.uid), true);
  clearSupabaseClaimReady(user.uid);
});

test('Storage claim gating rejects missing claims after a bounded retry window', async () => {
  const user = { uid: 'student-waiting' };
  await assert.rejects(waitForSupabaseRole(user, {
    delays: [0, 0],
    maxWaitMs: 1000,
    readToken: async () => ({ claims: {} }),
  }), error => error.code === 'assigntrack/supabase-role-pending' && /Do not register again/.test(error.message));
  assert.equal(isSupabaseClaimReady(user.uid), false);
});

test('token refresh is capped by the configured maximum wait', async () => {
  const started = Date.now();
  await assert.rejects(waitForSupabaseRole({ uid: 'timeout-user' }, {
    delays: [],
    maxWaitMs: 20,
    readToken: () => new Promise(() => {}),
  }), /still syncing secure sign-in access/);
  assert.ok(Date.now() - started < 500);
});
