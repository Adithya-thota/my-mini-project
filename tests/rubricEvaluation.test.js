import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateRubricResult, evaluationDocumentId, studentCanViewEvaluation, validateRubric } from '../src/services/rubricEvaluation.js';

const rubric = [
  { id: 0, name: 'Concept understanding', maxMarks: 20, order: 0 },
  { id: 1, name: 'Implementation', maxMarks: 30, order: 1 },
];

test('rubric criteria require unique nonempty names and positive maxima', () => {
  assert.equal(validateRubric(rubric).total, 50);
  assert.throws(() => validateRubric([{ name: '  ', maxMarks: 2 }]), /needs a name/);
  assert.throws(() => validateRubric([{ name: 'A', maxMarks: 2 }, { name: 'a', maxMarks: 3 }]), /unique/);
  assert.throws(() => validateRubric([{ name: 'A', maxMarks: 0 }]), /positive maximum/);
});

test('rubric totals and percentage calculate from criterion marks', () => {
  const result = calculateRubricResult(rubric, {
    '0': { marks: '16', feedback: 'Clear explanation' },
    '1': { marks: '24', feedback: '' },
  });
  assert.equal(result.marks, 40);
  assert.equal(result.maxMarks, 50);
  assert.equal(result.percentage, 80);
  assert.equal(result.complete, true);
});

test('criterion marks cannot exceed their maximum and release requires all marks', () => {
  assert.throws(() => calculateRubricResult(rubric, { '0': 21 }), /between 0 and 20/);
  const draft = calculateRubricResult(rubric, { '0': 10 });
  assert.equal(draft.complete, false);
  assert.equal(draft.marks, 10);
  assert.throws(() => calculateRubricResult(rubric, { '0': 10 }, { requireComplete: true }), /every criterion/);
  assert.equal(calculateRubricResult(rubric, { '0': 10, '1': 20 }, { requireComplete: true }).marks, 30);
});

test('draft and re-evaluation use the same deterministic evaluation document', () => {
  assert.equal(evaluationDocumentId('assignment-a', 'student-b'), 'assignment-a__student-b');
  assert.equal(calculateRubricResult(rubric, { '0': 8 }).complete, false);
  assert.equal(calculateRubricResult(rubric, { '0': 18, '1': 27 }).marks, 45);
});

test('students can view only their own released evaluation', () => {
  const evaluation = { studentUid: 'student-1', released: true };
  assert.equal(studentCanViewEvaluation(evaluation, 'student-1'), true);
  assert.equal(studentCanViewEvaluation({ ...evaluation, released: false }, 'student-1'), false);
  assert.equal(studentCanViewEvaluation(evaluation, 'student-2'), false);
});
