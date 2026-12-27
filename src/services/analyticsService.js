import { deriveCalendarStatus } from './calendarUtils';
import { listStudentAssignments, listFacultyAssignments } from './assignmentService';
import { listAssignmentSubmissions, listStudentSubmissions } from './submissionService';
import { getFacultyEvaluation, listStudentReleasedEvaluations } from './evaluationService';
import { calculateFacultyAnalytics, calculateStudentAnalytics } from './analyticsCalculations';

export async function loadStudentDashboardSnapshot(user) {
  if (!user || user.role !== 'student') throw new Error('Student access is required.');
  const assignments = await listStudentAssignments(user);
  const submissions = await listStudentSubmissions(user.uid);
  const applicableIds = new Set(assignments.map(item => item.id));
  const applicableSubmissions = submissions.filter(item => applicableIds.has(item.assignmentId));
  const evaluations = await listStudentReleasedEvaluations(user.uid, [...new Set(applicableSubmissions.map(item => item.assignmentId))]);
  const submissionByAssignment = new Map(applicableSubmissions.map(item => [item.assignmentId, item]));
  const releasedIds = new Set(evaluations.filter(item => applicableIds.has(item.assignmentId) && item.released === true && item.studentUid === user.uid).map(item => item.assignmentId));
  const analytics = calculateStudentAnalytics(user, assignments, applicableSubmissions, evaluations);
  const deadlineItems = assignments.map(assignment => {
    const submission = submissionByAssignment.get(assignment.id) || null;
    const evaluated = releasedIds.has(assignment.id);
    return {
      ...assignment,
      submission,
      evaluated,
      submissionCount: submission ? 1 : 0,
      evaluatedCount: evaluated ? 1 : 0,
      calendarStatus: deriveCalendarStatus({ deadline: assignment.deadline, submission, evaluated }, 'student'),
    };
  });
  return { assignments: deadlineItems, analytics };
}

export async function loadFacultyDashboardAnalytics(user, assignments) {
  if (!user || user.role !== 'faculty') throw new Error('Faculty access is required.');
  const authorized = assignments.filter(item => item.facultyId === user.uid
    && (!user.departmentId || item.departmentId === user.departmentId));
  const groups = await Promise.all(authorized.map(async assignment => ({
    assignment,
    submissions: await listAssignmentSubmissions(assignment.id, user.uid, user.departmentId),
  })));
  const submissions = groups.flatMap(item => item.submissions);
  const evaluations = [];
  const batchSize = 10;
  for (let index = 0; index < submissions.length; index += batchSize) {
    const batch = submissions.slice(index, index + batchSize);
    const results = await Promise.all(batch.map(item => getFacultyEvaluation(item.assignmentId, item.studentUid, user.uid)));
    evaluations.push(...results.filter(Boolean));
  }
  return calculateFacultyAnalytics(user, authorized, submissions, evaluations);
}
