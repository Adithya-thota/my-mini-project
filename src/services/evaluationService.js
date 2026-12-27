
import {
  collection,
  doc,
  getDoc,
  getDocs,
  runTransaction,
  serverTimestamp
} from 'firebase/firestore';

import { db } from '../firebase/client';
import { validateEvaluation } from './workflowValidation';
import { calculateRubricResult, evaluationDocumentId, validateRubric } from './rubricEvaluation';
import {
  firstReleaseNotificationId,
  releaseSequentially,
  shouldNotifyOnEvaluationRelease,
  validateEvaluationForRelease,
} from './evaluationRelease';

const evaluationRef = (assignmentId, studentUid) => doc(db, 'evaluations', evaluationDocumentId(assignmentId, studentUid));

// Fetch the evaluation directly using its deterministic document ID.
// This avoids a collection query that may be rejected by Firestore rules.
export async function getFacultyEvaluation(
  assignmentId,
  studentUid,
  facultyUid
) {
  const ref = evaluationRef(assignmentId, studentUid);
  const snapshot = await getDoc(ref);

  if (!snapshot.exists()) return null;

  const evaluation = snapshot.data();

  if (evaluation.facultyUid !== facultyUid) {
    throw new Error(
      'You are not authorized to view this evaluation.'
    );
  }

  return {
    id: snapshot.id,
    ...evaluation
  };
}

export async function listAdminEvaluations() {
  const snapshot = await getDocs(collection(db, 'evaluations'));
  return snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
}

export async function listStudentReleasedEvaluations(studentUid, assignmentIds = []) {
  if (!studentUid) throw new Error('A student profile is required.');
  const ids = [...new Set(assignmentIds)].filter(Boolean);
  const snapshots = await Promise.all(ids.map(assignmentId => getDoc(evaluationRef(assignmentId, studentUid))));
  return snapshots.flatMap(snapshot => {
    if (!snapshot.exists()) return [];
    const evaluation = { id: snapshot.id, ...snapshot.data() };
    return evaluation.studentUid === studentUid && evaluation.released === true ? [evaluation] : [];
  });
}

export async function saveEvaluation({
  assignment,
  submission,
  faculty,
  marks,
  feedback,
  release,
  rubricScores = []
}) {
  if (!assignment || assignment.facultyId !== faculty?.uid) {
    throw new Error(
      'Only the faculty member who owns this assignment can evaluate its submissions.'
    );
  }

  if (!submission || submission.assignmentId !== assignment.id) {
    throw new Error(
      'The submission does not belong to this assignment.'
    );
  }

  const cleanFeedback = String(feedback || '').trim();
  if (cleanFeedback.length > 5000) throw new Error('Feedback must be 5,000 characters or fewer.');
  const rubric = Array.isArray(assignment.rubric) && assignment.rubric.length
    ? validateRubric(assignment.rubric).rubric
    : [];
  const values = rubric.length
    ? calculateRubricResult(rubric, rubricScores, { requireComplete: release })
    : { ...validateEvaluation({ marks, maxMarks: assignment.maxMarks, feedback }), rubricScores: [] };

  // One fixed document per assignment and student.
  const ref = evaluationRef(
    assignment.id,
    submission.studentUid
  );

  const notificationRef = doc(
    db,
    'notifications',
    `evaluation-released-${assignment.id}-${submission.studentUid}`
  );

  await runTransaction(db, async transaction => {
    const current = await transaction.get(ref);

    const shouldNotify =
      release &&
      (!current.exists() || current.data().released !== true);

    const now = serverTimestamp();

    const alreadyReleased =
      current.exists() &&
      current.data().released === true;

    const isReleased = Boolean(release || alreadyReleased);

    transaction.set(ref, {
      submissionId: `${assignment.id}__${submission.studentUid}`,
      assignmentId: assignment.id,
      studentUid: submission.studentUid,
      facultyUid: faculty.uid,
      departmentId: assignment.departmentId,

      marks: values.marks,
      feedback: cleanFeedback,
      ...(rubric.length
        ? { rubricScores: values.rubricScores, maxMarks: values.maxMarks }
        : {}),
      released: isReleased,

      createdAt: current.exists()
        ? current.data().createdAt
        : now,

      updatedAt: now,
      evaluatedAt: now,

      ...(isReleased
        ? {
            releasedAt: release
              ? now
              : current.data().releasedAt
          }
        : {})
    });

    // Notify the student only on the first release.
    // Re-evaluation updates the existing result without
    // creating another release notification.
    if (shouldNotify) {
      transaction.set(notificationRef, {
        recipientUid: submission.studentUid,
        type: 'evaluation_released',
        title: 'Your assignment has been evaluated',
        message: `Marks and faculty feedback are available for ${assignment.title}.`,
        assignmentId: assignment.id,
        createdAt: now,
        read: false
      });
    }
  });

  // Read the saved document directly after the transaction.
  return getFacultyEvaluation(
    assignment.id,
    submission.studentUid,
    faculty.uid
  );
}

export async function bulkReleaseEvaluations({ assignment, faculty, studentUids }) {
  if (!assignment?.id || !faculty?.uid || assignment.facultyId !== faculty.uid
    || (faculty.role && faculty.role !== 'faculty')) {
    throw new Error('Only the faculty member who owns this assignment can release its evaluations.');
  }
  if (!Array.isArray(studentUids) || studentUids.some(uid => typeof uid !== 'string' || !uid)) {
    throw new Error('Select one or more valid students to release.');
  }
  return releaseSequentially(studentUids, async studentUid => {
    const currentAssignmentRef = doc(db, 'assignments', assignment.id);
    const ref = evaluationRef(assignment.id, studentUid);
    const notificationRef = doc(db, 'notifications', firstReleaseNotificationId(assignment.id, studentUid));
    await runTransaction(db, async transaction => {
      const currentAssignmentSnapshot = await transaction.get(currentAssignmentRef);
      const currentEvaluationSnapshot = await transaction.get(ref);
      if (!currentAssignmentSnapshot.exists()
        || currentAssignmentSnapshot.data().facultyId !== faculty.uid
        || (faculty.departmentId && currentAssignmentSnapshot.data().departmentId !== faculty.departmentId)) {
        throw new Error('You are not authorized to release results for this assignment.');
      }
      if (!currentEvaluationSnapshot.exists()) throw new Error('A saved evaluation is required before release.');
      const currentAssignment = { id: currentAssignmentSnapshot.id, ...currentAssignmentSnapshot.data() };
      const currentEvaluation = currentEvaluationSnapshot.data();
      if (currentEvaluation.studentUid !== studentUid || currentEvaluation.facultyUid !== faculty.uid) {
        throw new Error('This evaluation is not available to your account.');
      }
      validateEvaluationForRelease(currentAssignment, currentEvaluation);
      if (!shouldNotifyOnEvaluationRelease(currentEvaluation)) throw new Error('This evaluation has already been released.');

      const now = serverTimestamp();
      transaction.update(ref, { released: true, releasedAt: now, updatedAt: now, evaluatedAt: now });
      transaction.set(notificationRef, {
        recipientUid: studentUid,
        type: 'evaluation_released',
        title: 'Your assignment has been evaluated',
        message: `Marks and faculty feedback are available for ${currentAssignment.title}.`,
        assignmentId: currentAssignment.id,
        createdAt: now,
        read: false,
      });
    });
    return { released: true };
  });
}
