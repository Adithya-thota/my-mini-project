import test from 'node:test';
import assert from 'node:assert/strict';
import {
  firstReleaseNotificationId,
  releaseSequentially,
  shouldNotifyOnEvaluationRelease,
  validateEvaluationForRelease,
} from '../src/services/evaluationRelease.js';
import {
  filterFacultySubmissionRows,
  getFacultyEvaluationState,
} from '../src/services/facultySubmissionModel.js';

const baseAssignment = { id: 'assignment-a', facultyId: 'faculty-a', maxMarks: 100 };
const evaluation = { assignmentId: 'assignment-a', facultyUid: 'faculty-a', marks: 72, feedback: 'Good work', released: false };

test('release validation allows a saved complete non-rubric evaluation and rejects incomplete or mismatched data', () => {
  assert.equal(validateEvaluationForRelease(baseAssignment, evaluation), true);
  assert.throws(() => validateEvaluationForRelease(baseAssignment, { ...evaluation, marks: null }), /valid saved marks/i);
  assert.throws(() => validateEvaluationForRelease(baseAssignment, { ...evaluation, marks: 101 }), /between 0 and 100/i);
  assert.throws(() => validateEvaluationForRelease(baseAssignment, { ...evaluation, facultyUid: 'other-faculty' }), /does not belong/i);
  assert.throws(() => validateEvaluationForRelease(baseAssignment, { ...evaluation, released: true }), /already been released/i);
});

test('release validation rejects incomplete rubric drafts and accepts complete criterion marks', () => {
  const assignment = { ...baseAssignment, maxMarks: 50, rubric: [{ id: 0, name: 'Concepts', maxMarks: 20 }, { id: 1, name: 'Implementation', maxMarks: 30 }] };
  assert.throws(() => validateEvaluationForRelease(assignment, { ...evaluation, maxMarks: 50, marks: 20, rubricScores: [{ criterionId: 0, marks: 20 }, { criterionId: 1, marks: null }] }), /every criterion/i);
  assert.equal(validateEvaluationForRelease(assignment, { ...evaluation, maxMarks: 50, marks: 35, rubricScores: [{ criterionId: 0, marks: 15 }, { criterionId: 1, marks: 20 }] }), true);
  assert.throws(() => validateEvaluationForRelease(assignment, { ...evaluation, maxMarks: 51, marks: 35, rubricScores: [{ criterionId: 0, marks: 15 }, { criterionId: 1, marks: 20 }] }), /totals do not match/i);
});

test('bulk release helper reports per-record successes, failures, and duplicate selections', async () => {
  const result = await releaseSequentially(['student-a', 'student-b', 'student-a'], async uid => {
    if (uid === 'student-b') throw new Error('Evaluation changed before release.');
    return { released: true };
  });
  assert.deepEqual(result.successes.map(item => item.studentUid), ['student-a']);
  assert.equal(result.failures.length, 2);
  assert.match(result.failures[0].error, /changed before release/);
  assert.match(result.failures[1].error, /more than once/);
});

test('release notifications use the existing deterministic ID and only apply on first release', () => {
  assert.equal(firstReleaseNotificationId('assignment-a', 'student-a'), 'evaluation-released-assignment-a-student-a');
  assert.equal(shouldNotifyOnEvaluationRelease({ released: false }), true);
  assert.equal(shouldNotifyOnEvaluationRelease({ released: true }), false);
});

test('submission rows support student search, evaluation filters, sorting, and pagination', () => {
  const rows = [
    { submission: { studentUid: 'b', studentName: 'Zara Noor', studentRollNumber: 'R-2', submittedAt: new Date('2026-02-02') }, evaluation: null },
    { submission: { studentUid: 'a', studentName: 'Alex Lee', studentRollNumber: 'R-1', submittedAt: new Date('2026-02-03') }, evaluation: { released: false } },
    { submission: { studentUid: 'c', studentName: 'Amir Shah', studentRollNumber: 'R-3', submittedAt: new Date('2026-02-01') }, evaluation: { released: true } },
  ];
  assert.equal(getFacultyEvaluationState(null), 'Pending');
  assert.equal(getFacultyEvaluationState({ released: false }), 'Draft');
  assert.equal(getFacultyEvaluationState({ released: true }), 'Released');

  const draftPage = filterFacultySubmissionRows(rows, { search: 'r-1', status: 'draft', sort: 'name-asc', page: 0, pageSize: 1 });
  assert.deepEqual(draftPage.visible.map(row => row.submission.studentUid), ['a']);
  assert.equal(draftPage.filtered.length, 1);

  const sortedPage = filterFacultySubmissionRows(rows, { sort: 'name-asc', page: 1, pageSize: 2 });
  assert.deepEqual(sortedPage.visible.map(row => row.submission.studentName), ['Zara Noor']);
  assert.equal(sortedPage.pageCount, 2);
});
