import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { EmptyState, ErrorState, SectionHeading } from '../components/Primitives';
import { useAuth } from '../context/AuthContext';
import { listRoleSubmissionCalendarData } from '../services/assignmentCalendarService';
import {
  calendarDate,
  getCalendarDays,
  groupSubmissionsByDate,
  localDateKey,
  moveCalendarMonth,
  sameCalendarDay,
  submissionsOnDate,
  todayCalendarDate
} from '../services/calendarUtils';

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const monthLabel = date => new Intl.DateTimeFormat(undefined, {
  month: 'long',
  year: 'numeric'
}).format(date);
const dateLabel = date => new Intl.DateTimeFormat(undefined, {
  month: 'long',
  day: 'numeric',
  year: 'numeric'
}).format(date);
const submittedDateTime = value => {
  const date = calendarDate(value);
  return date
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
    : 'Date unavailable';
};

function SubmissionDetails({ submissions, selectedDate, role }) {
  const selectedSubmissions = submissionsOnDate(submissions, selectedDate)
    .sort((a, b) => (calendarDate(a.submittedAt)?.getTime() || 0) - (calendarDate(b.submittedAt)?.getTime() || 0));

  return <section className="panel submission-calendar-details" aria-live="polite">
    <div className="panel-heading">
      <div>
        <h2>{selectedDate ? dateLabel(selectedDate) : 'Select a date'}</h2>
        <p>{selectedSubmissions.length} submission{selectedSubmissions.length === 1 ? '' : 's'}</p>
      </div>
    </div>
    {selectedSubmissions.length ? <ul className="submission-calendar-list">
      {selectedSubmissions.map(item => {
        const assignmentHref = role === 'student'
          ? `/student/assignments/${item.assignmentId}`
          : role === 'faculty'
            ? `/faculty/assignments/${item.assignmentId}`
            : null;
        return <li key={item.id}>
          <div className="submission-calendar-item-main">
            <strong>{assignmentHref
              ? <Link to={assignmentHref}>{item.assignmentTitle}</Link>
              : item.assignmentTitle}</strong>
            <span>{item.subjectName}</span>
            {role !== 'student' && item.studentName && <span>Student: {item.studentName}</span>}
            <time dateTime={calendarDate(item.submittedAt)?.toISOString()}>
              Submitted {submittedDateTime(item.submittedAt)}
            </time>
          </div>
          <span className={`submission-evaluation-status${item.evaluationStatus === 'Status unavailable' ? ' is-unavailable' : ''}`}>
            {item.evaluationStatus}
          </span>
        </li>;
      })}
    </ul> : <p className="submission-calendar-empty">No submissions on this date.</p>}
  </section>;
}

