import { getAssignmentSubmissionStatus } from './studentAssignmentStatus.js';
import { isAssignmentVisibleToRole } from './calendarUtils.js';

const numeric = value => typeof value === 'number' && Number.isFinite(value) ? value : null;
const evaluationKey = (assignmentId, studentUid) => `${assignmentId}__${studentUid}`;
const average = values => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;

export function calculateStudentAnalytics(user, assignments, submissions, evaluations, now = new Date()) {
  const applicable = assignments.filter(item => isAssignmentVisibleToRole(item, 'student', user));
  const byAssignment = new Map(applicable.map(item => [item.id, item]));
  const ownSubmissions = submissions.filter(item => item.studentUid === user?.uid && byAssignment.has(item.assignmentId));
  const submissionByAssignment = new Map(ownSubmissions.map(item => [item.assignmentId, item]));
  const ownReleased = evaluations.filter(item => item.studentUid === user?.uid && item.released === true && byAssignment.has(item.assignmentId) && submissionByAssignment.has(item.assignmentId));
  const releasedByAssignment = new Map(ownReleased.map(item => [item.assignmentId, item]));

  let pending = 0;
  let overdue = 0;
  for (const assignment of applicable) {
    const status = getAssignmentSubmissionStatus(assignment, submissionByAssignment.get(assignment.id), releasedByAssignment.has(assignment.id), now);
    if (status === 'Upcoming') pending += 1;
    if (status === 'Missed') overdue += 1;
  }

  const scored = ownReleased.flatMap(evaluation => {
    const assignment = byAssignment.get(evaluation.assignmentId);
    const marks = numeric(evaluation.marks);
    const maxMarks = numeric(assignment?.maxMarks);
    return marks !== null && maxMarks !== null && maxMarks > 0 ? [{ evaluation, assignment, marks, maxMarks, percentage: marks / maxMarks * 100 }] : [];
  });
  const subjectMap = new Map();
  for (const result of scored) {
    const key = result.assignment.subjectId || result.assignment.subjectName || 'unknown';
    const item = subjectMap.get(key) || { subjectId: key, subjectName: result.assignment.subjectName || 'Subject unavailable', marks: [], percentages: [] };
    item.marks.push(result.marks);
    item.percentages.push(result.percentage);
    subjectMap.set(key, item);
  }
  const subjects = [...subjectMap.values()].map(item => ({
    subjectId: item.subjectId,
    subjectName: item.subjectName,
    evaluatedAssignments: item.marks.length,
    averageMarks: average(item.marks),
    averagePercentage: average(item.percentages),
  })).sort((a, b) => (b.averagePercentage || 0) - (a.averagePercentage || 0));

  return {
    totalAssignments: applicable.length,
    submittedAssignments: ownSubmissions.length,
    pendingAssignments: pending,
    overdueAssignments: overdue,
    onTimeSubmissions: ownSubmissions.filter(item => item.late === false).length,
    lateSubmissions: ownSubmissions.filter(item => item.late === true).length,
    releasedEvaluationCount: scored.length,
    overallAverageMarks: average(scored.map(item => item.marks)),
    overallAveragePercentage: average(scored.map(item => item.percentage)),
    subjects,
  };
}

export function calculateFacultyAnalytics(user, assignments, submissions, evaluations) {
  const owned = assignments.filter(item => item.facultyId === user?.uid && (!user?.departmentId || item.departmentId === user.departmentId));
  const assignmentById = new Map(owned.map(item => [item.id, item]));
  const scopedSubmissions = submissions.filter(item => assignmentById.has(item.assignmentId) && item.facultyUid === user?.uid);
  const submissionKeys = new Set(scopedSubmissions.map(item => evaluationKey(item.assignmentId, item.studentUid)));
  const released = evaluations.filter(item => item.released === true && item.facultyUid === user?.uid && submissionKeys.has(evaluationKey(item.assignmentId, item.studentUid)));
  const completedKeys = new Set(released.map(item => evaluationKey(item.assignmentId, item.studentUid)));
  const assignmentAverages = owned.map(assignment => {
    const results = released.filter(item => item.assignmentId === assignment.id).map(item => numeric(item.marks)).filter(value => value !== null);
    return {
      assignmentId: assignment.id,
      title: assignment.title || 'Assignment',
      evaluatedCount: results.length,
      averageMarks: average(results),
      maxMarks: numeric(assignment.maxMarks),
      averagePercentage: average(results.map(value => assignment.maxMarks > 0 ? value / assignment.maxMarks * 100 : null).filter(value => value !== null)),
    };
  }).filter(item => item.evaluatedCount > 0).sort((a, b) => (b.averagePercentage || 0) - (a.averagePercentage || 0));
  const completed = scopedSubmissions.filter(item => completedKeys.has(evaluationKey(item.assignmentId, item.studentUid))).length;

  return {
    totalAssignments: owned.length,
    publishedAssignments: owned.filter(item => item.status === 'published').length,
    draftAssignments: owned.filter(item => item.status === 'draft').length,
    totalSubmissions: scopedSubmissions.length,
    completedEvaluations: completed,
    pendingEvaluations: scopedSubmissions.length - completed,
    evaluationCompletionPercentage: scopedSubmissions.length ? completed / scopedSubmissions.length * 100 : 0,
    assignmentAverages,
  };
}

export function calculateAdminAnalytics({ departments = [], users = [], assignments = [], submissions = [], evaluations = [] }) {
  const departmentStats = departments.map(department => {
    const departmentAssignments = assignments.filter(item => item.departmentId === department.id);
    const departmentSubmissions = submissions.filter(item => item.departmentId === department.id);
    const submissionKeys = new Set(departmentSubmissions.map(item => evaluationKey(item.assignmentId, item.studentUid)));
    const releasedEvaluations = evaluations.filter(item => item.released === true && item.departmentId === department.id && submissionKeys.has(evaluationKey(item.assignmentId, item.studentUid)));
    return {
      departmentId: department.id,
      departmentName: department.name || department.id,
      assignmentCount: departmentAssignments.length,
      publishedAssignments: departmentAssignments.filter(item => item.status === 'published').length,
      submissionCount: departmentSubmissions.length,
      completedEvaluations: releasedEvaluations.length,
      pendingEvaluations: Math.max(0, departmentSubmissions.length - releasedEvaluations.length),
      evaluationCompletionPercentage: departmentSubmissions.length ? releasedEvaluations.length / departmentSubmissions.length * 100 : 0,
    };
  }).sort((a, b) => b.assignmentCount - a.assignmentCount);
  const submittedKeys = new Set(submissions.map(item => evaluationKey(item.assignmentId, item.studentUid)));
  const releasedCount = new Set(evaluations.filter(item => item.released === true && submittedKeys.has(evaluationKey(item.assignmentId, item.studentUid))).map(item => evaluationKey(item.assignmentId, item.studentUid))).size;
  const activeDepartments = departments.filter(item => item.active === true).length;
  return {
    departmentCount: departments.length,
    activeDepartmentCount: activeDepartments,
    activeStudentCount: users.filter(item => item.role === 'student' && item.status === 'active').length,
    activeFacultyCount: users.filter(item => item.role === 'faculty' && item.status === 'approved').length,
    assignmentCount: assignments.length,
    submissionCount: submissions.length,
    releasedEvaluationCount: releasedCount,
    departmentStats,
  };
}
