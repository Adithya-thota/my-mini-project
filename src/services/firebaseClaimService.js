
import { getIdTokenResult } from 'firebase/auth';

const readyUids = new Set();
const listeners = new Set();

const DEFAULT_DELAYS_MS = [0, 400, 800, 1200, 2000];

function notifyReadiness() {
  listeners.forEach(listener => listener());
}

export function subscribeSupabaseClaimReady(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function isSupabaseClaimReady(uid) {
  return Boolean(uid && readyUids.has(uid));
}

export function clearSupabaseClaimReady(uid) {
  if (uid) readyUids.delete(uid);
  else readyUids.clear();

  notifyReadiness();
}

export async function waitForSupabaseRole(user, {
  readToken = current => getIdTokenResult(current, true),
  delays = DEFAULT_DELAYS_MS,
  maxWaitMs = 12000,
} = {}) {
  if (!user?.uid) {
    throw new Error('Sign in to finish secure account setup.');
  }

  const deadline = Date.now() + maxWaitMs;
  let lastError = null;

  for (let attempt = 0; attempt <= delays.length; attempt += 1) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;

    let timeoutId;

    try {
      const token = await Promise.race([
        readToken(user),
        new Promise((_, reject) => {
          timeoutId = setTimeout(
            () => reject(new Error('Token refresh timed out.')),
            remaining
          );
        }),
      ]);

      if (token.claims.role === 'authenticated') {
        readyUids.add(user.uid);
        notifyReadiness();
        return token;
      }
    } catch (error) {
      lastError = error;
    } finally {
      clearTimeout(timeoutId);
    }

    if (attempt < delays.length) {
      const waitMs = Math.min(
        delays[attempt],
        Math.max(0, deadline - Date.now())
      );

      if (waitMs) {
        await new Promise(resolve => setTimeout(resolve, waitMs));
      }
    }
  }

  readyUids.delete(user.uid);
  notifyReadiness();

  const issue = new Error(
    'Your account is safe, but Firebase is still syncing secure sign-in access. Wait a moment and sign in again. Do not register again.'
  );

  if (lastError) issue.cause = lastError;

  issue.code = 'assigntrack/supabase-role-pending';
  throw issue;
}
