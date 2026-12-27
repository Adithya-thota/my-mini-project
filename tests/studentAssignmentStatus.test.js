import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertSubmissionCanBeReplaced,
  getAssignmentSubmissionStatus
} from '../src/services/studentAssignmentStatus.js';

const futureAssignment = { deadline: new Date('2032-01-01T00:00:00Z') };
const pastAssignment = { deadline: new Date('2028-01-01T00:00:00Z') };
const now = new Date('2030-01-01T00:00:00Z');

test('assignment status follows submission, evaluation, and deadline records', () => {
  assert.equal(getAssignmentSubmissionStatus(futureAssignment, null, false, now), 'Upcoming');
  assert.equal(getAssignmentSubmissionStatus(futureAssignment, { id: 'submission' }, false, now), 'Submitted / Awaiting evaluation');
  assert.equal(getAssignmentSubmissionStatus(futureAssignment, { id: 'submission' }, true, now), 'Evaluated');
  assert.equal(getAssignmentSubmissionStatus(pastAssignment, null, false, now), 'Missed');
});

test('student replacements remain allowed before evaluation when settings permit', () => {
  assert.doesNotThrow(() => assertSubmissionCanBeReplaced({
    hasSubmission: true,
    allowResubmission: true,
    late: false,
    evaluated: false
  }));
});

test('draft and released evaluation existence both block student replacement', () => {
  for (const releaseState of ['draft', 'released']) {
    const evaluated = Boolean(releaseState);
    assert.throws(() => assertSubmissionCanBeReplaced({
      hasSubmission: true,
      allowResubmission: true,
      late: false,
      evaluated
    }), /already been evaluated/);
  }
});

test('replacement restrictions retain the existing resubmission and deadline rules', () => {
  assert.throws(() => assertSubmissionCanBeReplaced({
    hasSubmission: true,
    allowResubmission: false,
    late: false,
    evaluated: false
  }), /does not allow replacement/);
  assert.throws(() => assertSubmissionCanBeReplaced({
    hasSubmission: true,
    allowResubmission: true,
    late: true,
    evaluated: false
  }), /only be replaced before the deadline/);
});
