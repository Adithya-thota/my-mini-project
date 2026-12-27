
import {
  doc,
  getDocs,
  query,
  collection,
  runTransaction,
  serverTimestamp,
  where
} from 'firebase/firestore';

import { db } from '../firebase/client';
import {
  removePrivatePdf,
  uploadSubmissionPdf
} from './privateStorageService';

import {
  validatePdfFile,
  validateSubmissionContext
} from './workflowValidation';

export const submissionDocumentId = (assignmentId, studentUid) =>
  `${assignmentId}__${studentUid}`;

const submissionRef = (assignmentId, studentUid) =>
  doc(db, 'submissions', submissionDocumentId(assignmentId, studentUid));

export async function getStudentSubmission(assignmentId, studentUid) {
  const snapshot = await getDocs(
    query(
      collection(db, 'submissions'),
      where('assignmentId', '==', assignmentId),
      where('studentUid', '==', studentUid)
    )
  );

  return snapshot.empty
    ? null
    : { id: snapshot.docs[0].id, ...snapshot.docs[0].data() };
}

// Keep the history view backed by the same submission records
// used by the assignment detail. Replacements update the current record.
export async function listStudentSubmissions(studentUid) {
  if (!studentUid) {
    throw new Error('A student profile is required.');
  }

  const snapshot = await getDocs(
    query(
      collection(db, 'submissions'),
      where('studentUid', '==', studentUid)
    )
  );

  return snapshot.docs
    .map(item => ({ id: item.id, ...item.data() }))
    .sort(
      (a, b) =>
        (b.submittedAt?.toMillis?.() || 0) -
        (a.submittedAt?.toMillis?.() || 0)
    );
}

// Faculty submissions filtered by assignment, faculty and department.
export async function listAssignmentSubmissions(
  assignmentId,
  facultyUid,
  departmentId
) {
  if (!assignmentId || !facultyUid || !departmentId) {
    throw new Error(
      'Assignment, faculty and department details are required.'
    );
  }

  const snapshot = await getDocs(
    query(
      collection(db, 'submissions'),
      where('assignmentId', '==', assignmentId),
      where('facultyUid', '==', facultyUid),
      where('departmentId', '==', departmentId)
    )
  );

  return snapshot.docs
    .map(item => ({ id: item.id, ...item.data() }))
    .sort(
      (a, b) =>
        (b.submittedAt?.toMillis?.() || 0) -
        (a.submittedAt?.toMillis?.() || 0)
    );
}

export async function submitPdf({
  assignment,
  student,
  file,
  onProgress
}) {
  validatePdfFile(file);

  const { late } = validateSubmissionContext(assignment, student);

  const existing = await getStudentSubmission(
    assignment.id,
    student.uid
  );

  if (
    existing &&
    assignment.allowResubmission !== true
  ) {
    throw new Error(
      'A submission already exists and this assignment does not allow replacement.'
    );
  }

  if (existing && late) {
    throw new Error(
      'A submission can only be replaced before the deadline.'
    );
  }

  const metadata = await uploadSubmissionPdf({
    assignmentId: assignment.id,
    file,
    onProgress
  });

  const ref = submissionRef(assignment.id, student.uid);

  const facultyNotificationRef = doc(
    db,
    'notifications',
    `submission-received-${assignment.id}-${student.uid}`
  );

  let oldPath = null;

  try {
    await runTransaction(db, async transaction => {
      const previous = await transaction.get(ref);

      oldPath = previous.exists()
        ? previous.data().filePath
        : null;

      const record = {
        assignmentId: assignment.id,
        studentUid: student.uid,
        studentName: student.name || 'Student',
        studentRollNumber: student.rollNumber || '',
        facultyUid: assignment.facultyId,
        departmentId: assignment.departmentId,
        academicYear: assignment.academicYear,
        semester: Number(assignment.semester),
        filePath: metadata.path,
        originalFileName: metadata.fileName,
        fileSize: metadata.size,
        mimeType: metadata.contentType,
        status: late ? 'late' : 'submitted',
        late,
        submittedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      };

      transaction.set(ref, record);

      if (!previous.exists()) {
        transaction.set(facultyNotificationRef, {
          recipientUid: assignment.facultyId,
          type: 'submission_received',
          title: 'New assignment submission',
          message: `${student.name} submitted work for ${assignment.title}.`,
          assignmentId: assignment.id,
          createdAt: serverTimestamp(),
          read: false
        });
      }
    });
  } catch (error) {
    try {
      await removePrivatePdf(metadata.path, {
        assignmentId: assignment.id
      });
    } catch (cleanupError) {
      if (import.meta.env.DEV) {
        console.warn(
          '[AssignTrack] Private upload cleanup failed after Firestore rejection',
          cleanupError?.message
        );
      }
    }

    throw error;
  }

  if (oldPath && oldPath !== metadata.path) {
    try {
      await removePrivatePdf(oldPath, {
        assignmentId: assignment.id
      });
    } catch (cleanupError) {
      if (import.meta.env.DEV) {
        console.warn(
          '[AssignTrack] Old private submission file could not be removed',
          cleanupError?.message
        );
      }
    }
  }

  return getStudentSubmission(
    assignment.id,
    student.uid
  );
}

export async function getStudentEvaluation(
  assignmentId,
  studentUid
) {
  const snapshot = await getDocs(
    query(
      collection(db, 'evaluations'),
      where('assignmentId', '==', assignmentId),
      where('studentUid', '==', studentUid),
      where('released', '==', true)
    )
  );

  return snapshot.empty
    ? null
    : { id: snapshot.docs[0].id, ...snapshot.docs[0].data() };
}
