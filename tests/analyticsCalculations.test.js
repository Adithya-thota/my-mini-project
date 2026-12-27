import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateAdminAnalytics,
  calculateFacultyAnalytics,
  calculateStudentAnalytics,
} from '../src/services/analyticsCalculations.js';

const now = new Date('2025-05-15T12:00:00Z');
const student = { uid: 's1', role: 'student', departmentId: 'd1', year: 'Year 2', semester: 2 };

test('student metrics count only applicable work and split submitted, pending, and overdue', () => {
  const assignments = [
    { id: 'a1', status: 'published', departmentId: 'd1', academicYear: 'Year 2', semester: 2, subjectId: 'sub1', subjectName: 'Biology', deadline: new Date('2025-05-20'), maxMarks: 50 },
    { id: 'a2', status: 'published', departmentId: 'd1', academicYear: 'Year 2', semester: 2, subjectId: 'sub1', subjectName: 'Biology', deadline: new Date('2025-05-10'), maxMarks: 50 },
    { id: 'a3', status: 'published', departmentId: 'd1', academicYear: 'Year 2', semester: 2, subjectId: 'sub2', subjectName: 'Physics', deadline: new Date('2025-05-18'), maxMarks: 20 },
    { id: 'a4', status: 'published', departmentId: 'd2', academicYear: 'Year 2', semester: 2, deadline: new Date('2025-05-20'), maxMarks: 10 },
    { id: 'a5', status: 'published', departmentId: 'd1', academicYear: 'Year 2', semester: 2, subjectId: 'sub2', subjectName: 'Physics', deadline: new Date('2025-05-10'), maxMarks: 20 },
  ];
  const submissions = [
    { assignmentId: 'a1', studentUid: 's1', late: false },
    { assignmentId: 'a5', studentUid: 's1', late: true },
    { assignmentId: 'a1', studentUid: 's2', late: false },
  ];
  const evaluations = [
    { assignmentId: 'a1', studentUid: 's1', released: true, marks: 40 },
    { assignmentId: 'a1', studentUid: 's2', released: true, marks: 10 },
    { assignmentId: 'a5', studentUid: 's1', released: false, marks: 17 },
  ];
  const result = calculateStudentAnalytics(student, assignments, submissions, evaluations, now);
  assert.equal(result.totalAssignments, 4);
  assert.equal(result.submittedAssignments, 2);
  assert.equal(result.pendingAssignments, 1);
  assert.equal(result.overdueAssignments, 1);
  assert.equal(result.onTimeSubmissions, 1);
  assert.equal(result.lateSubmissions, 1);
  assert.equal(result.overallAverageMarks, 40);
  assert.equal(result.overallAveragePercentage, 80);
  assert.equal(result.subjects.length, 1);
  assert.equal(result.subjects[0].subjectName, 'Biology');
});

test('student metrics handle empty datasets and ignore missing or unreleased marks', () => {
  const empty = calculateStudentAnalytics(student, [], [], [], now);
  assert.equal(empty.totalAssignments, 0);
  assert.equal(empty.overallAverageMarks, null);
  const assignment = { id: 'a1', status: 'published', departmentId: 'd1', academicYear: 'Year 2', semester: 2, maxMarks: 20 };
  const result = calculateStudentAnalytics(student, [assignment], [{ assignmentId: 'a1', studentUid: 's1', late: false }], [
    { assignmentId: 'a1', studentUid: 's1', released: false, marks: 17 },
    { assignmentId: 'a1', studentUid: 's1', released: true, marks: null },
  ], now);
  assert.equal(result.releasedEvaluationCount, 0);
  assert.equal(result.overallAverageMarks, null);
});

test('faculty metrics count only owned submissions and released evaluations', () => {
  const user = { uid: 'f1', role: 'faculty', departmentId: 'd1' };
  const assignments = [
    { id: 'a1', facultyId: 'f1', departmentId: 'd1', status: 'published', title: 'A', maxMarks: 50 },
    { id: 'a2', facultyId: 'f1', departmentId: 'd1', status: 'draft', title: 'B', maxMarks: 20 },
    { id: 'other', facultyId: 'f2', departmentId: 'd1', status: 'published', maxMarks: 10 },
  ];
  const submissions = [
    { assignmentId: 'a1', studentUid: 's1', facultyUid: 'f1' },
    { assignmentId: 'a1', studentUid: 's2', facultyUid: 'f1' },
    { assignmentId: 'a2', studentUid: 's3', facultyUid: 'f1' },
    { assignmentId: 'other', studentUid: 's4', facultyUid: 'f2' },
  ];
  const evaluations = [
    { assignmentId: 'a1', studentUid: 's1', facultyUid: 'f1', released: true, marks: 40 },
    { assignmentId: 'a1', studentUid: 's2', facultyUid: 'f1', released: false, marks: 30 },
  ];
  const result = calculateFacultyAnalytics(user, assignments, submissions, evaluations);
  assert.equal(result.totalAssignments, 2);
  assert.equal(result.publishedAssignments, 1);
  assert.equal(result.draftAssignments, 1);
  assert.equal(result.totalSubmissions, 3);
  assert.equal(result.completedEvaluations, 1);
  assert.equal(result.pendingEvaluations, 2);
  assert.ok(Math.abs(result.evaluationCompletionPercentage - 100 / 3) < 1e-10);
  assert.equal(result.assignmentAverages[0].averageMarks, 40);
});

test('admin department statistics count released evaluation progress and handle empty departments', () => {
  const result = calculateAdminAnalytics({
    departments: [{ id: 'd1', name: 'Science', active: true }, { id: 'd2', name: 'Arts', active: false }],
    users: [{ role: 'student', status: 'active' }, { role: 'faculty', status: 'approved' }, { role: 'student', status: 'pending' }],
    assignments: [{ id: 'a1', departmentId: 'd1', status: 'published' }],
    submissions: [{ assignmentId: 'a1', studentUid: 's1', departmentId: 'd1' }, { assignmentId: 'a1', studentUid: 's2', departmentId: 'd1' }],
    evaluations: [
      { assignmentId: 'a1', studentUid: 's1', departmentId: 'd1', released: true },
      { assignmentId: 'a1', studentUid: 's2', departmentId: 'd1', released: false },
    ],
  });
  assert.equal(result.departmentCount, 2);
  assert.equal(result.activeDepartmentCount, 1);
  assert.equal(result.activeStudentCount, 1);
  assert.equal(result.activeFacultyCount, 1);
  assert.equal(result.releasedEvaluationCount, 1);
  assert.deepEqual(result.departmentStats[0], {
    departmentId: 'd1', departmentName: 'Science', assignmentCount: 1,
    publishedAssignments: 1, submissionCount: 2, completedEvaluations: 1,
    pendingEvaluations: 1, evaluationCompletionPercentage: 50,
  });
  assert.equal(result.departmentStats[1].evaluationCompletionPercentage, 0);
});
