
import { getStudentAssignmentStatuses } from '../services/submissionService';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  CalendarClock,
  ClipboardList,
  FileText,
  Plus,
  Save,
  Search,
  ShieldAlert,
  Trash2,
  XCircle
} from 'lucide-react';
import {
  Badge,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  SectionHeading,
  SelectField
} from '../components/Primitives';
import { useAuth } from '../context/AuthContext';
import {
  closeAssignment,
  createAssignment,
  getAssignment,
  listFacultyAssignments,
  listStudentAssignments,
  updateDraftAssignment
} from '../services/assignmentService';
import { listSubjectsForFaculty, listSubjectsForStudent } from '../services/subjectService';
import {
  FacultySubmissionsPanel,
  PrivatePdfButton,
  StudentSubmissionPanel
} from './SubmissionPanels';
import {
  privateStorageConfigured,
  privateStorageSetupMessage
} from '../services/privateStorageService';

function errorText(error) {
  if (import.meta.env.DEV && error?.code) {
    console.error('[AssignTrack] Assignment request failed', {
      code: error.code,
      message: error.message,
      indexUrl: error.message?.match(/https?:\/\/[^\s)]+/i)?.[0] || null
    });
  }

  if (error?.code === 'permission-denied') {
    return 'Your account is not authorized to access this assignment.';
  }

  if (error?.code === 'failed-precondition') {
    return `Firestore query failed: ${error.message}`;
  }

  return error?.message || 'Something went wrong. Please try again.';
}

const dateValue = value => {
  const date = value?.toDate ? value.toDate() : value ? new Date(value) : null;
  if (!date || !Number.isFinite(date.getTime())) return '';

  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
};

const deadlineDate = value => value?.toDate ? value.toDate() : new Date(value);
const attachmentSize = value => {
  const size = Number(value);
  if (!Number.isFinite(size) || size <= 0) return 'Size unavailable';
  return size < 1024 * 1024 ? `${Math.max(1, Math.ceil(size / 1024))} KB` : `${(size / (1024 * 1024)).toFixed(1)} MB`;
};

function AssignmentAttachmentRow({ metadata, assignmentId, onRemove, index = 0 }) {
  return <div className="assignment-attachment-row" key={`${metadata.path || metadata.name}-${index}`}>
    <span className="assignment-attachment-copy">
      <FileText size={16} aria-hidden="true" />
      <span><strong title={metadata.fileName || metadata.name}>{metadata.fileName || metadata.name}</strong><small>{attachmentSize(metadata.size)}</small></span>
    </span>
    {onRemove && <button className="button button-outline button-sm assignment-attachment-remove" type="button" onClick={onRemove}>Remove</button>}
    {metadata.path && assignmentId && <PrivatePdfButton metadata={metadata} label="Download PDF" access={{ type: 'assignment', assignmentId }} />}
  </div>;
}

export function deadlineLabel(value, now = new Date()) {
  const date = deadlineDate(value);

  if (!date || !Number.isFinite(date.getTime())) return 'Deadline unavailable';
  if (date < now) return 'Overdue';
  if (date.toDateString() === now.toDateString()) return 'Due today';

  return 'Upcoming';
}

const fmtDate = value => {
  const date = deadlineDate(value);

  return date && Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short'
      }).format(date)
    : 'Deadline unavailable';
};

const toneFor = label =>
  label === 'Overdue' ? 'rose' : label === 'Due today' ? 'amber' : 'green';

