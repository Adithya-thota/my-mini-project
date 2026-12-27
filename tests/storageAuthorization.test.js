import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAccessSubmissionFile,
  canRemoveUnreferencedDraftAttachment,
} from '../supabase/functions/_shared/storageAuthorization.js';

const facultyA = { role: 'faculty', status: 'approved', departmentId: 'CSE' };
const assignmentA = {
  facultyId: 'faculty-a',
  departmentId: 'CSE',
  status: 'draft',
  attachments: [],
};
const path = 'assignments/CSE/assignment-a/f13411ae-7507-4ce6-8ad4-7d9e4f8735ca.pdf';

test('faculty cannot delete an orphan assignment attachment based only on department and path', () => {
  assert.equal(canRemoveUnreferencedDraftAttachment({
    profile: facultyA,
    uid: 'faculty-a',
    departmentId: 'CSE',
    assignment: null,
    path,
  }), false);
});

test('authorized faculty can remove an unreferenced attachment from their existing draft', () => {
  assert.equal(canRemoveUnreferencedDraftAttachment({
    profile: facultyA,
    uid: 'faculty-a',
    departmentId: 'CSE',
    assignment: assignmentA,
    path,
  }), true);
});

test('faculty cannot remove another faculty member’s assignment attachment', () => {
  assert.equal(canRemoveUnreferencedDraftAttachment({
    profile: facultyA,
    uid: 'faculty-a',
    departmentId: 'CSE',
    assignment: { ...assignmentA, facultyId: 'faculty-b' },
    path,
  }), false);
});

const assignmentId = 'assignment-a';
const submissionPath = 'submissions/student-a/assignment-a/f13411ae-7507-4ce6-8ad4-7d9e4f8735ca.pdf';
const submission = {
  assignmentId,
  studentUid: 'student-a',
  filePath: submissionPath,
};
const studentA = { role: 'student', status: 'active', departmentId: 'CSE' };
const assignmentOwnedByFacultyA = { facultyId: 'faculty-a', departmentId: 'CSE' };

function canStudentAAccess(targetUid, record = submission, path = submissionPath, assignment = assignmentOwnedByFacultyA) {
  return canAccessSubmissionFile({
    profile: studentA,
    requesterUid: 'student-a',
    targetUid,
    assignmentId,
    assignment,
    submission: record,
    path,
  });
}

function canFacultyAAccess(targetUid, record = submission, path = submissionPath, assignment = assignmentOwnedByFacultyA) {
  return canAccessSubmissionFile({
    profile: facultyA,
    requesterUid: 'faculty-a',
    targetUid,
    assignmentId,
    assignment,
    submission: record,
    path,
  });
}

test('a student can access their own matching submission file', () => {
  assert.equal(canStudentAAccess('student-a'), true);
});

test('a student cannot access another student submission even when they supply its UID and path', () => {
  const otherStudentPath = 'submissions/student-b/assignment-a/f13411ae-7507-4ce6-8ad4-7d9e4f8735ca.pdf';
  const otherSubmission = {
    assignmentId,
    studentUid: 'student-b',
    filePath: otherStudentPath,
  };

  // The Edge Function derives targetUid from the authenticated UID for students.
  assert.equal(canStudentAAccess('student-a', otherSubmission, otherStudentPath), false);
  // Even if a caller tries to pass the other UID as the target, it cannot match the authenticated UID.
  assert.equal(canStudentAAccess('student-b', otherSubmission, otherStudentPath), false);
});

test('faculty can access a matching submission for their own assignment', () => {
  assert.equal(canFacultyAAccess('student-a'), true);
});

test('faculty cannot access a submission for another faculty member assignment', () => {
  assert.equal(canFacultyAAccess('student-a', submission, submissionPath, {
    facultyId: 'faculty-b',
    departmentId: 'CSE',
  }), false);
});

test('faculty download rejects submission assignment, student, and file path mismatches', () => {
  assert.equal(canFacultyAAccess('student-a', { ...submission, assignmentId: 'assignment-b' }), false);
  assert.equal(canFacultyAAccess('student-a', { ...submission, studentUid: 'student-b' }), false);
  assert.equal(canFacultyAAccess('student-a', { ...submission, filePath: 'submissions/student-a/assignment-a/other.pdf' }), false);
  assert.equal(canFacultyAAccess('student-a', submission, 'submissions/student-a/assignment-a/other.pdf'), false);
});
