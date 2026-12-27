export function getAssignmentSubmissionStatus(
  assignment,
  submission,
  evaluated = false,
  now = new Date()
) {
  if (evaluated) return 'Evaluated';
  if (submission) return 'Submitted / Awaiting evaluation';

  const deadline = assignment.deadline?.toDate
    ? assignment.deadline.toDate()
    : new Date(assignment.deadline);

  return Number.isFinite(deadline.getTime()) && deadline <= now
    ? 'Missed'
    : 'Upcoming';
}

export function assertSubmissionCanBeReplaced({
  hasSubmission,
  allowResubmission,
  late,
  evaluated
}) {
  if (evaluated) {
    throw new Error('This submission has already been evaluated and cannot be replaced.');
  }
  if (hasSubmission && !allowResubmission) {
    throw new Error('A submission already exists and this assignment does not allow replacement.');
  }
  if (hasSubmission && late) {
    throw new Error('A submission can only be replaced before the deadline.');
  }
}