export function FacultyAssignmentsPage() {
  const { user } = useAuth();

  const [rows, setRows] = useState([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [sort, setSort] = useState('updated');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const reload = () => {
    setLoading(true);
    setError('');

    listFacultyAssignments(user.uid)
      .then(setRows)
      .catch(e => setError(errorText(e)))
      .finally(() => setLoading(false));
  };

  useEffect(reload, [user.uid]);

  const visible = useMemo(
    () =>
      rows
        .filter(
          item =>
            (status === 'all' || item.status === status) &&
            `${item.title} ${item.subjectName || ''} ${item.subjectCode || ''}`
              .toLowerCase()
              .includes(search.toLowerCase())
        )
        .sort((a, b) => {
          const first = deadlineDate(a.deadline)?.getTime() || 0;
          const second = deadlineDate(b.deadline)?.getTime() || 0;

          return sort === 'deadline' ? first - second : 0;
        }),
    [rows, status, search, sort]
  );

  return (
    <>
      <SectionHeading
        eyebrow="COURSEWORK"
        title="Assignment management"
        description="Create and organize coursework for active subjects in your department."
        action={
          <Link className="button button-primary" to="/faculty/assignments/new">
            <Plus size={16} /> Create assignment
          </Link>
        }
      />

      <div className="department-toolbar assignment-toolbar">
        <label className="search-box">
          <Search size={16} />
          <input
            aria-label="Search assignments"
            placeholder="Search title or subject…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </label>

        <select
          aria-label="Filter assignments by status"
          value={status}
          onChange={e => setStatus(e.target.value)}
        >
          <option value="all">All statuses</option>
          <option value="draft">Draft</option>
          <option value="published">Published</option>
          <option value="closed">Closed</option>
        </select>

        <select
          aria-label="Sort assignments"
          value={sort}
          onChange={e => setSort(e.target.value)}
        >
          <option value="updated">Recently updated</option>
          <option value="deadline">Deadline</option>
        </select>

        <span className="result-count">
          {visible.length} assignment{visible.length === 1 ? '' : 's'}
        </span>
      </div>

      <section className="panel assignments-panel full-panel">
        <div className="panel-heading">
          <div>
            <h2>Your assignments</h2>
            <p>Drafts and published work you created</p>
          </div>
        </div>

        {loading ? (
          <div className="assignment-skeletons">
            <span />
            <span />
            <span />
          </div>
        ) : error ? (
          <ErrorState onRetry={reload}>{error}</ErrorState>
        ) : visible.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title={rows.length ? 'No matching assignments' : 'No assignments yet'}
          >
            {rows.length
              ? 'Try another search or filter.'
              : 'Create a draft or publish your first assignment.'}
          </EmptyState>
        ) : (
          <div className="assignment-cards">
            {visible.map(item => (
              <AssignmentCard
                key={item.id}
                item={item}
                base="/faculty/assignments"
              />
            ))}
          </div>
        )}
      </section>
    </>
  );
}

function AssignmentCard({ item, base, submission }) {
  const label =
    submission?.status || (item.status === 'closed'
      ? 'Closed'
      : item.status === 'draft'
        ? 'Draft'
        : deadlineLabel(item.deadline));

  const tone =
    item.status === 'closed'
      ? 'blue'
      : item.status === 'draft'
        ? 'amber'
        : toneFor(label);

  return (
    <Link className="assignment-card" to={`${base}/${item.id}`}>
      <span className="course-icon">
        <BookOpen size={17} />
      </span>

      <span className="assignment-card-main">
        <strong>{item.title}</strong>
        <small>
          {item.subjectName || 'Subject'} · {item.academicYear} · Semester{' '}
          {item.semester}
        </small>
      </span>

      <span className="assignment-card-side">
        <Badge tone={tone}>
          {item.status === 'published'
            ? label
            : item.status[0].toUpperCase() + item.status.slice(1)}
        </Badge>

        <small>{fmtDate(item.deadline)}</small>

        {submission?.submission && (
          <small>{submission.submission.late ? 'Submitted late' : 'Submitted'}</small>
        )}
      </span>
    </Link>
  );
}

export function StudentAssignmentsPage() {
  const { user } = useAuth();

  const [rows, setRows] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [filter, setFilter] = useState('');
  const [search, setSearch] = useState('');
  const [timing, setTiming] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [submissions, setSubmissions] = useState({});

  const reload = () => {
    setLoading(true);
    setError('');

    Promise.all([
      listStudentAssignments(user),
      listSubjectsForStudent(user)
    ])
      .then(async ([assignments, availableSubjects]) => {
        const statuses = await getStudentAssignmentStatuses(user.uid, assignments);
        setRows(assignments);
        setSubjects(availableSubjects);
        setSubmissions(statuses);
      })
      .catch(e => setError(errorText(e)))
      .finally(() => setLoading(false));
  };

  useEffect(reload, [user.uid, user.departmentId, user.year, user.semester]);

  useEffect(() => {
    const refresh = () => reload();
    window.addEventListener('assigntrack:submission-updated', refresh);
    return () => window.removeEventListener('assigntrack:submission-updated', refresh);
  }, [user.uid, user.departmentId, user.year, user.semester]);

  const visible = useMemo(
    () =>
      rows.filter(
        row =>
          (!filter || row.subjectId === filter) &&
          (timing === 'all' ||
            (timing === 'overdue'
              ? deadlineLabel(row.deadline) === 'Overdue'
              : timing === 'today'
                ? deadlineLabel(row.deadline) === 'Due today'
                : deadlineLabel(row.deadline) === 'Upcoming')) &&
          `${row.title} ${row.subjectName || ''}`
            .toLowerCase()
            .includes(search.toLowerCase())
      ),
    [rows, filter, timing, search]
  );

  return (
    <>
      <SectionHeading
        eyebrow="YOUR COURSEWORK"
        title="My assignments"
        description="Published work for your current department, year, and semester."
      />

      <div className="department-toolbar assignment-toolbar">
        <label className="search-box">
          <Search size={16} />
          <input
            aria-label="Search assignments"
            placeholder="Search assignment or subject…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </label>

        <select
          aria-label="Filter by subject"
          value={filter}
          onChange={e => setFilter(e.target.value)}
        >
          <option value="">All subjects</option>
          {subjects.map(s => (
            <option key={s.id} value={s.id}>
              {s.subjectName}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by deadline status"
          value={timing}
          onChange={e => setTiming(e.target.value)}
        >
          <option value="all">All deadlines</option>
          <option value="upcoming">Upcoming</option>
          <option value="today">Due today</option>
          <option value="overdue">Overdue</option>
        </select>

        <span className="result-count">
          {visible.length} assignment{visible.length === 1 ? '' : 's'}
        </span>
      </div>

      <section className="panel assignments-panel full-panel">
        <div className="panel-heading">
          <div>
            <h2>Published assignments</h2>
            <p>
              {visible.length} assignment{visible.length === 1 ? '' : 's'}{' '}
              available
            </p>
          </div>
        </div>

        {loading ? (
          <div className="assignment-skeletons">
            <span />
            <span />
            <span />
          </div>
        ) : error ? (
          <ErrorState onRetry={reload}>{error}</ErrorState>
        ) : visible.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title={
              rows.length ? 'No matching assignments' : 'No assignments available'
            }
          >
            {rows.length
              ? 'Choose another filter to see more work.'
              : 'Published assignments for your current subjects will appear here.'}
          </EmptyState>
        ) : (
          <div className="assignment-cards">
            {visible.map(item => (
              <AssignmentCard
                key={item.id}
                item={item}
                base="/student/assignments"
                submission={submissions[item.id]}
              />
            ))}
          </div>
        )}
      </section>
    </>
  );
}

export function AssignmentFormPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();

  const editId = params.get('edit');
  const requestedSubject = params.get('subject');

  const [subjects, setSubjects] = useState([]);
  const [attachments, setAttachments] = useState([]);
  const [attachmentFiles, setAttachmentFiles] = useState([]);
  const [uploadProgress, setUploadProgress] = useState(0);

  const [form, setForm] = useState({
    title: '',
    description: '',
    questions: '',
    subjectId: requestedSubject || '',
    deadline: '',
    maxMarks: '100',
    rubric: [],
    allowResubmission: false,
    allowLateSubmissions: false
  });

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;

    Promise.all([
      listSubjectsForFaculty(user.uid, user.departmentId),
      editId ? getAssignment(editId) : Promise.resolve(null)
    ])
      .then(([available, assignment]) => {
        if (!alive) return;

        setSubjects(available);

        if (editId) {
          if (
            !assignment ||
            assignment.facultyId !== user.uid ||
            assignment.status !== 'draft'
          ) {
            throw new Error('Only your draft assignments can be edited.');
          }

          setAttachments(assignment.attachments || []);

          setForm({
            title: assignment.title,
            description: assignment.description || '',
            questions: assignment.questions || '',
            subjectId: assignment.subjectId,
            deadline: dateValue(assignment.deadline),
            maxMarks: String(assignment.maxMarks),
            rubric: Array.isArray(assignment.rubric) ? assignment.rubric : [],
            allowResubmission: assignment.allowResubmission === true,
            allowLateSubmissions: assignment.allowLateSubmissions === true
          });
        } else if (
          requestedSubject &&
          available.some(item => item.id === requestedSubject)
        ) {
          setForm(current => ({ ...current, subjectId: requestedSubject }));
        }
      })
      .catch(e => setError(errorText(e)))
      .finally(() => alive && setLoading(false));

    return () => {
      alive = false;
    };
  }, [user.uid, user.departmentId, editId, requestedSubject]);

  const selected = subjects.find(s => s.id === form.subjectId);

  const submit = async (event, status) => {
    event.preventDefault();

    setSaving(true);
    setError('');
    setUploadProgress(0);

    try {
      const payload = {
        ...form,
        attachments,
        attachmentFiles,
        onUploadProgress: setUploadProgress,
        subject: selected,
        status
      };

      if (editId) {
        await updateDraftAssignment(editId, payload);
      } else {
        await createAssignment({ ...payload, faculty: user });
      }

      navigate('/faculty/assignments');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="assignment-state">Loading active subjects…</div>;
  }

  return (
    <>
      <SectionHeading
        eyebrow="FACULTY WORKSPACE"
        title={editId ? 'Edit draft' : 'Create assignment'}
        description="Choose an active subject in your department. The assignment records your faculty account as its owner."
        action={
          <Link className="button button-outline" to="/faculty/assignments">
            <ArrowLeft size={15} /> Back to assignments
          </Link>
        }
      />

      {error && <ErrorState>{error}</ErrorState>}

      <form
        className="panel assignment-form assignment-editor"
        onSubmit={event => submit(event, 'published')}
      >
        <div className="assignment-editor-main">
          <div className="assignment-editor-heading">
            <span className="assignment-editor-icon">
              <ClipboardList size={19} />
            </span>
            <div>
              <strong>Assignment content</strong>
              <small>
                Provide clear instructions and task details for students.
              </small>
            </div>
          </div>

          <Field
            label="Assignment title"
            required
            minLength={3}
            maxLength={140}
            value={form.title}
            onChange={e => setForm({ ...form, title: e.target.value })}
            placeholder="e.g. Database normalization report"
          />

          <label className="field assignment-description">
            <span>Description and instructions</span>
            <textarea
              maxLength={10000}
              rows={6}
              value={form.description}
              onChange={e => setForm({ ...form, description: e.target.value })}
              placeholder="Explain the task, expected format, and evaluation criteria."
            />
            <small>
              Optional when questions or a document attachment is available.
            </small>
          </label>

          <label className="field assignment-description">
            <span>Questions or task details</span>
            <textarea
              maxLength={20000}
              rows={7}
              value={form.questions}
              onChange={e => setForm({ ...form, questions: e.target.value })}
              placeholder="Enter questions or detailed task requirements."
            />
          </label>

          <div className="attachment-config">
            <div className="attachment-config-icon">
              <FileText size={18} />
            </div>

            <div>
              <strong>Private PDF attachments</strong>
              <p>
                {privateStorageConfigured()
                  ? 'Attach up to five private PDFs to this assignment.'
                  : privateStorageSetupMessage() + ' You can select PDFs now. Selecting a file does not upload it until secure storage is ready.'}
              </p>
              <small>
                PDF only · maximum 10 MB per file · private storage paths only.
              </small>

              <div className="assignment-editor-attachments">
                {attachments.map((item, index) => <AssignmentAttachmentRow key={`${item.path}-${index}`} metadata={item} assignmentId={editId} index={index} onRemove={() => setAttachments(current => current.filter((_, i) => i !== index))} />)}
                {attachmentFiles.map((file, index) => <div className="assignment-selected-file" key={`${file.name}-${file.size}-${file.lastModified}`}>
                  <span className="assignment-attachment-copy"><FileText size={16} aria-hidden="true"/><span><strong title={file.name}>{file.name}</strong><small>Selected · {attachmentSize(file.size)}</small></span></span>
                  <button className="button button-outline button-sm assignment-attachment-remove" type="button" disabled={saving} onClick={() => setAttachmentFiles(current => current.filter((_, i) => i !== index))}>Remove</button>
                </div>)}
              </div>

              {saving && attachmentFiles.length > 0 && <div className="assignment-upload-progress" role="status">Uploading attachments: {uploadProgress}%<progress max="100" value={uploadProgress} aria-label={`Attachment upload progress ${uploadProgress}%`} /></div>}
            </div>

            <label className="button button-outline button-sm">
              <FileText size={14} /> Choose PDF
              <input
                type="file"
                multiple
                disabled={
                  saving ||
                  attachments.length + attachmentFiles.length >= 5
                }
                aria-label="Choose private PDF attachments"
                accept="application/pdf,.pdf"
                onChange={event => {
                  const selectedFiles = Array.from(event.target.files || []);

                  setAttachmentFiles(current => {
                    const seen = new Set([
                      ...attachments.map(item => `${item.fileName}:${item.size}`),
                      ...current.map(file => `${file.name}:${file.size}:${file.lastModified}`)
                    ]);
                    const unique = selectedFiles.filter(file => {
                      const key = `${file.name}:${file.size}:${file.lastModified}`;
                      if (seen.has(key) || attachments.some(item => item.fileName === file.name && Number(item.size) === file.size)) return false;
                      seen.add(key);
                      return true;
                    });
                    return [...current, ...unique].slice(0, Math.max(0, 5 - attachments.length));
                  });

                  event.target.value = '';
                }}
              />
            </label>
          </div>
        </div>

        <aside className="assignment-editor-side">
          <div className="assignment-editor-heading">
            <span className="assignment-editor-icon">
              <BookOpen size={18} />
            </span>
            <div>
              <strong>Assignment settings</strong>
              <small>Choose the subject and due date.</small>
            </div>
          </div>

          <SelectField
            label="Subject"
            required
            value={form.subjectId}
            onChange={e => setForm({ ...form, subjectId: e.target.value })}
          >
            <option value="">Select an active subject</option>
            {subjects.map(s => (
              <option key={s.id} value={s.id}>
                {s.subjectCode} · {s.subjectName} · {s.academicYear} / Semester{' '}
                {s.semester}
              </option>
            ))}
          </SelectField>

          <Field
            label="Submission deadline"
            type="datetime-local"
            required
            value={form.deadline}
            onChange={e => setForm({ ...form, deadline: e.target.value })}
          />

          <Field
            label="Maximum marks"
            type="number"
            min="1"
            max="10000"
            step="1"
            required
            value={form.rubric.length ? String(form.rubric.reduce((sum, criterion) => sum + Number(criterion.maxMarks || 0), 0)) : form.maxMarks}
            disabled={form.rubric.length > 0}
            onChange={e => setForm({ ...form, maxMarks: e.target.value })}
          />

          <section className="rubric-config" aria-labelledby="rubric-config-title">
            <div className="rubric-config-heading">
              <div>
                <strong id="rubric-config-title">Evaluation rubric</strong>
                <small>Optional · maximum 10 criteria. Rubric marks become the assignment maximum.</small>
              </div>
              <button className="button button-outline button-sm" type="button" disabled={saving || form.rubric.length >= 10} onClick={() => setForm(current => ({ ...current, rubric: [...current.rubric, { id: crypto.randomUUID(), name: '', description: '', maxMarks: 1 }] }))}>Add criterion</button>
            </div>
            {form.rubric.map((criterion, index) => <div className="rubric-config-row" key={criterion.id || index}>
              <label className="field"><span>Criterion name</span><input value={criterion.name} maxLength={100} disabled={saving} onChange={event => setForm(current => ({ ...current, rubric: current.rubric.map((item, i) => i === index ? { ...item, name: event.target.value } : item) }))} placeholder="e.g. Concept understanding" /></label>
              <label className="field"><span>Maximum marks</span><input type="number" min="0.01" max="10000" step="0.01" value={criterion.maxMarks} disabled={saving} onChange={event => setForm(current => ({ ...current, rubric: current.rubric.map((item, i) => i === index ? { ...item, maxMarks: event.target.value } : item) }))} /></label>
              <label className="field rubric-config-description"><span>Description (optional)</span><input value={criterion.description || ''} maxLength={1000} disabled={saving} onChange={event => setForm(current => ({ ...current, rubric: current.rubric.map((item, i) => i === index ? { ...item, description: event.target.value } : item) }))} /></label>
              <button className="button button-outline button-sm" type="button" aria-label={`Remove ${criterion.name || 'criterion'}`} disabled={saving} onClick={() => setForm(current => ({ ...current, rubric: current.rubric.filter((_, i) => i !== index) }))}>Remove</button>
            </div>)}
            {form.rubric.length > 0 && <small className="rubric-config-total">Total rubric maximum: {form.rubric.reduce((sum, criterion) => sum + (Number(criterion.maxMarks) || 0), 0)} marks</small>}
          </section>

          <label className="assignment-replace-choice">
            <input
              type="checkbox"
              checked={form.allowResubmission}
              onChange={event =>
                setForm({ ...form, allowResubmission: event.target.checked })
              }
            />
            Allow students to replace a submission before the deadline
          </label>

          <label className="assignment-replace-choice">
            <input
              type="checkbox"
              checked={form.allowLateSubmissions}
              onChange={event =>
                setForm({
                  ...form,
                  allowLateSubmissions: event.target.checked
                })
              }
            />
            Accept late submissions and mark them late
          </label>

          <div className="assignment-owner-note">
            <ShieldAlert size={15} />
            <span>
              Created under <strong>{user.name}</strong>. Only you can manage
              this assignment.
            </span>
          </div>

          {subjects.length === 0 && (
            <p className="muted-note">
              No active subjects are available in your registered department.
            </p>
          )}
        </aside>

        <div className="assignment-form-actions">
          <Link className="button button-outline" to="/faculty/assignments">
            Cancel
          </Link>

          <button
            className="button button-outline"
            type="button"
            disabled={saving || !selected}
            onClick={event => submit(event, 'draft')}
          >
            <Save size={15} /> Save draft
          </button>

          <button
            className="button button-primary"
            type="submit"
            disabled={saving || !selected}
          >
            {saving ? 'Saving…' : 'Publish assignment'}
          </button>
        </div>
      </form>
    </>
  );
}

export function AssignmentDetailsPage({ role }) {
  const { user } = useAuth();
  const { assignmentId } = useParams();
  const navigate = useNavigate();

  const [assignment, setAssignment] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [closing, setClosing] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [actionError, setActionError] = useState('');

  const load = () => {
    setLoading(true);
    setError('');

    getAssignment(assignmentId)
      .then(value => {
        if (!value) {
          throw new Error('This assignment could not be found.');
        }

        setAssignment(value);
      })
      .catch(e => setError(errorText(e)))
      .finally(() => setLoading(false));
  };

  useEffect(load, [assignmentId]);

  if (loading) {
    return <div className="assignment-state">Loading assignment…</div>;
  }

  if (error) {
    return (
      <>
        <SectionHeading eyebrow="ASSIGNMENT" title="Assignment unavailable" />
        <div className="inline-error" role="alert">
          {error}
        </div>
        <Link className="button button-outline" to={`/${role}/assignments`}>
          Back to assignments
        </Link>
      </>
    );
  }

  const isFaculty = role === 'faculty';
  const timing = deadlineLabel(assignment.deadline);

  const statusText =
    assignment.status === 'closed'
      ? 'Closed'
      : assignment.status === 'draft'
        ? 'Draft'
        : timing;

  // Temporary diagnostic: logs the values used by the close operation.
  const close = async () => {
    console.log('[AssignTrack] Close assignment diagnostics', {
      currentUserUid: user?.uid ?? null,
      assignmentId: assignment?.id ?? assignmentId,
      facultyId: assignment?.facultyId ?? null,
      assignmentDepartmentId: assignment?.departmentId ?? null,
      userDepartmentId: user?.departmentId ?? null,
      assignmentStatus: assignment?.status ?? null,
      userRole: role ?? null,
      authEmail: user?.email ?? null
    });

    setClosing(true);
    setActionError('');

    try {
      await closeAssignment(assignment.id);

      console.log('[AssignTrack] Close assignment update succeeded', {
        assignmentId: assignment.id
      });

      setAssignment(current => ({
        ...current,
        status: 'closed'
      }));

      setConfirmClose(false);
    } catch (e) {
      console.error('[AssignTrack] Close operation failed', {
        code: e?.code ?? null,
        message: e?.message ?? String(e),
        stack: e?.stack ?? null
      });

      setActionError(errorText(e));
      setConfirmClose(false);
    } finally {
      setClosing(false);
    }
  };

  return (
    <>
      <SectionHeading
        eyebrow={isFaculty ? 'FACULTY WORKSPACE' : 'YOUR COURSEWORK'}
        title={assignment.title}
        description={`${assignment.subjectName || 'Subject'} · ${assignment.academicYear} · Semester ${assignment.semester}`}
        action={
          <Link className="button button-outline" to={`/${role}/assignments`}>
            <ArrowLeft size={15} /> Back
          </Link>
        }
      />

      {actionError && (
        <div className="inline-error" role="alert">
          {actionError}
        </div>
      )}

      <article className="panel assignment-detail">
        <div className="assignment-detail-top">
          <Badge
            tone={
              assignment.status === 'closed'
                ? 'blue'
                : assignment.status === 'draft'
                  ? 'amber'
                  : toneFor(timing)
            }
          >
            {assignment.status === 'published'
              ? statusText
              : assignment.status[0].toUpperCase() +
                assignment.status.slice(1)}
          </Badge>

          <span>{assignment.maxMarks} marks</span>
        </div>

        <div className="assignment-detail-meta">
          <div>
            <CalendarClock size={17} />
            <span>
              <small>Submission deadline</small>
              <strong>{fmtDate(assignment.deadline)}</strong>
            </span>
          </div>

          <div>
            <BookOpen size={17} />
            <span>
              <small>Subject and term</small>
              <strong>
                {assignment.subjectName || 'Subject'} · {assignment.academicYear},
                Semester {assignment.semester}
              </strong>
            </span>
          </div>

          <div>
            <span className="faculty-initial">
              {(assignment.facultyName || 'F').slice(0, 1).toUpperCase()}
            </span>
            <span>
              <small>Faculty</small>
              <strong>{assignment.facultyName || 'Faculty member'}</strong>
            </span>
          </div>
        </div>

        {assignment.description && (
          <div className="assignment-instructions">
            <h2>Instructions</h2>
            <p>{assignment.description}</p>
          </div>
        )}

        {assignment.questions && (
          <div className="assignment-instructions">
            <h2>Questions and task details</h2>
            <p style={{ whiteSpace: 'pre-wrap' }}>{assignment.questions}</p>
          </div>
        )}

        {assignment.attachments?.length > 0 && (
          <div className="assignment-instructions">
            <h2>Attachments</h2>

            <div className="assignment-attachment-list">
              {assignment.attachments.map((attachment, index) => <AssignmentAttachmentRow key={`${attachment.path}-${index}`} metadata={attachment} assignmentId={assignment.id} index={index} />)}
            </div>
          </div>
        )}

        {isFaculty && assignment.facultyId === user.uid && (
          <div className="assignment-form-actions">
            {assignment.status === 'draft' && (
              <Link
                className="button button-outline"
                to={`/faculty/assignments/new?edit=${assignment.id}`}
              >
                Edit draft
              </Link>
            )}

            {assignment.status === 'published' && (
              <button
                className="button button-outline"
                disabled={closing}
                onClick={() => setConfirmClose(true)}
              >
                <XCircle size={15} /> Close assignment
              </button>
            )}
          </div>
        )}
      </article>

      {isFaculty && assignment.facultyId === user.uid && (
        <FacultySubmissionsPanel assignment={assignment} faculty={user} />
      )}

      {!isFaculty && assignment.status !== 'draft' && (
        <StudentSubmissionPanel assignment={assignment} student={user} />
      )}

      <ConfirmDialog
        open={confirmClose}
        title="Close this assignment?"
        confirmLabel="Close assignment"
        busy={closing}
        onCancel={() => setConfirmClose(false)}
        onConfirm={close}
      >
        Students will no longer see this assignment as open coursework. This
        action cannot be reversed from the current workspace.
      </ConfirmDialog>
    </>
  );
}
