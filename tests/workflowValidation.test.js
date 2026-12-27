import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_PDF_BYTES, validateEvaluation, validatePdfFile, validateSubmissionContext } from '../src/services/workflowValidation.js';

test('accepts a PDF within the 10 MB limit', () => {
  assert.equal(validatePdfFile({ name: 'work.pdf', type: 'application/pdf', size: MAX_PDF_BYTES }), true);
});

test('rejects non-PDF types and oversized files', () => {
  assert.throws(() => validatePdfFile({ name: 'work.doc', type: 'application/msword', size: 10 }), /Only PDF/);
  assert.throws(() => validatePdfFile({ name: 'work.pdf', type: 'application/pdf', size: MAX_PDF_BYTES + 1 }), /10 MB/);
});

test('requires a published matching assignment before the deadline', () => {
  const student = { role: 'student', status: 'active', departmentId: 'cse', year: 'Year 2', semester: 3 };
  const assignment = { status: 'published', departmentId: 'cse', academicYear: 'Year 2', semester: 3, deadline: new Date('2030-01-01T00:00:00Z') };
  assert.deepEqual(validateSubmissionContext(assignment, student, new Date('2029-01-01T00:00:00Z')), { late: false });
  assert.deepEqual(validateSubmissionContext({ ...assignment, allowLateSubmissions: true }, student, new Date('2031-01-01T00:00:00Z')), { late: true });
  assert.throws(() => validateSubmissionContext({ ...assignment, departmentId: 'ece' }, student, new Date('2029-01-01T00:00:00Z')), /does not match/);
  assert.throws(() => validateSubmissionContext(assignment, student, new Date('2031-01-01T00:00:00Z')), /deadline has passed/);
});

test('validates marks against the assignment maximum', () => {
  assert.deepEqual(validateEvaluation({ marks: '7.5', maxMarks: 10, feedback: 'Good work' }), { marks: 7.5, feedback: 'Good work' });
  assert.throws(() => validateEvaluation({ marks: 11, maxMarks: 10, feedback: '' }), /between 0 and 10/);
  assert.throws(() => validateEvaluation({ marks: -1, maxMarks: 10, feedback: '' }), /between 0 and 10/);
});
