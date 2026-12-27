export function getFacultyEvaluationState(evaluation) {
  if (!evaluation) return 'Pending';
  return evaluation.released === true ? 'Released' : 'Draft';
}

function toDate(value) {
  if (value?.toDate) return value.toDate();
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

export function filterFacultySubmissionRows(rows, { search = '', status = 'all', sort = 'date-desc', page = 0, pageSize = 25 } = {}) {
  const needle = search.trim().toLocaleLowerCase();
  const filtered = rows.filter(row => {
    const student = row.submission;
    const state = getFacultyEvaluationState(row.evaluation).toLocaleLowerCase();
    const matchesSearch = !needle || `${student.studentName || ''} ${student.studentRollNumber || ''}`.toLocaleLowerCase().includes(needle);
    return matchesSearch && (status === 'all' || state === status);
  }).sort((left, right) => {
    if (sort === 'name-asc' || sort === 'name-desc') {
      const comparison = (left.submission.studentName || '').localeCompare(right.submission.studentName || '');
      return sort === 'name-asc' ? comparison : -comparison;
    }
    const comparison = (toDate(left.submission.submittedAt)?.getTime() || 0) - (toDate(right.submission.submittedAt)?.getTime() || 0);
    return sort === 'date-asc' ? comparison : -comparison;
  });
  const safePageSize = Math.max(1, Math.floor(pageSize));
  const pageCount = Math.max(1, Math.ceil(filtered.length / safePageSize));
  const safePage = Math.min(Math.max(0, Math.floor(page)), pageCount - 1);
  return {
    filtered,
    visible: filtered.slice(safePage * safePageSize, (safePage + 1) * safePageSize),
    page: safePage,
    pageCount,
  };
}
