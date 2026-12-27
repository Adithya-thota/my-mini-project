export function calendarDate(value) {
  const date = value?.toDate ? value.toDate() : value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date : null;
}

export function startOfCalendarWeek(value) {
  const date = calendarDate(value) || new Date();
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  start.setDate(start.getDate() - start.getDay());
  return start;
}

export function getCalendarDays(view, anchorDate = new Date()) {
  const anchor = calendarDate(anchorDate) || new Date();
  const start = view === 'week'
    ? startOfCalendarWeek(anchor)
    : startOfCalendarWeek(new Date(anchor.getFullYear(), anchor.getMonth(), 1));
  const count = view === 'week' ? 7 : 42;

  return Array.from({ length: count }, (_, index) => {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
    return day;
  });
}

export function moveCalendarMonth(anchorDate, amount) {
  const anchor = calendarDate(anchorDate) || new Date();
  return new Date(anchor.getFullYear(), anchor.getMonth() + amount, 1);
}

export function todayCalendarDate(now = new Date()) {
  const date = calendarDate(now) || new Date();
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function localDateKey(value) {
  const date = calendarDate(value);
  if (!date) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function groupSubmissionsByDate(submissions) {
  return submissions.reduce((grouped, submission) => {
    const key = localDateKey(submission.submittedAt);
    if (!key) return grouped;
    grouped[key] ||= [];
    grouped[key].push(submission);
    return grouped;
  }, {});
}

export function submissionsOnDate(submissions, selectedDate) {
  if (!selectedDate) return [];
  return submissions.filter(item => sameCalendarDay(item.submittedAt, selectedDate));
}

export function evaluationStatusLabel(evaluated, available = true) {
  if (!available) return 'Status unavailable';
  return evaluated ? 'Evaluated' : 'Not evaluated';
}

export function sameCalendarDay(firstValue, secondValue) {
  const first = calendarDate(firstValue);
  const second = calendarDate(secondValue);
  return Boolean(first && second && first.getFullYear() === second.getFullYear()
    && first.getMonth() === second.getMonth()
    && first.getDate() === second.getDate());
}

export function deriveCalendarStatus({ deadline, submission, evaluated }, role, now = new Date()) {
  if (role === 'student') {
    if (evaluated) return 'Evaluated';
    if (submission) return 'Submitted';
  }

  const due = calendarDate(deadline);
  if (!due) return 'Upcoming';
  if (due.getTime() <= now.getTime()) return 'Overdue';
  return sameCalendarDay(due, now) ? 'Due Today' : 'Upcoming';
}

export function isAssignmentVisibleToRole(assignment, role, user) {
  if (role === 'admin') return true;
  if (role === 'faculty') {
    return Boolean(user?.uid && assignment.facultyId === user.uid
      && (!user.departmentId || assignment.departmentId === user.departmentId));
  }
  if (role === 'student') {
    return Boolean(assignment.status === 'published'
      && assignment.departmentId === user?.departmentId
      && assignment.academicYear === user?.year
      && Number(assignment.semester) === Number(user?.semester));
  }
  return false;
}

export function filterCalendarItems(items, filters = {}) {
  return items.filter(item =>
    (!filters.subjectId || item.subjectId === filters.subjectId)
    && (!filters.status || filters.status === 'all' || item.calendarStatus === filters.status)
    && (!filters.academicYear || filters.academicYear === 'all' || item.academicYear === filters.academicYear)
    && (!filters.semester || filters.semester === 'all' || String(item.semester) === String(filters.semester))
  );
}

export function getRemainingTime(value, now = new Date()) {
  const due = calendarDate(value);
  if (!due) return 'Date unavailable';
  const delta = due.getTime() - now.getTime();
  if (delta <= 0) {
    const days = Math.floor(Math.abs(delta) / 86400000);
    return days === 0 ? 'Overdue today' : `Overdue by ${days} day${days === 1 ? '' : 's'}`;
  }
  if (sameCalendarDay(due, now)) return 'Due today';
  const days = Math.ceil(delta / 86400000);
  return `Due in ${days} day${days === 1 ? '' : 's'}`;
}
