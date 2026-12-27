import { withSupabase } from 'npm:@supabase/server@1';
import { cert, getApps, initializeApp } from 'npm:firebase-admin@13.10.0/app';
import { getAuth } from 'npm:firebase-admin@13.10.0/auth';
import { validateFirebaseClaims } from '../_shared/firebaseClaims.js';
import { isValidPrivateObjectPath } from '../_shared/privateObjectPath.js';
import { canAccessSubmissionFile, canRemoveUnreferencedDraftAttachment } from '../_shared/storageAuthorization.js';

const projectId = 'assigntrack-portal';
const bucket = 'assigntrack-files';
const firestoreRoot = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
const firebaseAdminAppName = 'assigntrack-storage-token-verifier';
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

function decodeValue(value: Record<string, unknown> | undefined): unknown {
  if (!value) return undefined;
  if ('stringValue' in value) return value.stringValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('booleanValue' in value) return value.booleanValue;
  if ('timestampValue' in value) return new Date(String(value.timestampValue));
  if ('nullValue' in value) return null;
  if ('arrayValue' in value) {
    const items = (value.arrayValue as { values?: Record<string, unknown>[] }).values || [];
    return items.map(decodeValue);
  }
  if ('mapValue' in value) return decodeFields((value.mapValue as { fields?: Record<string, Record<string, unknown>> }).fields || {});
  return undefined;
}

function decodeFields(fields: Record<string, Record<string, unknown>>) {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, decodeValue(value)]));
}

async function firestoreGet(firebaseToken: string, path: string) {
  const url = `${firestoreRoot}/${path.split('/').map(encodeURIComponent).join('/')}`;
  const response = await fetch(url, { headers: { Authorization: `Bearer ${firebaseToken}` } });
  if (response.status === 404) return null;
  if (response.status === 401 || response.status === 403) throw new HttpError(403, 'Firestore denied this file operation.');
  if (!response.ok) throw new HttpError(502, 'Could not verify the related Firestore record.');
  const data = await response.json();
  return decodeFields(data.fields || {});
}

function ensureRole(profile: Record<string, unknown> | null, role: string, status: string) {
  if (!profile || profile.role !== role || profile.status !== status) throw new HttpError(403, 'Your AssignTrack profile is not authorized for this file operation.');
}

function checkObjectPath(path: unknown, prefix: string) {
  if (!isValidPrivateObjectPath(path, prefix)) {
    throw new HttpError(400, 'The private PDF object path is invalid.');
  }
}

function firebaseAdminApp() {
  const rawCredential = Deno.env.get('FIREBASE_SERVICE_ACCOUNT_JSON');
  if (!rawCredential) throw new HttpError(503, 'Server-side Firebase token verification is not configured.');
  let credential: Record<string, unknown>;
  try {
    credential = JSON.parse(rawCredential);
  } catch {
    throw new HttpError(503, 'Server-side Firebase token verification is not configured correctly.');
  }
  if (credential.project_id !== projectId || credential.type !== 'service_account'
    || typeof credential.client_email !== 'string' || typeof credential.private_key !== 'string') {
    throw new HttpError(503, 'Server-side Firebase token verification targets an unexpected project.');
  }
  const existing = getApps().find(app => app.name === firebaseAdminAppName);
  const app = existing || initializeApp({
    credential: cert({ projectId, clientEmail: credential.client_email, privateKey: credential.private_key }),
    projectId,
  }, firebaseAdminAppName);
  return app;
}

function firebaseAuthAdmin() {
  return getAuth(firebaseAdminApp());
}

async function firestoreAdminGet(path: string) {
  const credential = firebaseServiceAccount();
  const token = await firestoreAccessToken(credential);
  const url = `${firestoreRoot}/${path.split('/').map(encodeURIComponent).join('/')}`;
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (response.status === 404) return null;
  if (!response.ok) {
    // Keep credentials and document contents out of logs and client responses.
    throw new HttpError(502, 'Could not read the related Firestore record.');
  }
  const data = await response.json();
  return decodeFields(data.fields || {});
}

let cachedFirestoreToken: { token: string; expiresAt: number } | null = null;

function base64Url(value: string | Uint8Array) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

