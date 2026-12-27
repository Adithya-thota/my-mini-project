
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
  getStudentEvaluationStatuses,
  removePrivatePdf,
  uploadSubmissionPdf
} from './privateStorageService';

import {
  assertSubmissionCanBeReplaced,
  getAssignmentSubmissionStatus
} from './studentAssignmentStatus';

import {
  validatePdfFile,
  validateSubmissionContext
} from './workflowValidation';
import { studentCanViewEvaluation } from './rubricEvaluation';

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

export async function listAdminSubmissions() {
  const snapshot = await getDocs(collection(db, 'submissions'));
  return snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
}

export async function getStudentAssignmentStatuses(studentUid, assignments) {
  const submissions = await listStudentSubmissions(studentUid);
  const submissionByAssignment = Object.fromEntries(
    submissions.map(item => [item.assignmentId, item])
  );
  const ids = assignments.map(item => item.id);
  const evaluatedByAssignment = {};
  for (let index = 0; index < ids.length; index += 100) {
    Object.assign(
      evaluatedByAssignment,
      await getStudentEvaluationStatuses(ids.slice(index, index + 100))
    );
  }

  return Object.fromEntries(assignments.map(assignment => {
    const submission = submissionByAssignment[assignment.id] || null;
    const evaluated = evaluatedByAssignment[assignment.id] === true;
    return [assignment.id, {
      submission,
      evaluated,
      status: getAssignmentSubmissionStatus(assignment, submission, evaluated)
    }];
  }));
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
  const evaluationStatuses = await getStudentEvaluationStatuses([assignment.id]);
  assertSubmissionCanBeReplaced({
    hasSubmission: Boolean(existing),
    allowResubmission: assignment.allowResubmission === true,
    late,
    evaluated: evaluationStatuses[assignment.id] === true
  });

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

  if (snapshot.empty) return null;
  const evaluation = { id: snapshot.docs[0].id, ...snapshot.docs[0].data() };
  return studentCanViewEvaluation(evaluation, studentUid) ? evaluation : null;
}
