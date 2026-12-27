import { useEffect, useMemo, useState } from 'react';
import { CheckSquare, ChevronLeft, ChevronRight, ClipboardList, Search, Send } from 'lucide-react';
import { Badge, EmptyState, ErrorState, SectionHeading } from '../components/Primitives';
import { ConfirmDialog } from '../components/Primitives';
import { useAuth } from '../context/AuthContext';
import { SubmissionEvaluationCard } from './SubmissionPanels';
import { listFacultyAssignments } from '../services/assignmentService';
import { getFacultyEvaluation, bulkReleaseEvaluations } from '../services/evaluationService';
import { listAssignmentSubmissions } from '../services/submissionService';
import { validateEvaluationForRelease } from '../services/evaluationRelease';
import { filterFacultySubmissionRows, getFacultyEvaluationState } from '../services/facultySubmissionModel';

const pageSize = 25;
const dateValue = value => value?.toDate ? value.toDate() : value ? new Date(value) : null;
const dateLabel = value => {
  const date = dateValue(value);
  return date && Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
    : 'Date unavailable';
};
function isBulkReleaseEligible(assignment, evaluation) {
  if (!evaluation || evaluation.released === true) return false;
  try { validateEvaluationForRelease(assignment, evaluation); return true; }
  catch { return false; }
}

