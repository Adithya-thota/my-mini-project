import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileClock, Search } from 'lucide-react';
import { Badge, EmptyState, ErrorState, SectionHeading } from '../components/Primitives';
import { useAuth } from '../context/AuthContext';
import { getAssignment } from '../services/assignmentService';
import { getStudentEvaluation, listStudentSubmissions } from '../services/submissionService';
import { EvaluationRubricResult, PrivatePdfButton } from './SubmissionPanels';

const dateText = value => {
  const date = value?.toDate ? value.toDate() : value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date.toLocaleString() : 'Date unavailable';
};

export default function StudentHistoryPage() {
  const { user } = useAuth();
  const [rows, setRows] = useState([]);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = async () => {
    setLoading(true); setError('');
    try {
      const submissions = await listStudentSubmissions(user.uid);
      const details = await Promise.all(submissions.map(async submission => {
        const [assignment, evaluation] = await Promise.allSettled([
          getAssignment(submission.assignmentId),
          getStudentEvaluation(submission.assignmentId, user.uid)
        ]);
        return {
          ...submission,
          assignment: assignment.status === 'fulfilled' ? assignment.value : null,
          evaluation: evaluation.status === 'fulfilled' ? evaluation.value : null,
          evaluationUnavailable: evaluation.status === 'rejected'
        };
      }));
      setRows(details);
    } catch (issue) {
      setError(issue?.message || 'Could not load submission history.');
    } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [user.uid]);
  const status = row => row.evaluationUnavailable ? 'Status unavailable' : row.evaluation ? 'Evaluated' : row.late ? 'Late' : 'Submitted';
  const visible = useMemo(() => rows.filter(row =>
    (filter === 'all' || status(row) === filter) &&
    [row.assignment?.title, row.assignment?.subjectName, row.originalFileName, row.assignmentId].join(' ').toLowerCase().includes(search.toLowerCase())
  ), [rows, filter, search]);
  return <>
    <SectionHeading eyebrow="YOUR COURSEWORK" title="Submission history" description="Review your latest submitted files and released marks." action={<Link className="button button-outline" to="/student/assignments">Assignments</Link>}/>
    <div className="department-toolbar assignment-toolbar">
      <label className="search-box"><Search size={16}/><input aria-label="Search submissions" placeholder="Search submissions…" value={search} onChange={event => setSearch(event.target.value)}/></label>
      <select aria-label="Filter submission status" value={filter} onChange={event => setFilter(event.target.value)}>
        <option value="all">All statuses</option>{['Submitted', 'Late', 'Evaluated', 'Status unavailable'].map(value => <option key={value}>{value}</option>)}
      </select><span className="result-count">{visible.length} submissions</span>
    </div>
    <section className="panel submission-panel">
      <div className="panel-heading"><div><h2>Submitted work</h2><p>Each record shows the latest file for an assignment.</p></div></div>
      {loading ? <div className="loading-state">Loading submission history…</div> : error ? <ErrorState onRetry={load}>{error}</ErrorState> : !visible.length ?
        <EmptyState icon={FileClock} title={rows.length ? 'No matching submissions' : 'No submissions yet'}>{rows.length ? 'Try another search or filter.' : 'Your submitted assignments will appear here.'}</EmptyState> :
        <div className="submission-review-list">{visible.map(row => <article className="submission-review-card" key={row.id}>
          <div className="submission-review-header"><span><strong>{row.assignment?.title || 'Assignment ' + row.assignmentId}</strong><small>{row.assignment?.subjectName || 'Subject unavailable'} · {dateText(row.submittedAt)}</small></span><Badge tone={row.evaluation ? 'green' : row.late ? 'rose' : 'amber'}>{status(row)}</Badge></div>
          <div className="submission-review-file"><span>{row.originalFileName}</span><PrivatePdfButton metadata={{ path: row.filePath, fileName: row.originalFileName }} access={{ type: 'submission', assignmentId: row.assignmentId }}/></div>
          {row.evaluation && <div className="released-evaluation"><strong>Marks: {row.evaluation.marks}{row.assignment ? ' / ' + row.assignment.maxMarks : ''}</strong>{row.evaluation.feedback && <p>{row.evaluation.feedback}</p>}<EvaluationRubricResult assignment={row.assignment} evaluation={row.evaluation}/></div>}
          {row.assignment && <Link className="row-edit" to={'/student/assignments/' + row.assignmentId}>View assignment</Link>}
        </article>)}</div>}
    </section>
  </>;
}
