
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateFirebaseClaims } from '../supabase/functions/_shared/firebaseClaims.js';

const projectId = 'assigntrack-portal';

const validToken = {
  uid: 'verified-user',
  sub: 'verified-user',
  aud: projectId,
  iss: `https://securetoken.google.com/${projectId}`,
  exp: 2_000_000_000,
};

test('Edge authorization accepts a valid Firebase token without the Supabase role claim', () => {
  assert.equal(
    validateFirebaseClaims(validToken, projectId, 1_900_000_000_000),
    'verified-user'
  );
});

test('Edge authorization accepts a token that also contains the Supabase role claim', () => {
  assert.equal(
    validateFirebaseClaims(
      { ...validToken, role: 'authenticated' },
      projectId,
      1_900_000_000_000
    ),
    'verified-user'
  );
});

test('Edge authorization rejects tokens for another Firebase project', () => {
  assert.throws(
    () => validateFirebaseClaims(
      { ...validToken, aud: 'other-project' },
      projectId,
      1_900_000_000_000
    ),
    /current, valid Firebase token/
  );
});

test('Edge authorization rejects expired Firebase tokens', () => {
  assert.throws(
    () => validateFirebaseClaims(
      validToken,
      projectId,
      2_000_000_001_000
    ),
    /current, valid Firebase token/
  );
});

test('Edge authorization rejects tokens without a valid user ID', () => {
  assert.throws(
    () => validateFirebaseClaims(
      { ...validToken, uid: undefined, sub: undefined },
      projectId,
      1_900_000_000_000
    ),
    /current, valid Firebase token/
  );
});

test('Edge authorization rejects tokens with an incorrect issuer', () => {
  assert.throws(
    () => validateFirebaseClaims(
      { ...validToken, iss: 'https://example.com' },
      projectId,
      1_900_000_000_000
    ),
    /current, valid Firebase token/
  );
});