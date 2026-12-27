import { deriveCalendarStatus, evaluationStatusLabel, isAssignmentVisibleToRole } from './calendarUtils';
import {
  listAdminAssignments,
  listFacultyAssignments,
  listStudentAssignments
} from './assignmentService';
import {
  listAdminSubmissions,
  listAssignmentSubmissions,
  listStudentSubmissions
} from './submissionService';
import {
  getFacultyEvaluation,
  listAdminEvaluations
} from './evaluationService';
import { getStudentEvaluationStatuses } from './privateStorageService';

function detailFor(submission, assignment, status) {
  return {
    ...submission,
    assignmentTitle: assignment?.title || `Assignment ${submission.assignmentId}`,
    subjectName: assignment?.subjectName || 'Subject unavailable',
    evaluationStatus: status
  };
}

async function studentEvaluationStatuses(submissions) {
  const assignmentIds = [...new Set(submissions.map(item => item.assignmentId).filter(Boolean))];
  const evaluatedByAssignment = {};
  for (let start = 0; start < assignmentIds.length; start += 100) {
    Object.assign(
      evaluatedByAssignment,
      await getStudentEvaluationStatuses(assignmentIds.slice(start, start + 100))
    );
  }
  return evaluatedByAssignment;
}

export async function listRoleSubmissionCalendarData(role, user) {
  if (role === 'student') {
    const submissions = await listStudentSubmissions(user.uid);
    if (!submissions.length) return { submissions: [], evaluationStatusError: '' };

    const [assignmentsResult, evaluationsResult] = await Promise.allSettled([
      listStudentAssignments(user),
      studentEvaluationStatuses(submissions)
    ]);
    const assignments = assignmentsResult.status === 'fulfilled' ? assignmentsResult.value : [];
    const evaluatedByAssignment = evaluationsResult.status === 'fulfilled' ? evaluationsResult.value : {};
    const evaluationStatusError = evaluationsResult.status === 'rejected'
      ? evaluationsResult.reason?.message || 'Evaluation status is unavailable.'
      : '';
    const assignmentsById = new Map(assignments.map(item => [item.id, item]));

    return {
      submissions: submissions.map(submission => {
        const hasEvaluationStatus = Object.hasOwn(evaluatedByAssignment, submission.assignmentId);
        const status = evaluationStatusLabel(
          evaluatedByAssignment[submission.assignmentId] === true,
          !evaluationStatusError && hasEvaluationStatus
        );
        return detailFor(submission, assignmentsById.get(submission.assignmentId), status);
      }),
      evaluationStatusError
    };
  }

  if (role === 'faculty') {
    const assignments = (await listFacultyAssignments(user.uid))
      .filter(item => isAssignmentVisibleToRole(item, 'faculty', user));
    const assignmentResults = await Promise.all(assignments.map(async assignment => ({
      assignment,
      submissions: await listAssignmentSubmissions(assignment.id, user.uid, user.departmentId)
    })));
    const rows = assignmentResults.flatMap(({ assignment, submissions }) =>
      submissions.map(submission => ({ assignment, submission })));
    const evaluationResults = await Promise.all(rows.map(async row => {
      try {
        const evaluation = await getFacultyEvaluation(
          row.assignment.id,
          row.submission.studentUid,
          user.uid
        );
        return { ...row, evaluationStatus: evaluationStatusLabel(Boolean(evaluation)) };
      } catch (issue) {
        return { ...row, evaluationStatus: 'Status unavailable', evaluationError: issue?.message || 'Evaluation status is unavailable.' };
      }
    }));
    const evaluationStatusError = evaluationResults.some(item => item.evaluationError)
      ? 'Evaluation status could not be loaded for one or more submissions.'
      : '';
    return {
      submissions: evaluationResults.map(({ submission, assignment, evaluationStatus }) =>
        detailFor(submission, assignment, evaluationStatus)),
      evaluationStatusError
    };
  }

  if (role === 'admin') {
    if (user?.role !== 'admin') throw new Error('Admin access is required to list all submissions.');
    const [submissions, assignments, evaluationsResult] = await Promise.all([
      listAdminSubmissions(),
      listAdminAssignments(),
      listAdminEvaluations().then(value => ({ ok: true, value })).catch(issue => ({ ok: false, issue }))
    ]);
    const assignmentsById = new Map(assignments.map(item => [item.id, item]));
    const evaluationStatusError = evaluationsResult.ok ? ''
      : evaluationsResult.issue?.message || 'Evaluation status is unavailable.';
    const evaluatedIds = new Set(evaluationsResult.ok
      ? evaluationsResult.value.map(item => `${item.assignmentId}__${item.studentUid}`)
      : []);
    return {
      submissions: submissions.map(submission => detailFor(
        submission,
        assignmentsById.get(submission.assignmentId),
        evaluationStatusError
          ? 'Status unavailable'
          : evaluationStatusLabel(evaluatedIds.has(`${submission.assignmentId}__${submission.studentUid}`))
      )),
      evaluationStatusError
    };
  }

  throw new Error('Unsupported calendar role.');
}

// Kept for the student dashboard deadline widget; evaluation lookup failures
// must not stop submission and deadline data from loading.
export async function listStudentCalendarItems(user) {
  const assignments = await listStudentAssignments(user);
  const submissionRecords = await listStudentSubmissions(user.uid);
  const submissionByAssignment = new Map(submissionRecords.map(item => [item.assignmentId, item]));
  let evaluatedByAssignment = {};
  try {
    const ids = assignments
      .filter(item => submissionByAssignment.has(item.id))
      .map(item => item.id);
    for (let start = 0; start < ids.length; start += 100) {
      Object.assign(evaluatedByAssignment, await getStudentEvaluationStatuses(ids.slice(start, start + 100)));
    }
  } catch (issue) {
    console.warn('[AssignTrack] Dashboard evaluation statuses unavailable', {
      message: issue?.message || 'Evaluation status request failed'
    });
  }

  return assignments
    .filter(item => isAssignmentVisibleToRole(item, 'student', user))
    .map(assignment => {
      const submission = submissionByAssignment.get(assignment.id) || null;
      const evaluated = evaluatedByAssignment[assignment.id] === true;
      return {
        ...assignment,
        submission,
        evaluated,
        submissionCount: submission ? 1 : 0,
        evaluatedCount: evaluated ? 1 : 0,
        calendarStatus: deriveCalendarStatus({
          deadline: assignment.deadline,
          submission,
          evaluated
        }, 'student')
      };
    });
}