async function firestoreAccessToken(credential: Record<string, unknown>) {
  if (cachedFirestoreToken && cachedFirestoreToken.expiresAt > Date.now() + 60_000) {
    return cachedFirestoreToken.token;
  }
  const clientEmail = String(credential.client_email);
  const privateKey = String(credential.private_key).replace(/\\n/g, '\n');
  const pem = privateKey.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '');
  const keyBytes = Uint8Array.from(atob(pem), char => char.charCodeAt(0));
  const signingKey = await crypto.subtle.importKey(
    'pkcs8', keyBytes, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']
  );
  const issuedAt = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64Url(JSON.stringify({
    iss: clientEmail,
    scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token',
    iat: issuedAt,
    exp: issuedAt + 3600,
  }));
  const unsignedJwt = `${header}.${claims}`;
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5', signingKey, new TextEncoder().encode(unsignedJwt)
  );
  const assertion = `${unsignedJwt}.${base64Url(new Uint8Array(signature))}`;
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!response.ok) {
    throw new HttpError(503, 'Server-side Firestore access is unavailable.');
  }
  const tokenResponse = await response.json();
  if (typeof tokenResponse.access_token !== 'string' || typeof tokenResponse.expires_in !== 'number') {
    throw new HttpError(503, 'Server-side Firestore access is unavailable.');
  }
  cachedFirestoreToken = {
    token: tokenResponse.access_token,
    expiresAt: Date.now() + tokenResponse.expires_in * 1000,
  };
  return cachedFirestoreToken.token;
}

function firebaseServiceAccount() {
  const rawCredential = Deno.env.get('FIREBASE_SERVICE_ACCOUNT_JSON');
  if (!rawCredential) throw new HttpError(503, 'Server-side Firebase access is not configured.');
  let credential: Record<string, unknown>;
  try {
    credential = JSON.parse(rawCredential);
  } catch {
    throw new HttpError(503, 'Server-side Firebase access is not configured correctly.');
  }
  if (credential.project_id !== projectId || credential.type !== 'service_account'
    || typeof credential.client_email !== 'string' || typeof credential.private_key !== 'string') {
    throw new HttpError(503, 'Server-side Firebase access targets an unexpected project.');
  }
  return credential;
}

async function verifyFirebaseIdentity(token: string) {
  try {
    const decoded = await firebaseAuthAdmin().verifyIdToken(token, true);
    validateFirebaseClaims(decoded, projectId);
    return decoded;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (error instanceof Error && error.message.includes('required access claim')) throw new HttpError(401, error.message);
    throw new HttpError(401, 'Firebase could not verify this user token. Sign in again and retry.');
  }
}

async function getProfile(token: string, uid: string) {
  return firestoreGet(token, `users/${uid}`);
}

async function signedUpload(admin: any, path: string) {
  const client = admin as { storage: { from: (name: string) => { createSignedUploadUrl: (name: string, options: { upsert: boolean }) => Promise<{ data: { token?: string } | null; error: { message: string } | null }> } } };
  const { data, error } = await client.storage.from(bucket).createSignedUploadUrl(path, { upsert: false });
  if (error || !data?.token) throw new HttpError(502, 'Could not create a short-lived upload authorization.');
  return data.token;
}

async function signedDownload(admin: any, path: string) {
  const client = admin as { storage: { from: (name: string) => { createSignedUrl: (name: string, expiresIn: number) => Promise<{ data: { signedUrl?: string } | null; error: { message: string } | null }> } } };
  const { data, error } = await client.storage.from(bucket).createSignedUrl(path, 60);
  if (error || !data?.signedUrl) throw new HttpError(502, 'Could not create a short-lived download authorization.');
  return data.signedUrl;
}

function success(body: unknown, status = 200) {
  return Response.json(body, { status, headers: cors });
}

