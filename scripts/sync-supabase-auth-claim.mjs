import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { readFile, realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import claimHelpers from '../functions/claimHelpers.js';

const { syncSupabaseRoles } = claimHelpers;

const projectId = process.env.VITE_FIREBASE_PROJECT_ID?.trim();
const projectRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));

async function main() {
  const credentialPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!projectId) throw new Error('VITE_FIREBASE_PROJECT_ID is missing from .env.');
  if (!credentialPath || !isAbsolute(credentialPath)) throw new Error('Set GOOGLE_APPLICATION_CREDENTIALS to an absolute path outside the repository.');
  const resolvedCredentialPath = await realpath(credentialPath);
  const relativePath = relative(projectRoot, resolvedCredentialPath);
  if (relativePath === '' || (!relativePath.startsWith(`..${sep}`) && relativePath !== '..' && !isAbsolute(relativePath))) {
    throw new Error('Store the service-account JSON outside the AssignTrack repository.');
  }
  const serviceAccount = JSON.parse(await readFile(resolvedCredentialPath, 'utf8'));
  if (serviceAccount.type !== 'service_account' || serviceAccount.project_id !== projectId || !serviceAccount.private_key) {
    throw new Error('The external credential must be a service account for the configured Firebase project.');
  }

  const app = initializeApp({ credential: cert(serviceAccount), projectId }, 'assigntrack-supabase-claim-sync');
  try {
    const auth = getAuth(app);
    const users = [];
    let pageToken;
    do {
      const page = await auth.listUsers(1000, pageToken);
      users.push(...page.users);
      pageToken = page.pageToken;
    } while (pageToken);
    const conflicts = users.filter(user => user.customClaims?.role && user.customClaims.role !== 'authenticated');
    if (conflicts.length) throw new Error(`${conflicts.length} account(s) already use a conflicting custom claim named role. No claims were changed.`);
    const needsUpdate = users.filter(user => user.customClaims?.role !== 'authenticated');
    stdout.write(`Project ${projectId}: ${users.length} accounts found; ${needsUpdate.length} need role: authenticated. Existing claims will be preserved.\n`);
    if (!needsUpdate.length) return;
    const prompt = createInterface({ input: stdin, output: stdout });
    try {
      const confirmation = await prompt.question('Type APPLY SUPABASE AUTHENTICATED CLAIMS to continue: ');
      if (confirmation !== 'APPLY SUPABASE AUTHENTICATED CLAIMS') throw new Error('Confirmation did not match. No claims were changed.');
    } finally {
      prompt.close();
    }
    const summary = await syncSupabaseRoles(auth, users);
    const failureCounts = summary.failures.reduce((counts, failure) => {
      counts.set(failure.code, (counts.get(failure.code) || 0) + 1);
      return counts;
    }, new Map());
    stdout.write(`Claim sync summary: ${summary.updated} updated, ${summary.unchanged} unchanged, ${summary.failures.length} failed.\n`);
    if (failureCounts.size) stdout.write(`Failure codes: ${Array.from(failureCounts, ([code, count]) => `${code} (${count})`).join(', ')}.\n`);
    if (summary.updated) stdout.write('Updated users must refresh or sign in again to receive the claim.\n');
    if (summary.failures.length) process.exitCode = 1;
  } finally {
    await app.delete();
  }
}

main().catch(error => {
  console.error(`Claim sync stopped: ${error.message}`);
  process.exitCode = 1;
});
