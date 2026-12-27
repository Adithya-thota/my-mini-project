export function canRemoveUnreferencedDraftAttachment({ profile, uid, departmentId, assignment, path }) {
  return Boolean(
    profile?.role === 'faculty'
    && profile.status === 'approved'
    && profile.departmentId === departmentId
    && assignment
    && assignment.facultyId === uid
    && assignment.departmentId === departmentId
    && assignment.status === 'draft'
    && !(Array.isArray(assignment.attachments)
      && assignment.attachments.some(item => item?.path === path))
  );
}

export function canAccessSubmissionFile({ profile, requesterUid, targetUid, assignmentId, assignment, submission, path }) {
  if (!assignment || !submission
    || submission.assignmentId !== assignmentId
    || submission.studentUid !== targetUid
    || submission.filePath !== path) return false;

  if (profile?.role === 'faculty' && assignment.facultyId !== requesterUid) return false;
  if (profile?.role === 'student' && targetUid !== requesterUid) return false;
  return true;
}
