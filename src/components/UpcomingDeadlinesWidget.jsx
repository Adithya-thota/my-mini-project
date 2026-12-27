import { Link } from 'react-router-dom';
import { ChevronRight, Clock3 } from 'lucide-react';
import { Badge } from './Primitives';
import { calendarDate, getRemainingTime } from '../services/calendarUtils';

const formatDate = value => {
  const date = calendarDate(value);
  return date
    ? new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' }).format(date)
    : 'Date unavailable';
};

const tone = status => status === 'Overdue' ? 'rose' : status === 'Due Today' ? 'amber' : 'green';

function DeadlineRows({ items, limit, role }) {
  return <ul className="calendar-deadline-list">
    {items.slice(0, limit).map(item => <li key={item.id}>
      <div className="calendar-deadline-copy">
        <strong><Link to={`/${role}/assignments/${item.id}`}>{item.title}</Link></strong>
        <small>{item.subjectName || 'Subject'} · {formatDate(item.deadline)}</small>
        <small className="calendar-remaining"><Clock3 size={12} /> {getRemainingTime(item.deadline)}</small>
      </div>
      <Badge tone={tone(item.calendarStatus)}>{item.calendarStatus}</Badge>
    </li>)}
  </ul>;
}

export default function UpcomingDeadlinesWidget({ items, role = 'student', limit = 4, calendarHref = '/student/calendar' }) {
  const next = items
    .filter(item => item.calendarStatus === 'Upcoming' || item.calendarStatus === 'Due Today')
    .sort((a, b) => (calendarDate(a.deadline)?.getTime() || 0) - (calendarDate(b.deadline)?.getTime() || 0));
  const overdue = items
    .filter(item => item.calendarStatus === 'Overdue')
    .sort((a, b) => (calendarDate(a.deadline)?.getTime() || 0) - (calendarDate(b.deadline)?.getTime() || 0));

  return <section className="panel assignments-panel calendar-upcoming-widget">
    <div className="panel-heading">
      <div><h2>Upcoming deadlines</h2><p>Next assignments and overdue work</p></div>
      <Link to={calendarHref}>Open calendar <ChevronRight size={14} /></Link>
    </div>
    {next.length
      ? <DeadlineRows items={next} limit={limit} role={role} />
      : <p className="calendar-list-empty">No upcoming assignments right now.</p>}
    {overdue.length > 0 && <div className="calendar-overdue-block">
      <h3>Overdue</h3>
      <DeadlineRows items={overdue} limit={overdue.length} role={role} />
    </div>}
  </section>;
}
