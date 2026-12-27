import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { readFile, realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const projectRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const projectId = process.env.VITE_FIREBASE_PROJECT_ID?.trim();
const credentialEnvPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;

function fail(message) {
  console.error(`Provisioning stopped: ${message}`);
  process.exitCode = 1;
}

async function promptPassword(prompt) {
  if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') throw new Error('Run this command in an interactive terminal so the password can be entered without echo.');
  stdout.write(prompt);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding('utf8');
  return new Promise((resolvePassword, rejectPassword) => {
    let password = '';
    const cleanup = () => {
      stdin.removeListener('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write('\n');
    };
    const onData = input => {
      for (const character of input) {
        if (character === '\u0003') {
          cleanup();
          rejectPassword(new Error('Password entry cancelled.'));
          return;
        }
        if (character === '\r' || character === '\n') {
          cleanup();
          resolvePassword(password);
          return;
        }
        if (character === '\u007f' || character === '\b') password = password.slice(0, -1);
        else if (character >= ' ' && character !== '\u007f') password += character;
      }
    };
    stdin.on('data', onData);
  });
}

async function askIdentity() {
  const input = createInterface({ input: stdin, output: stdout });
  try {
    const name = (await input.question('Admin display name: ')).trim();
    const email = (await input.question('Admin college email: ')).trim().toLowerCase();
    return { name, email };
  } finally {
    input.close();
  }
}

async function loadCredential() {
  if (!projectId) throw new Error('VITE_FIREBASE_PROJECT_ID is missing from .env.');
  if (!credentialEnvPath) throw new Error('Set GOOGLE_APPLICATION_CREDENTIALS to a service-account JSON file stored outside this repository.');
  if (!isAbsolute(credentialEnvPath)) throw new Error('GOOGLE_APPLICATION_CREDENTIALS must be an absolute path.');
  const credentialPath = await realpath(credentialEnvPath);
  const repoRelative = relative(projectRoot, credentialPath);
  if (repoRelative === '' || (!repoRelative.startsWith(`..${sep}`) && repoRelative !== '..' && !isAbsolute(repoRelative))) {
    throw new Error('The service-account file must be stored outside the AssignTrack repository.');
  }
  const serviceAccount = JSON.parse(await readFile(credentialPath, 'utf8'));
  if (serviceAccount.type !== 'service_account' || !serviceAccount.private_key || serviceAccount.project_id !== projectId) {
    throw new Error('The credential file must be a service account for the same Firebase project configured in .env.');
  }
  return serviceAccount;
}

async function run() {
  const serviceAccount = await loadCredential();
  const identity = await askIdentity();
  if (identity.name.length < 2 || identity.name.length > 100) throw new Error('Enter a name between 2 and 100 characters.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identity.email)) throw new Error('Enter a valid email address.');
  const password = await promptPassword('Admin password (minimum 12 characters, input hidden): ');
  const confirmPassword = await promptPassword('Confirm admin password (input hidden): ');
  if (password.length < 12) throw new Error('Use a password with at least 12 characters.');
  if (password !== confirmPassword) throw new Error('The passwords did not match. No account was created.');

  const app = initializeApp({ credential: cert(serviceAccount), projectId }, 'assigntrack-initial-admin-provisioner');
  const auth = getAuth(app);
  const db = getFirestore(app);
  try {
    let pageToken;
    do {
      const page = await auth.listUsers(1000, pageToken);
      if (page.users.some(existing => existing.customClaims?.admin === true)) throw new Error('An administrator claim already exists. Initial provisioning refuses to create another admin.');
      pageToken = page.pageToken;
    } while (pageToken);
    const existingAdminProfile = await db.collection('users').where('role', '==', 'admin').limit(1).get();
    if (!existingAdminProfile.empty) throw new Error('An administrator profile already exists. Initial provisioning refuses to create or overwrite another admin.');
    const existingAuth = await auth.getUserByEmail(identity.email).catch(error => {
      if (error.code === 'auth/user-not-found') return null;
      throw error;
    });
    if (existingAuth) throw new Error('An Authentication account already uses that email. This script will not modify or promote existing accounts.');
    const existingProfile = await db.collection('users').where('email', '==', identity.email).limit(1).get();
    if (!existingProfile.empty) throw new Error('A Firestore user profile already uses that email. This script will not overwrite or promote it.');

    const user = await auth.createUser({ email: identity.email, password, displayName: identity.name, emailVerified: false, disabled: false });
    const profileRef = db.collection('users').doc(user.uid);
    let profileCreated = false;
    try {
      await profileRef.create({
        uid: user.uid,
        name: identity.name,
        email: identity.email,
        role: 'admin',
        status: 'active',
        createdAt: FieldValue.serverTimestamp(),
      });
      profileCreated = true;
      const latestUser = await auth.getUser(user.uid);
      await auth.setCustomUserClaims(user.uid, { ...latestUser.customClaims, admin: true, role: 'authenticated' });
    } catch (error) {
      if (profileCreated) await profileRef.delete().catch(() => {});
      await auth.deleteUser(user.uid).catch(() => {});
      throw new Error(`Admin creation did not finish; the newly created account was rolled back. ${error.message}`);
    }
    console.log(`Initial admin provisioned for ${identity.email} in project ${projectId}. Sign in at /login, then open /admin.`);
  } finally {
    await app.delete();
  }
}

run().catch(error => fail(error.message));