export default function FacultySubmissionsPage() {
  const { user } = useAuth();
  const [assignments, setAssignments] = useState([]);
  const [assignmentId, setAssignmentId] = useState('');
  const [rows, setRows] = useState([]);
  const [assignmentsLoading, setAssignmentsLoading] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('date-desc');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState(() => new Set());
  const [expandedStudent, setExpandedStudent] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [summary, setSummary] = useState(null);

  const assignment = assignments.find(item => item.id === assignmentId) || null;

  useEffect(() => {
    let cancelled = false;
    setAssignmentsLoading(true);
    listFacultyAssignments(user.uid)
      .then(items => {
        if (!cancelled) {
          const authorized = items.filter(item => item.facultyId === user.uid && (!user.departmentId || item.departmentId === user.departmentId));
          setAssignments(authorized);
          setAssignmentId(current => current && authorized.some(item => item.id === current) ? current : authorized[0]?.id || '');
        }
      })
      .catch(issue => { if (!cancelled) setError(issue?.message || 'Could not load your assignments.'); })
      .finally(() => { if (!cancelled) setAssignmentsLoading(false); });
    return () => { cancelled = true; };
  }, [user.uid, user.departmentId]);

  useEffect(() => {
    let cancelled = false;
    setRows([]);
    setSelected(new Set());
    setExpandedStudent('');
    setSummary(null);
    if (!assignment) { setLoading(false); return () => { cancelled = true; }; }
    setLoading(true);
    setError('');
    const load = async () => {
      try {
        const submissions = await listAssignmentSubmissions(assignment.id, user.uid, assignment.departmentId);
        const result = [];
        for (let index = 0; index < submissions.length; index += 10) {
          const batch = submissions.slice(index, index + 10);
          const evaluations = await Promise.all(batch.map(item => getFacultyEvaluation(assignment.id, item.studentUid, user.uid)));
          result.push(...batch.map((submission, itemIndex) => ({ submission, evaluation: evaluations[itemIndex] })));
        }
        if (!cancelled) setRows(result);
      } catch (issue) {
        if (!cancelled) setError(issue?.message || 'Could not load assignment submissions.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [assignmentId, assignment?.id, user.uid, user.departmentId]);

  useEffect(() => { setPage(0); }, [search, filter, sort, assignmentId]);

  const { filtered: filteredRows, visible: visibleRows, page: visiblePage, pageCount } = useMemo(
    () => filterFacultySubmissionRows(rows, { search, status: filter, sort, page, pageSize }),
    [rows, search, filter, sort, page]
  );
  const eligibleVisible = visibleRows.filter(row => isBulkReleaseEligible(assignment, row.evaluation));
  const allVisibleSelected = eligibleVisible.length > 0 && eligibleVisible.every(row => selected.has(row.submission.studentUid));
  const selectedRows = rows.filter(row => selected.has(row.submission.studentUid));

  const toggleOne = studentUid => setSelected(current => {
    const next = new Set(current);
    if (next.has(studentUid)) next.delete(studentUid); else next.add(studentUid);
    return next;
  });
  const toggleVisible = () => setSelected(current => {
    const next = new Set(current);
    if (allVisibleSelected) eligibleVisible.forEach(row => next.delete(row.submission.studentUid));
    else eligibleVisible.forEach(row => next.add(row.submission.studentUid));
    return next;
  });

  const releaseSelected = async () => {
    if (!assignment || !selectedRows.length || releasing) return;
    setReleasing(true);
    setError('');
    try {
      const result = await bulkReleaseEvaluations({ assignment, faculty: user, studentUids: selectedRows.map(row => row.submission.studentUid) });
      const successIds = new Set(result.successes.map(item => item.studentUid));
      setRows(current => current.map(row => successIds.has(row.submission.studentUid)
        ? { ...row, evaluation: { ...row.evaluation, released: true } }
        : row));
      setSelected(current => new Set([...current].filter(uid => !successIds.has(uid))));
      setSummary(result);
    } catch (issue) {
      setError(issue?.message || 'Could not release the selected evaluations.');
    } finally {
      setConfirmOpen(false);
      setReleasing(false);
    }
  };

  return <>
    <SectionHeading eyebrow="FACULTY WORKSPACE" title="Submission management" description="Review submissions and release completed evaluations by assignment." />
    {assignmentsLoading ? <div className="load-skeletons" aria-label="Loading assignments"><span/><span/><span/></div> : !assignments.length ? <EmptyState icon={ClipboardList} title="No assignments available">Assignments you own will appear here.</EmptyState> : <>
      <section className="panel faculty-submission-management">
        <div className="faculty-submission-toolbar">
          <label className="field faculty-assignment-select"><span>Assignment</span><select value={assignmentId} onChange={event => setAssignmentId(event.target.value)}>{assignments.map(item => <option key={item.id} value={item.id}>{item.title} · {item.subjectName}</option>)}</select></label>
          <label className="search-box faculty-submission-search"><Search size={16}/><input aria-label="Search students on this assignment" placeholder="Search student or registration number…" value={search} onChange={event => setSearch(event.target.value)}/></label>
          <label className="field faculty-submission-filter"><span>Evaluation status</span><select value={filter} onChange={event => setFilter(event.target.value)}><option value="all">All statuses</option><option value="pending">Pending</option><option value="draft">Draft</option><option value="released">Released</option></select></label>
          <label className="field faculty-submission-sort"><span>Sort by</span><select value={sort} onChange={event => setSort(event.target.value)}><option value="date-desc">Submission date · newest</option><option value="date-asc">Submission date · oldest</option><option value="name-asc">Student name · A–Z</option><option value="name-desc">Student name · Z–A</option></select></label>
        </div>
        {assignment && <div className="faculty-submission-summary"><span>{assignment.status === 'draft' ? 'Draft assignment' : assignment.status === 'closed' ? 'Closed assignment' : 'Published assignment'}</span><span>{rows.length} submission{rows.length === 1 ? '' : 's'}</span><span>{selected.size} selected</span><button className="button button-primary button-sm" type="button" disabled={!selectedRows.length || releasing} onClick={() => setConfirmOpen(true)}><Send size={14}/> Release selected</button></div>}
      </section>
      {summary && <div className={`bulk-release-summary${summary.failures.length ? ' has-failures' : ''}`} role="status">
        <strong>Released {summary.successes.length} of {summary.successes.length + summary.failures.length} selected evaluation{summary.successes.length + summary.failures.length === 1 ? '' : 's'}.</strong>
        {summary.failures.length > 0 && <ul>{summary.failures.map(item => <li key={`${item.studentUid}-${item.error}`}>{rows.find(row => row.submission.studentUid === item.studentUid)?.submission.studentName || item.studentUid}: {item.error}</li>)}</ul>}
      </div>}
      {error && <ErrorState>{error}</ErrorState>}
      {loading ? <div className="load-skeletons" aria-label="Loading submissions"><span/><span/><span/></div> : !error && !filteredRows.length ? <EmptyState icon={ClipboardList} title={rows.length ? 'No matching submissions' : 'No submissions yet'}>{rows.length ? 'Try another search or status filter.' : 'Submitted work will appear here after students upload a PDF.'}</EmptyState> : !error && <section className="panel faculty-submission-table-panel">
        <div className="faculty-table-wrap"><table className="faculty-submission-table"><thead><tr><th><input type="checkbox" aria-label="Select all eligible evaluations on this page" checked={allVisibleSelected} disabled={!eligibleVisible.length || releasing} onChange={toggleVisible}/></th><th>Student</th><th>Submitted</th><th>Submission</th><th>Evaluation</th><th>Marks</th><th>Action</th></tr></thead><tbody>{visibleRows.map(row => {
          const submission = row.submission;
          const state = getFacultyEvaluationState(row.evaluation);
          const eligible = isBulkReleaseEligible(assignment, row.evaluation);
          return <tr key={submission.studentUid}>
            <td><input type="checkbox" aria-label={`Select ${submission.studentName || 'student'} for release`} checked={selected.has(submission.studentUid)} disabled={!eligible || releasing} onChange={() => toggleOne(submission.studentUid)}/></td>
            <td><strong>{submission.studentName || 'Student'}</strong><small>{submission.studentRollNumber || 'Registration number unavailable'}</small></td>
            <td>{dateLabel(submission.submittedAt)}</td>
            <td><Badge tone={submission.late ? 'rose' : 'green'}>{submission.late ? 'Late' : 'Submitted'}</Badge></td>
            <td><Badge tone={state === 'Released' ? 'green' : state === 'Draft' ? 'amber' : 'blue'}>{state}</Badge></td>
            <td>{row.evaluation?.released === true && Number.isFinite(row.evaluation.marks) ? `${row.evaluation.marks} / ${assignment.maxMarks}` : '—'}</td>
            <td><button className="button button-outline button-sm" type="button" aria-expanded={expandedStudent === submission.studentUid} onClick={() => setExpandedStudent(current => current === submission.studentUid ? '' : submission.studentUid)}>{expandedStudent === submission.studentUid ? 'Close' : state === 'Pending' ? 'Evaluate' : 'Open evaluation'}</button></td>
          </tr>;
        })}</tbody></table></div>
        {expandedStudent && visibleRows.some(row => row.submission.studentUid === expandedStudent) && <div className="faculty-inline-evaluation"><SubmissionEvaluationCard assignment={assignment} faculty={user} submission={visibleRows.find(row => row.submission.studentUid === expandedStudent).submission}/></div>}
        <div className="faculty-submission-pagination"><span>Showing {filteredRows.length ? visiblePage * pageSize + 1 : 0}–{Math.min((visiblePage + 1) * pageSize, filteredRows.length)} of {filteredRows.length} filtered submissions</span><div><button className="button button-outline button-sm" type="button" disabled={visiblePage === 0} onClick={() => setPage(value => Math.max(0, value - 1))}><ChevronLeft size={14}/> Previous</button><span>Page {visiblePage + 1} of {pageCount}</span><button className="button button-outline button-sm" type="button" disabled={visiblePage + 1 >= pageCount} onClick={() => setPage(value => Math.min(pageCount - 1, value + 1))}>Next <ChevronRight size={14}/></button></div></div>
      </section>}
    </>}
    <ConfirmDialog open={confirmOpen} title={`Release ${selectedRows.length} evaluation${selectedRows.length === 1 ? '' : 's'}?`} confirmLabel={`Release ${selectedRows.length} results`} busy={releasing} onCancel={() => setConfirmOpen(false)} onConfirm={releaseSelected}>
      <span>These {selectedRows.length} completed evaluations will become visible to the selected students and each will receive its normal first-release notification. Students: {selectedRows.map(row => `${row.submission.studentName || 'Student'}${row.submission.studentRollNumber ? ` (${row.submission.studentRollNumber})` : ''}`).join(' · ')}</span>
    </ConfirmDialog>
  </>;
}