export default function AssignmentCalendarPage({ role, user: userProp }) {
  const { user: authUser } = useAuth();
  const user = userProp || authUser;
  const [submissions, setSubmissions] = useState([]);
  const [evaluationStatusError, setEvaluationStatusError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const [month, setMonth] = useState(() => todayCalendarDate());
  const [selectedDate, setSelectedDate] = useState(() => todayCalendarDate());

  const load = () => {
    setLoading(true);
    setLoadError('');
    listRoleSubmissionCalendarData(role, user)
      .then(result => {
        setSubmissions(result.submissions);
        setEvaluationStatusError(result.evaluationStatusError);
      })
      .catch(issue => {
        setLoadError(issue?.code === 'unavailable' || issue?.code === 'network-request-failed'
          ? 'You appear to be offline. Reconnect and retry to load submission dates.'
          : issue?.message || 'Could not load submission dates.');
      })
      .finally(() => setLoading(false));
  };

  useEffect(load, [role, user.uid, user.departmentId, user.year, user.semester]);
  useEffect(() => {
    const refresh = () => load();
    window.addEventListener('assigntrack:submission-updated', refresh);
    return () => window.removeEventListener('assigntrack:submission-updated', refresh);
  }, [role, user.uid, user.departmentId, user.year, user.semester]);

  const days = useMemo(() => getCalendarDays('month', month), [month]);
  const submissionsByDate = useMemo(() => groupSubmissionsByDate(submissions), [submissions]);
  const selectedCount = selectedDate ? (submissionsByDate[localDateKey(selectedDate)] || []).length : 0;

  const changeMonth = amount => {
    setMonth(current => moveCalendarMonth(current, amount));
    setSelectedDate(null);
  };
  const goToToday = () => {
    const today = todayCalendarDate();
    setMonth(today);
    setSelectedDate(today);
  };

  return <>
    <SectionHeading
      eyebrow="SUBMISSION HISTORY"
      title="Submission calendar"
      description="See the dates your assignment submissions were recorded."
    />

    {evaluationStatusError && <p className="submission-calendar-warning" role="status">
      Evaluation status is unavailable: {evaluationStatusError} Submission dates are still shown.
    </p>}

    <section className="panel submission-calendar-panel">
      <div className="submission-calendar-toolbar">
        <div className="submission-calendar-navigation">
          <button className="button button-outline button-sm" type="button" onClick={() => changeMonth(-1)} aria-label="Previous month"><ChevronLeft size={15} /></button>
          <h2 aria-live="polite">{monthLabel(month)}</h2>
          <button className="button button-outline button-sm" type="button" onClick={() => changeMonth(1)} aria-label="Next month"><ChevronRight size={15} /></button>
        </div>
        <button className="button button-outline button-sm" type="button" onClick={goToToday}>Today</button>
      </div>

      {loading ? <div className="submission-loading"><CalendarDays size={16} /> Loading submission dates…</div>
        : loadError ? <ErrorState onRetry={load}>{loadError}</ErrorState>
          : <>
            <div className="submission-month-grid" role="grid" aria-label={`${monthLabel(month)} submission calendar`}>
              {weekdays.map(day => <div className="submission-weekday" role="columnheader" key={day}>{day}</div>)}
              {days.map(day => {
                const key = localDateKey(day);
                const daySubmissions = submissionsByDate[key] || [];
                const today = sameCalendarDay(day, new Date());
                const selected = selectedDate && sameCalendarDay(day, selectedDate);
                const outsideMonth = day.getMonth() !== month.getMonth();
                return <button
                  className={`submission-calendar-day${today ? ' is-today' : ''}${selected ? ' is-selected' : ''}${outsideMonth ? ' is-outside' : ''}${daySubmissions.length ? ' has-submissions' : ''}`}
                  type="button"
                  role="gridcell"
                  aria-pressed={Boolean(selected)}
                  aria-label={`${dateLabel(day)}, ${daySubmissions.length} submission${daySubmissions.length === 1 ? '' : 's'}`}
                  key={key}
                  onClick={() => setSelectedDate(day)}
                >
                  <span className="submission-calendar-day-number" aria-current={today ? 'date' : undefined}>{day.getDate()}</span>
                  {daySubmissions.length > 0 && <span className="submission-calendar-markers" aria-hidden="true">
                    {daySubmissions.slice(0, 3).map(item => <i className={`submission-marker ${item.evaluationStatus === 'Evaluated' ? 'is-evaluated' : item.evaluationStatus === 'Status unavailable' ? 'is-unavailable' : ''}`} key={item.id} />)}
                    {daySubmissions.length > 3 && <small>+{daySubmissions.length - 3}</small>}
                  </span>}
                </button>;
              })}
            </div>
            {!submissions.length && <EmptyState icon={CalendarDays} title="No submissions yet">Your submitted assignments will appear on their recorded submission dates.</EmptyState>}
          </>}
    </section>

    {!loading && !loadError && <SubmissionDetails submissions={submissions} selectedDate={selectedDate} role={role} />}
    {!loading && !loadError && selectedDate && selectedCount > 0 && <p className="submission-calendar-selection-note" role="status">Showing {selectedCount} submission{selectedCount === 1 ? '' : 's'} for {dateLabel(selectedDate)}.</p>}
  </>;
}
