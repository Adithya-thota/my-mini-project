export const MAX_PDF_BYTES = 10 * 1024 * 1024;

export function validatePdfFile(file) {
  if (!file) throw new Error('Choose a PDF file first.');
  if (!String(file.name || '').toLowerCase().endsWith('.pdf') || file.type !== 'application/pdf') {
    throw new Error('Only PDF files are accepted. Check both the file extension and PDF file type.');
  }
  if (!Number.isInteger(file.size) || file.size < 1 || file.size > MAX_PDF_BYTES) {
    throw new Error('The PDF must be between 1 byte and 10 MB.');
  }
  return true;
}

export function validateSubmissionContext(assignment, student, now = new Date()) {
  if (!assignment || assignment.status !== 'published') throw new Error('This assignment is not open for submissions.');
  if (!student || student.role !== 'student' || student.status !== 'active') throw new Error('An active student account is required.');
  if (assignment.departmentId !== student.departmentId || assignment.academicYear !== student.year || Number(assignment.semester) !== Number(student.semester)) {
    throw new Error('This assignment does not match your academic profile.');
  }
  const deadline = assignment.deadline?.toDate ? assignment.deadline.toDate() : new Date(assignment.deadline);
  if (!Number.isFinite(deadline.getTime())) throw new Error('This assignment has no valid submission deadline.');
  const late = deadline <= now;
  if (late && assignment.allowLateSubmissions !== true) throw new Error('The submission deadline has passed. Late submissions are not enabled.');
  return { late };
}

export function validateEvaluation({ marks, maxMarks, feedback }) {
  const value = Number(marks);
  const limit = Number(maxMarks);
  const cleanFeedback = String(feedback || '').trim();
  if (!Number.isFinite(value) || value < 0 || value > limit) throw new Error(`Marks must be between 0 and ${limit}.`);
  if (cleanFeedback.length > 5000) throw new Error('Feedback must be 5,000 characters or fewer.');
  return { marks: value, feedback: cleanFeedback };
}
