
import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp
} from 'firebase/firestore';

import { db } from '../firebase/client';
import { validateEvaluation } from './workflowValidation';

const evaluationRef = (assignmentId, studentUid) =>
  doc(db, 'evaluations', `${assignmentId}__${studentUid}`);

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

export async function saveEvaluation({
  assignment,
  submission,
  faculty,
  marks,
  feedback,
  release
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

  const values = validateEvaluation({
    marks,
    maxMarks: assignment.maxMarks,
    feedback
  });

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
      feedback: values.feedback,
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