const authorizedHandler = withSupabase({ auth: 'none' }, async (request, context) => { 
  let action: unknown = 'unknown';
  try {
    const authorization = request.headers.get('authorization') || '';
    const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
    if (!tokenMatch) throw new HttpError(401, 'A signed-in Firebase token is required.');
    const firebaseToken = tokenMatch[1];
    const identity = await verifyFirebaseIdentity(firebaseToken);
    const uid = identity.uid;
    const body = await request.json();
    action = body?.action;
    const profile = await getProfile(firebaseToken, uid);

    if (action === 'upload-assignment-attachment') {
      ensureRole(profile, 'faculty', 'approved');
      const { departmentId, subjectId, assignmentId, path, isDraftEdit } = body;
      if (departmentId !== profile?.departmentId || typeof subjectId !== 'string' || !subjectId
        || subjectId.includes('/') || typeof assignmentId !== 'string' || !assignmentId
        || assignmentId.includes('/') || typeof isDraftEdit !== 'boolean') {
        throw new HttpError(403, 'This subject or assignment is outside your faculty access.');
      }
      const prefix = `assignments/${departmentId}/${assignmentId}`;
      checkObjectPath(path, prefix);
      const subject = await firestoreGet(firebaseToken, `subjects/${subjectId}`);
      if (!subject || subject.active !== true || subject.departmentId !== departmentId) throw new HttpError(403, 'An active subject in your department is required.');
      const assignment = await firestoreGet(firebaseToken, `assignments/${assignmentId}`);
      if (isDraftEdit === true) {
        if (!assignment || assignment.facultyId !== uid || assignment.departmentId !== departmentId
          || assignment.status !== 'draft' || assignment.subjectId !== subjectId) {
          throw new HttpError(403, 'Only your own draft can receive an attachment.');
        }
      } else if (assignment) {
        throw new HttpError(409, 'A new assignment attachment cannot target an existing assignment.');
      }
      return success({ token: await signedUpload(context.supabaseAdmin, path) });
    }

    if (action === 'upload-student-submission') {
      ensureRole(profile, 'student', 'active');
      const { assignmentId, path } = body;
      if (typeof assignmentId !== 'string') throw new HttpError(400, 'An assignment ID is required.');
      checkObjectPath(path, `submissions/${uid}/${assignmentId}`);
      const assignment = await firestoreGet(firebaseToken, `assignments/${assignmentId}`);
      if (!assignment || assignment.status !== 'published' || assignment.departmentId !== profile?.departmentId
        || assignment.academicYear !== profile?.year || Number(assignment.semester) !== Number(profile?.semester)) {
        throw new HttpError(403, 'This assignment is not available to your academic profile.');
      }
      const deadline = assignment.deadline instanceof Date ? assignment.deadline : new Date(String(assignment.deadline || ''));
      const late = deadline.getTime() <= Date.now();
      if (!Number.isFinite(deadline.getTime()) || (late && assignment.allowLateSubmissions !== true)) throw new HttpError(409, 'The submission deadline has passed.');
      const evaluation = await firestoreAdminGet(`evaluations/${assignmentId}__${uid}`);
      if (evaluation) throw new HttpError(409, 'This submission has already been evaluated and cannot be replaced.');
      const existing = await firestoreGet(firebaseToken, `submissions/${assignmentId}__${uid}`);
      if (existing && (assignment.allowResubmission !== true || late)) throw new HttpError(409, 'This assignment does not permit a replacement submission now.');
      return success({ token: await signedUpload(context.supabaseAdmin, path) });
    }

    if (action === 'get-student-evaluation-statuses') {
      ensureRole(profile, 'student', 'active');
      const assignmentIds = body?.assignmentIds;
      if (!Array.isArray(assignmentIds) || assignmentIds.length > 100
        || assignmentIds.some((id: unknown) => typeof id !== 'string' || !id)) {
        throw new HttpError(400, 'A valid assignment ID list is required.');
      }
      const evaluatedByAssignment: Record<string, boolean> = {};
      for (const assignmentId of assignmentIds as string[]) {
        const submission = await firestoreGet(firebaseToken, `submissions/${assignmentId}__${uid}`);
        if (submission && (submission.assignmentId !== assignmentId || submission.studentUid !== uid)) {
          throw new HttpError(403, 'This submission is not available to your account.');
        }
        const assignment = await firestoreAdminGet(`assignments/${assignmentId}`);
        if (!assignment
          || assignment.departmentId !== profile?.departmentId
          || assignment.academicYear !== profile?.year
          || Number(assignment.semester) !== Number(profile?.semester)
          || (!submission && assignment.status !== 'published')) {
          throw new HttpError(403, 'This submitted assignment is outside your academic profile.');
        }
        evaluatedByAssignment[assignmentId] = Boolean(
          await firestoreAdminGet(`evaluations/${assignmentId}__${uid}`)
        );
      }
      return success({ evaluatedByAssignment });
    }

    if (action === 'download-private-file') {
      const { path, type, assignmentId, studentUid } = body;
      if (type === 'assignment') {
        if (typeof assignmentId !== 'string') throw new HttpError(400, 'An assignment ID is required.');
        const assignment = await firestoreGet(firebaseToken, `assignments/${assignmentId}`);
        if (!assignment || !Array.isArray(assignment.attachments) || !assignment.attachments.some((item: { path?: string }) => item.path === path)) throw new HttpError(403, 'This assignment attachment is not available to your account.');
        checkObjectPath(path, `assignments/${assignment.departmentId}/${assignmentId}`);
      } else if (type === 'submission') {
        if (typeof assignmentId !== 'string') throw new HttpError(400, 'An assignment ID is required.');
        const targetUid = profile?.role === 'faculty' ? studentUid : uid;
        if (typeof targetUid !== 'string') throw new HttpError(400, 'A submission owner is required.');
        const assignment = await firestoreGet(firebaseToken, `assignments/${assignmentId}`);
        const submission = await firestoreGet(firebaseToken, `submissions/${assignmentId}__${targetUid}`);
        if (!canAccessSubmissionFile({
          profile,
          requesterUid: uid,
          targetUid,
          assignmentId,
          assignment,
          submission,
          path,
        })) throw new HttpError(403, 'This submission is not available to your account.');
        checkObjectPath(path, `submissions/${targetUid}/${assignmentId}`);
      } else throw new HttpError(400, 'Unsupported private file type.');
      return success({ signedUrl: await signedDownload(context.supabaseAdmin, path) });
    }

    if (action === 'remove-obsolete-submission') {
      ensureRole(profile, 'student', 'active');
      const { path, assignmentId } = body;
      if (typeof assignmentId !== 'string') throw new HttpError(400, 'An assignment ID is required.');
      checkObjectPath(path, `submissions/${uid}/${assignmentId}`);
      const current = await firestoreGet(firebaseToken, `submissions/${assignmentId}__${uid}`);
      if (current?.filePath === path) throw new HttpError(403, 'The currently referenced submission file cannot be removed.');
      const { error } = await context.supabaseAdmin.storage.from(bucket).remove([path]);
      if (error) throw new HttpError(502, 'The old private submission file could not be removed.');
      return success({ removed: true });
    }

    if (action === 'remove-orphaned-assignment-attachment') {
      ensureRole(profile, 'faculty', 'approved');
      const { departmentId, assignmentId, path } = body;
      if (departmentId !== profile?.departmentId || typeof assignmentId !== 'string') throw new HttpError(403, 'This attachment is outside your faculty department.');
      checkObjectPath(path, `assignments/${departmentId}/${assignmentId}`);
      const assignment = await firestoreGet(firebaseToken, `assignments/${assignmentId}`);
      if (!canRemoveUnreferencedDraftAttachment({ profile, uid, departmentId, assignment, path })) {
        throw new HttpError(403, 'Only an unattached file from your own draft can be removed.');
      }
      const { error } = await context.supabaseAdmin.storage.from(bucket).remove([path]);
      if (error) throw new HttpError(502, 'The unused private assignment file could not be removed.');
      return success({ removed: true });
    }

    return success({ error: 'Unsupported file operation.' }, 400);
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    const message = error instanceof HttpError ? error.message : 'The secure file operation failed.';
    const detail = error instanceof Error ? error.message : String(error);
    const safeDetail = detail
      .replace(/Bearer\s+[^\s,]+/gi, 'Bearer [redacted]')
      .replace(/-----BEGIN PRIVATE KEY-----[\s\S]*?-----END PRIVATE KEY-----/g, '[private key redacted]');
    console.error('[AssignTrack] Edge authorization action failed', {
      action,
      status,
      errorName: error instanceof Error ? error.name : 'UnknownError',
      detail: safeDetail
    });
    return success({ error: message }, status);
  }
});

export default {
  fetch(request: Request) {
    if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
    if (request.method !== 'POST') return success({ error: 'Method not allowed.' }, 405);
    return authorizedHandler(request);
  },
};
