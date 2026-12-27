import { calculateRubricResult } from './rubricEvaluation.js';
import { validateEvaluation } from './workflowValidation.js';

export function validateEvaluationForRelease(assignment, evaluation) {
  if (!assignment?.id || !evaluation || evaluation.assignmentId !== assignment.id) {
    throw new Error('A saved evaluation for this assignment is required.');
  }
  if (evaluation.facultyUid !== assignment.facultyId) {
    throw new Error('This evaluation does not belong to the assignment faculty.');
  }
  if (evaluation.released === true) throw new Error('This evaluation has already been released.');
  const feedback = String(evaluation.feedback || '');
  if (feedback.length > 5000) throw new Error('Overall feedback must be 5,000 characters or fewer.');
  if (Array.isArray(assignment.rubric) && assignment.rubric.length) {
    const result = calculateRubricResult(assignment.rubric, evaluation.rubricScores || [], { requireComplete: true });
    if (evaluation.maxMarks !== result.maxMarks || !Number.isFinite(evaluation.marks)
      || Math.abs(evaluation.marks - result.marks) > 1e-8) {
      throw new Error('Saved rubric totals do not match the assignment rubric. Reopen and save the evaluation.');
    }
    return true;
  }
  if (evaluation.marks === null || evaluation.marks === undefined || evaluation.marks === '' || !Number.isFinite(Number(evaluation.marks))) {
    throw new Error('Valid saved marks are required before release.');
  }
  validateEvaluation({ marks: evaluation.marks, maxMarks: assignment.maxMarks, feedback });
  return true;
}

export function firstReleaseNotificationId(assignmentId, studentUid) {
  return `evaluation-released-${assignmentId}-${studentUid}`;
}

export function shouldNotifyOnEvaluationRelease(evaluation) {
  return evaluation?.released !== true;
}

export async function releaseSequentially(studentUids, releaseOne) {
  const successes = [];
  const failures = [];
  const seen = new Set();
  for (const studentUid of studentUids) {
    if (seen.has(studentUid)) {
      failures.push({ studentUid, error: 'The student was selected more than once.' });
      continue;
    }
    seen.add(studentUid);
    try {
      successes.push({ studentUid, value: await releaseOne(studentUid) });
    } catch (issue) {
      failures.push({ studentUid, error: issue?.message || 'Could not release this evaluation.' });
    }
  }
  return { successes, failures };
}
