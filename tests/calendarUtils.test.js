import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calendarDate,
  deriveCalendarStatus,
  evaluationStatusLabel,
  filterCalendarItems,
  getCalendarDays,
  getRemainingTime,
  isAssignmentVisibleToRole,
  groupSubmissionsByDate,
  localDateKey,
  moveCalendarMonth,
  submissionsOnDate,
  startOfCalendarWeek,
  todayCalendarDate
} from '../src/services/calendarUtils.js';

test('calendar month and week ranges start on Sunday and include the expected days', () => {
  const anchor = new Date(2032, 4, 18, 12);
  const monthDays = getCalendarDays('month', anchor);
  const weekDays = getCalendarDays('week', anchor);
  assert.equal(monthDays.length, 42);
  assert.equal(monthDays[0].getDay(), 0);
  assert.ok(monthDays.some(day => day.getMonth() === 4 && day.getDate() === 1));
  assert.equal(weekDays.length, 7);
  assert.equal(weekDays[0].getTime(), startOfCalendarWeek(anchor).getTime());
  assert.equal(weekDays[6].getDay(), 6);
});

test('month navigation and Today navigation return the expected local date', () => {
  const current = new Date(2032, 0, 25, 15);
  assert.deepEqual(moveCalendarMonth(current, 1), new Date(2032, 1, 1));
  assert.deepEqual(moveCalendarMonth(current, -1), new Date(2031, 11, 1));
  assert.deepEqual(todayCalendarDate(current), new Date(2032, 0, 25));
});

test('submission grouping uses submittedAt and supports one, many, and no records', () => {
  const firstDate = new Date(2032, 4, 18, 8, 20);
  const timestamp = { toDate: () => firstDate };
  const rows = [
    { id: 's1', submittedAt: timestamp },
    { id: 's2', submittedAt: new Date(2032, 4, 18, 22, 0) },
    { id: 's3', submittedAt: new Date(2032, 4, 19, 9, 0) }
  ];
  const grouped = groupSubmissionsByDate(rows);
  assert.equal(grouped[localDateKey(firstDate)].length, 2);
  assert.equal(grouped[localDateKey(new Date(2032, 4, 19))].length, 1);
  assert.deepEqual(groupSubmissionsByDate([]), {});
  assert.equal(submissionsOnDate(rows, firstDate).length, 2);
});

test('Firestore timestamps retain their instant and map to the browser local date', () => {
  const timestamp = { toDate: () => new Date('2032-05-18T23:45:00.000Z') };
  assert.equal(localDateKey(timestamp), localDateKey(timestamp.toDate()));
  assert.equal(calendarDate(timestamp).getTime(), timestamp.toDate().getTime());
});

test('evaluation status has an explicit unavailable fallback', () => {
  assert.equal(evaluationStatusLabel(true), 'Evaluated');
  assert.equal(evaluationStatusLabel(false), 'Not evaluated');
  assert.equal(evaluationStatusLabel(false, false), 'Status unavailable');
});

test('deadline status distinguishes due today, upcoming, and overdue boundaries', () => {
  const now = new Date(2032, 4, 18, 9, 0);
  assert.equal(deriveCalendarStatus({ deadline: new Date(2032, 4, 18, 17) }, 'student', now), 'Due Today');
  assert.equal(deriveCalendarStatus({ deadline: new Date(2032, 4, 19, 9) }, 'student', now), 'Upcoming');
  assert.equal(deriveCalendarStatus({ deadline: new Date(2032, 4, 18, 8, 59) }, 'student', now), 'Overdue');
  assert.equal(deriveCalendarStatus({ deadline: now }, 'student', now), 'Overdue');
});

test('student submission and evaluation records take precedence over deadline status', () => {
  const now = new Date(2032, 4, 18, 12);
  const deadline = new Date(2032, 4, 17, 12);
  assert.equal(deriveCalendarStatus({ deadline, submission: { id: 's1' } }, 'student', now), 'Submitted');
  assert.equal(deriveCalendarStatus({ deadline, submission: { id: 's1' }, evaluated: true }, 'student', now), 'Evaluated');
  assert.equal(deriveCalendarStatus({ deadline, submission: { id: 's1' } }, 'faculty', now), 'Overdue');
});

test('remaining time labels deadlines on both sides of the boundary', () => {
  const now = new Date(2032, 4, 18, 9);
  assert.equal(getRemainingTime(new Date(2032, 4, 18, 17), now), 'Due today');
  assert.equal(getRemainingTime(new Date(2032, 4, 19, 9), now), 'Due in 1 day');
  assert.equal(getRemainingTime(new Date(2032, 4, 17, 9), now), 'Overdue by 1 day');
});

test('subject, status, year, and semester filters combine', () => {
  const items = [
    { id: 'a', subjectId: 'math', calendarStatus: 'Upcoming', academicYear: 'Year 2', semester: 3 },
    { id: 'b', subjectId: 'math', calendarStatus: 'Overdue', academicYear: 'Year 2', semester: 3 },
    { id: 'c', subjectId: 'physics', calendarStatus: 'Upcoming', academicYear: 'Year 2', semester: 3 },
    { id: 'd', subjectId: 'math', calendarStatus: 'Upcoming', academicYear: 'Year 3', semester: 4 }
  ];
  assert.deepEqual(filterCalendarItems(items, {
    subjectId: 'math', status: 'Upcoming', academicYear: 'Year 2', semester: '3'
  }).map(item => item.id), ['a']);
});

test('role visibility matches existing student, faculty, and admin scope', () => {
  const user = { uid: 'student-a', role: 'student', departmentId: 'cse', year: 'Year 2', semester: 3 };
  const matching = { status: 'published', departmentId: 'cse', academicYear: 'Year 2', semester: 3 };
  assert.equal(isAssignmentVisibleToRole(matching, 'student', user), true);
  assert.equal(isAssignmentVisibleToRole({ ...matching, departmentId: 'ece' }, 'student', user), false);
  assert.equal(isAssignmentVisibleToRole({ ...matching, status: 'draft' }, 'student', user), false);
  assert.equal(isAssignmentVisibleToRole({ facultyId: 'faculty-a', departmentId: 'cse' }, 'faculty', { uid: 'faculty-a', departmentId: 'cse' }), true);
  assert.equal(isAssignmentVisibleToRole({ facultyId: 'faculty-b', departmentId: 'cse' }, 'faculty', { uid: 'faculty-a', departmentId: 'cse' }), false);
  assert.equal(isAssignmentVisibleToRole({}, 'admin', { uid: 'admin-a', role: 'admin' }), true);
});
