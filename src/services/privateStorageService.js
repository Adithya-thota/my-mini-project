
import { auth } from '../firebase/client';
import { Timestamp } from 'firebase/firestore';
import { supabase, supabaseConfigured } from '../supabase/client';
import { validatePdfFile } from './workflowValidation';

export const MAX_PRIVATE_PDF_BYTES = 10 * 1024 * 1024;
const bucket = 'assigntrack-files';

export function privateStorageConfigured() {
  return (
    supabaseConfigured &&
    import.meta.env.VITE_SUPABASE_STORAGE_ENABLED === 'true' &&
    Boolean(auth?.currentUser)
  );
}

export function privateStorageSetupMessage() {
  return 'Private file storage is not configured. Check the Supabase connection and storage settings.';
}

async function invokeStorageAuthorization(body) {
  const current = auth?.currentUser;

  if (!current) {
    throw new Error('Sign in before using private file storage.');
  }

  if (
    !supabaseConfigured ||
    import.meta.env.VITE_SUPABASE_STORAGE_ENABLED !== 'true'
  ) {
    throw new Error(privateStorageSetupMessage());
  }

  // Send the Firebase ID token directly to the Edge Function.
  const firebaseToken = await current.getIdToken(true);

  const { data, error } = await supabase.functions.invoke(
    'assigntrack-storage',
    {
      body,
      headers: {
        Authorization: `Bearer ${firebaseToken}`,
      },
    }
  );

  if (error) {
    let responseMessage = '';
    let status;
    if (error.context && typeof error.context.clone === 'function') {
      const response = error.context;
      status = response.status;
      const body = await response.clone().json().catch(() => null);
      responseMessage = typeof body?.error === 'string' ? body.error : '';
    }

    console.error('[AssignTrack] Secure authorization action failed', {
      action: body?.action,
      status,
      errorName: error.name,
      message: responseMessage || error.message || 'Request failed'
    });
    throw new Error(
      responseMessage || error.message || 'The secure Storage authorization request failed.'
    );
  }

  if (!data) {
    throw new Error(
      'The secure Storage authorization request returned no result.'
    );
  }

  if (data.error) {
    throw new Error(data.error);
  }

  return data;
}

function uploadSignedPdf(path, token, file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();

    const encodedPath = path
      .split('/')
      .map(encodeURIComponent)
      .join('/');

    xhr.open(
      'PUT',
      `${supabase.supabaseUrl}/storage/v1/object/upload/sign/${bucket}/${encodedPath}?token=${encodeURIComponent(token)}`
    );

    xhr.setRequestHeader('Content-Type', 'application/pdf');
    xhr.setRequestHeader('x-upsert', 'false');

    xhr.upload.onprogress = event => {
      if (event.lengthComputable) {
        onProgress(
          Math.round((event.loaded / event.total) * 100)
        );
      }
    };

    xhr.onerror = () => {
      reject(
        new Error('The private PDF upload failed. Check the network and retry.')
      );
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        reject(
          new Error(
            `Private PDF upload failed (${xhr.status}). Check the bucket limits and signed upload authorization.`
          )
        );
      }
    };

    xhr.send(file);
  });
}

async function uploadWithAuthorization(
  file,
  path,
  authorization,
  onProgress = () => {}
) {
  validatePdfFile(file);

  const { token } = await invokeStorageAuthorization({
    ...authorization,
    path,
  });

  if (!token) {
    throw new Error('Storage did not return a short-lived upload token.');
  }

  await uploadSignedPdf(path, token, file, onProgress);

  return {
    path,
    fileName: file.name,
    contentType: 'application/pdf',
    size: file.size,
  };
}

export function uploadAssignmentPdf({
  departmentId,
  subjectId,
  assignmentId,
  file,
  isDraftEdit = false,
  onProgress,
}) {
  const current = auth?.currentUser;

  if (!current) {
    throw new Error('Sign in before uploading an assignment PDF.');
  }

  const path = newPrivateObjectPath(
    'assignment',
    current.uid,
    assignmentId,
    departmentId
  );

  return uploadWithAuthorization(
    file,
    path,
    {
      action: 'upload-assignment-attachment',
      departmentId,
      subjectId,
      assignmentId,
      isDraftEdit,
    },
    onProgress
  ).then(metadata => ({
    ...metadata,
    assignmentId,
    uploadedBy: current.uid,
    uploadedAt: Timestamp.now(),
  }));
}

export function uploadSubmissionPdf({
  assignmentId,
  file,
  onProgress,
}) {
  const studentUid = auth?.currentUser?.uid;

  if (!studentUid) {
    throw new Error('Sign in before submitting a PDF.');
  }

  const path = newPrivateObjectPath(
    'submission',
    studentUid,
    assignmentId
  );

  return uploadWithAuthorization(
    file,
    path,
    {
      action: 'upload-student-submission',
      assignmentId,
    },
    onProgress
  );
}

export async function downloadPrivatePdf(
  path,
  fileName = 'assignment.pdf',
  access = {}
) {
  const { signedUrl } = await invokeStorageAuthorization({
    action: 'download-private-file',
    path,
    ...access,
  });

  if (!signedUrl) {
    throw new Error('Storage did not return a short-lived download URL.');
  }

  const response = await fetch(signedUrl);

  if (!response.ok) {
    throw new Error(`Private PDF download failed (${response.status}).`);
  }

  const objectUrl = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');

  link.href = objectUrl;
  link.download = fileName;
  link.click();

  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export async function getPrivatePdfPreviewUrl(path, access = {}) {
  const { signedUrl } = await invokeStorageAuthorization({
    action: 'download-private-file',
    path,
    ...access,
  });

  if (!signedUrl) {
    throw new Error('Storage did not return a short-lived preview URL.');
  }

  return signedUrl;
}

export async function getStudentEvaluationStatuses(assignmentIds) {
  const { evaluatedByAssignment } = await invokeStorageAuthorization({
    action: 'get-student-evaluation-statuses',
    assignmentIds,
  });

  if (!evaluatedByAssignment || typeof evaluatedByAssignment !== 'object' || Array.isArray(evaluatedByAssignment)) {
    throw new Error('The evaluation-status action returned an invalid response.');
  }
  for (const assignmentId of assignmentIds) {
    if (typeof evaluatedByAssignment[assignmentId] !== 'boolean') {
      throw new Error('The evaluation-status action did not return a status for every submitted assignment.');
    }
  }

  return evaluatedByAssignment;
}

export async function removePrivatePdf(path, access = {}) {
  await invokeStorageAuthorization({
    action: 'remove-obsolete-submission',
    path,
    ...access,
  });
}

export async function removeOrphanedAssignmentPdf(path, access) {
  await invokeStorageAuthorization({
    action: 'remove-orphaned-assignment-attachment',
    path,
    ...access,
  });
}

export function newPrivateObjectPath(
  kind,
  ownerUid,
  resourceId,
  departmentId
) {
  const fileId = crypto.randomUUID();

  if (kind === 'assignment') {
    return `assignments/${departmentId}/${resourceId}/${fileId}.pdf`;
  }

  if (kind === 'submission') {
    return `submissions/${ownerUid}/${resourceId}/${fileId}.pdf`;
  }

  throw new Error('Unsupported private file type.');
}

export { bucket as ASSIGNTRACK_BUCKET };
