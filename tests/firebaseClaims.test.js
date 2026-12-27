import test from 'node:test';
import assert from 'node:assert/strict';
import claimHelpers from '../functions/claimHelpers.js';

const { withSupabaseRole, assignSupabaseRole, syncSupabaseRoles } = claimHelpers;

test('new student and faculty accounts receive only the Supabase database role claim', async () => {
  for (const uid of ['student-new', 'faculty-new']) {
    let saved;
    const auth = {
      getUser: async userId => ({ uid: userId, customClaims: {} }),
      setCustomUserClaims: async (userId, claims) => { saved = { userId, claims }; },
    };
    assert.equal(await assignSupabaseRole(auth, uid), true);
    assert.equal(saved.userId, uid);
    assert.deepEqual(saved.claims, { role: 'authenticated' });
  }
});

test('admin and unrelated custom claims are preserved', () => {
  assert.deepEqual(withSupabaseRole({ admin: true, support: 'enabled' }), {
    admin: true,
    support: 'enabled',
    role: 'authenticated',
  });
});

test('a conflicting role claim is rejected instead of overwritten', () => {
  assert.throws(() => withSupabaseRole({ role: 'admin', admin: true }), /Conflicting/);
});

test('existing users keep unrelated claims and already-synchronized users are unchanged', async () => {
  const writes = [];
  const summary = await syncSupabaseRoles({
    setCustomUserClaims: async (uid, claims) => writes.push({ uid, claims }),
  }, [
    { uid: 'already-ready', customClaims: { role: 'authenticated', admin: true } },
    { uid: 'existing', customClaims: { admin: true, cohort: 'x' } },
  ]);
  assert.equal(summary.updated, 1);
  assert.equal(summary.unchanged, 1);
  assert.equal(summary.failures.length, 0);
  assert.deepEqual(writes[0], { uid: 'existing', claims: { admin: true, cohort: 'x', role: 'authenticated' } });
});

test('claim synchronization reports individual failures and continues', async () => {
  const summary = await syncSupabaseRoles({
    setCustomUserClaims: async uid => { if (uid === 'broken') { const error = new Error('no details exposed'); error.code = 'auth/permission-denied'; throw error; } },
  }, [{ uid: 'broken' }, { uid: 'ok' }]);
  assert.equal(summary.updated, 1);
  assert.deepEqual(summary.failures, [{ code: 'auth/permission-denied' }]);
});
