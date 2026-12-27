
import { useEffect, useRef, useState } from 'react';

import {
  Download,
  FileCheck2,
  FileText,
  LoaderCircle,
  Eye,
  Send,
  ShieldAlert
} from 'lucide-react';

import { EmptyState, ErrorState } from '../components/Primitives';

import {
  downloadPrivatePdf,
  getPrivatePdfPreviewUrl,
  getStudentEvaluationStatuses,
  privateStorageConfigured,
  privateStorageSetupMessage
} from '../services/privateStorageService';

import {
  getFacultyEvaluation,
  saveEvaluation
} from '../services/evaluationService';
import { calculateRubricResult } from '../services/rubricEvaluation';

import {
  getStudentEvaluation,
  getStudentSubmission,
  listAssignmentSubmissions,
  submitPdf
} from '../services/submissionService';

const dateTime = value => {
  const date = value?.toDate
    ? value.toDate()
    : value
      ? new Date(value)
      : null;

  return date && Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short'
      }).format(date)
    : 'Not available';
};

// --------------------------------------------------
// Private PDF download button
// --------------------------------------------------

export function PrivatePdfButton({
  metadata,
  label = 'Download PDF',
  access = {}
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);

  const openPreview = async () => {
    setPreviewLoading(true);
    setError('');

    try {
      setPreviewUrl(await getPrivatePdfPreviewUrl(metadata.path, access));
    } catch (issue) {
      setError(issue?.message || 'Could not preview this private file.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const download = async () => {
    setBusy(true);
    setError('');

    try {
      await downloadPrivatePdf(
        metadata.path,
        metadata.fileName,
        access
      );
    } catch (issue) {
      setError(
        issue?.message ||
        'Could not download this private file.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="private-pdf-control">
      <div className="private-pdf-actions">
        <button
          className="button button-outline button-sm"
          type="button"
          title={!privateStorageConfigured() ? privateStorageSetupMessage() : undefined}
          disabled={previewLoading || !privateStorageConfigured()}
          onClick={openPreview}
        >
          <Eye size={14} />
          {previewLoading ? 'Loading…' : 'View PDF'}
        </button>
      <button
        className="button button-outline button-sm"
        type="button"
        title={
          !privateStorageConfigured()
            ? privateStorageSetupMessage()
            : undefined
        }
        disabled={busy || !privateStorageConfigured()}
        onClick={download}
      >
        <Download size={14} />
        {busy ? 'Preparing…' : label}
      </button>
      </div>

      {previewLoading && <p className="submission-preview-status" role="status">Loading PDF preview…</p>}
      {previewUrl && (
        <div className="submission-pdf-preview">
          <div className="submission-pdf-preview-heading">
            <strong>{metadata.fileName || 'PDF preview'}</strong>
            <button className="button button-outline button-sm" type="button" onClick={() => setPreviewUrl('')}>
              Close Preview
            </button>
          </div>
          <iframe title={`PDF preview: ${metadata.fileName || 'document'}`} src={previewUrl} />
        </div>
      )}

      {!privateStorageConfigured() && (
        <small className="submission-storage-note">
          Private storage setup is incomplete.
        </small>
      )}

      {error && (
        <p className="submission-inline-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function EvaluationRubricResult({ assignment, evaluation }) {
  if (!evaluation || !Array.isArray(assignment?.rubric) || !assignment.rubric.length) return null;
  const result = calculateRubricResult(assignment.rubric, evaluation.rubricScores || []);
  return <div className="rubric-result">
    <div className="rubric-result-total"><strong>{result.marks} / {result.maxMarks}</strong><span>{result.percentage.toFixed(1)}%</span></div>
    <div className="rubric-result-list">{assignment.rubric.map(criterion => {
      const score = result.rubricScores.find(item => item.criterionId === criterion.id);
      return <article key={criterion.id}><div><strong>{criterion.name}</strong><span>{score?.marks ?? '—'} / {criterion.maxMarks}</span></div>
        {criterion.description && <small>{criterion.description}</small>}
        {score?.feedback && <p>{score.feedback}</p>}
      </article>;
    })}</div>
  </div>;
}

// --------------------------------------------------
// Student submission panel
// --------------------------------------------------

export function StudentSubmissionPanel({
  assignment,
  student
}) {
  const [submission, setSubmission] = useState(null);
  const [evaluation, setEvaluation] = useState(null);
  const [evaluated, setEvaluated] = useState(false);

  const formRef = useRef(null);

  const [file, setFile] = useState(null);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = () => {
    setLoading(true);
    setError('');

    Promise.all([
      getStudentSubmission(assignment.id, student.uid),
      getStudentEvaluation(assignment.id, student.uid),
      getStudentEvaluationStatuses([assignment.id])
    ])
      .then(([currentSubmission, currentEvaluation, evaluationStatuses]) => {
        setSubmission(currentSubmission);
        setEvaluation(currentEvaluation);
        setEvaluated(evaluationStatuses[assignment.id] === true);
      })
      .catch(issue => {
        setError(
          issue?.message ||
          'Could not load your submission details.'
        );
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [assignment.id, student.uid]);

  const submit = async event => {
    event.preventDefault();

    if (!file) {
      setError('Choose a PDF file first.');
      return;
    }

    setBusy(true);
    setProgress(0);
    setError('');

    try {
      const result = await submitPdf({
        assignment,
        student,
        file,
        onProgress: setProgress
      });

      setSubmission(result);
      window.dispatchEvent(new Event('assigntrack:submission-updated'));
      setFile(null);
      formRef.current?.reset();
    } catch (issue) {
      setError(
        issue?.message ||
        'Could not submit the PDF.'
      );
    } finally {
      setBusy(false);
    }
  };

  const deadline = assignment.deadline?.toDate
    ? assignment.deadline.toDate()
    : new Date(assignment.deadline);

  const pastDeadline =
    !Number.isFinite(deadline.getTime()) ||
    deadline <= new Date();

  const deadlinePassed =
    pastDeadline &&
    assignment.allowLateSubmissions !== true;

  const replacementBlocked = Boolean(
    submission &&
    (
      evaluated ||
      assignment.allowResubmission !== true ||
      pastDeadline
    )
  );

  if (loading) {
    return (
      <section className="panel submission-panel">
        <div className="submission-loading">
          <LoaderCircle size={17} className="spin" />
          Loading submission status…
        </div>
      </section>
    );
  }

  return (
    <section className="panel submission-panel">
      <div className="panel-heading">
        <div>
          <h2>My submission</h2>
          <p>Submit one PDF before the assignment deadline.</p>
        </div>

        <FileText size={18} className="panel-muted-icon" />
      </div>

      {error && (
        <ErrorState onRetry={load}>
          {error}
        </ErrorState>
      )}

      {submission ? (
        <div className="submission-record">
          <div className="submission-record-copy">
            <FileCheck2 size={19} />

            <span>
              <strong>{submission.originalFileName}</strong>

              <small>
                Submitted {dateTime(submission.submittedAt)}
                {' · '}
                {Math.ceil(submission.fileSize / 1024)} KB
                {' · '}
                {submission.late ? 'Late' : 'On time'}
              </small>
            </span>
          </div>

          <PrivatePdfButton
            metadata={{
              path: submission.filePath,
              fileName: submission.originalFileName
            }}
            label="Download PDF"
            access={{
              type: 'submission',
              assignmentId: assignment.id
            }}
          />
        </div>
      ) : (
        <div className="submission-empty">
          <strong>No submission yet</strong>
          <span>
            Your work will appear here after a successful upload.
          </span>
        </div>
      )}

      {!privateStorageConfigured() && (
        <div className="submission-unavailable">
          <ShieldAlert size={17} />

          <div>
            <strong>Secure upload is not ready</strong>
            <p>
              You can choose a PDF now. Submission will be
              available when private storage is ready.
            </p>
          </div>
        </div>
      )}

      {submission &&
        evaluated && (
          <p className="muted-note" role="status">
            This submission has already been evaluated and can no longer be replaced.
          </p>
        )}

      {submission &&
        !evaluated &&
        assignment.allowResubmission !== true && (
          <p className="muted-note">
            This assignment does not allow submission replacement.
          </p>
        )}

      {submission &&
        !evaluated &&
        assignment.allowResubmission === true &&
        pastDeadline && (
          <p className="muted-note">
            The replacement deadline has passed.
          </p>
        )}

      {!evaluated && <form
        className="submission-upload-form"
        ref={formRef}
        onSubmit={submit}
      >
        <label className="field">
          <span>PDF file</span>

          <input
            type="file"
            accept="application/pdf,.pdf"
            disabled={
              busy ||
              assignment.status !== 'published' ||
              deadlinePassed ||
              replacementBlocked
            }
            onChange={event =>
              setFile(event.target.files?.[0] || null)
            }
          />

          <small>PDF only · maximum 10 MB</small>
        </label>

        <button
          className="button button-primary"
          type="submit"
          disabled={
            !privateStorageConfigured() ||
            !file ||
            busy ||
            assignment.status !== 'published' ||
            deadlinePassed ||
            replacementBlocked
          }
        >
          <Send size={15} />

          {busy
            ? `Uploading ${progress}%`
            : submission
              ? 'Replace submission'
              : 'Submit PDF'}
        </button>
      </form>}

      {busy && (
        <progress
          className="submission-progress"
          max="100"
          value={progress}
          aria-label={`Upload progress ${progress}%`}
        />
      )}

      {assignment.status === 'published' &&
        deadline <= new Date() &&
        assignment.allowLateSubmissions === true && (
          <p className="muted-note">
            Late submissions are accepted and marked late.
          </p>
        )}

      {assignment.status === 'published' &&
        deadlinePassed && (
          <p className="muted-note">
            The deadline has passed. Late submissions are not enabled.
          </p>
        )}

      {evaluation?.released === true && (
        <section className="released-evaluation">
          <div className="released-evaluation-heading">
            <FileCheck2 size={18} />

            <div>
              <strong>Evaluation released</strong>
              <small>
                Released {dateTime(evaluation.releasedAt)}
              </small>
            </div>

            <b>
              {evaluation.marks} / {assignment.maxMarks}
            </b>
          </div>

          {evaluation.feedback && (
            <p>{evaluation.feedback}</p>
          )}
          <EvaluationRubricResult assignment={assignment} evaluation={evaluation} />
        </section>
      )}
    </section>
  );
}

// --------------------------------------------------
// Faculty evaluation card
// --------------------------------------------------

export function SubmissionEvaluationCard({
  assignment,
  faculty,
  submission
}) {
  const [evaluation, setEvaluation] = useState(null);

  const [marks, setMarks] = useState('');
  const [feedback, setFeedback] = useState('');
  const [rubricScores, setRubricScores] = useState({});

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [attempt, setAttempt] = useState(0);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [isReevaluating, setIsReevaluating] = useState(false);

  // Prevent two save operations from starting at the same time.
  const savingRef = useRef(false);

  useEffect(() => {
    let active = true;

    setLoading(true);
    setLoadError('');
    setError('');
    setNotice('');

    getFacultyEvaluation(
      assignment.id,
      submission.studentUid,
      faculty.uid
    )
      .then(value => {
        if (!active) return;

        setEvaluation(value);
        setMarks(value ? String(value.marks) : '');
        setFeedback(value?.feedback || '');
        setRubricScores(Object.fromEntries((assignment.rubric || []).map(criterion => {
          const score = value?.rubricScores?.find(item => item.criterionId === criterion.id);
          return [criterion.id, { marks: score?.marks ?? '', feedback: score?.feedback || '' }];
        })));
        setIsReevaluating(false);
      })
      .catch(issue => {
        if (!active) return;

        setLoadError(
          issue?.message ||
          'Could not load evaluation.'
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [
    assignment.id,
    submission.studentUid,
    faculty.uid,
    attempt
  ]);

  const save = async release => {
    if (savingRef.current) return;

    savingRef.current = true;
    setBusy(true);
    setError('');
    setNotice('');

    try {
      const result = await saveEvaluation({
        assignment,
        submission,
        faculty,
        marks,
        feedback,
        release,
        rubricScores
      });

      setEvaluation(result);

      setMarks(String(result.marks));
      setFeedback(result.feedback || '');
      setRubricScores(Object.fromEntries((assignment.rubric || []).map(criterion => {
        const score = result.rubricScores?.find(item => item.criterionId === criterion.id);
        return [criterion.id, { marks: score?.marks ?? '', feedback: score?.feedback || '' }];
      })));

      if (release) {
        setIsReevaluating(false);
        setNotice(
          'Evaluation successfully released to the student.'
        );
      } else {
        setNotice('Evaluation draft saved.');
      }
    } catch (issue) {
      setError(
        issue?.message ||
        'Could not save evaluation.'
      );
    } finally {
      savingRef.current = false;
      setBusy(false);
    }
  };

  const beginReevaluation = () => {
    setMarks(String(evaluation.marks));
    setFeedback(evaluation.feedback || '');
    setRubricScores(Object.fromEntries((assignment.rubric || []).map(criterion => {
      const score = evaluation.rubricScores?.find(item => item.criterionId === criterion.id);
      return [criterion.id, { marks: score?.marks ?? '', feedback: score?.feedback || '' }];
    })));

    setError('');
    setNotice('');
    setIsReevaluating(true);
  };

  const cancelReevaluation = () => {
    setMarks(String(evaluation.marks));
    setFeedback(evaluation.feedback || '');
    setRubricScores(Object.fromEntries((assignment.rubric || []).map(criterion => {
      const score = evaluation.rubricScores?.find(item => item.criterionId === criterion.id);
      return [criterion.id, { marks: score?.marks ?? '', feedback: score?.feedback || '' }];
    })));

    setError('');
    setNotice('');
    setIsReevaluating(false);
  };

  const released = evaluation?.released === true;

  return (
    <article className="submission-review-card">
      <div className="submission-review-header">
        <span className="submission-avatar">
          {(submission.studentName || 'S')
            .trim()
            .slice(0, 1)
            .toUpperCase()}
        </span>

        <span>
          <strong>
            {submission.studentName || 'Student'}
          </strong>

          <small>
            {submission.studentRollNumber || submission.studentUid}
            {' · '}
            Submitted {dateTime(submission.submittedAt)}
            {submission.late ? ' · Late' : ''}
          </small>
        </span>

        <span className="submission-review-status">
          {released
            ? 'Released'
            : evaluation
              ? 'Draft evaluation'
              : 'Needs review'}
        </span>
      </div>

      <div className="submission-review-file">
        <span>
          <FileText size={15} />
          {submission.originalFileName}
        </span>

        <PrivatePdfButton
          metadata={{
            path: submission.filePath,
            fileName: submission.originalFileName
          }}
          label="Download PDF"
          access={{
            type: 'submission',
            assignmentId: assignment.id,
            studentUid: submission.studentUid
          }}
        />
      </div>

      {loading ? (
        <div className="submission-loading">
          <LoaderCircle size={15} className="spin" />
          Loading evaluation…
        </div>
      ) : loadError ? (
        <div className="inline-error" role="alert">
          {loadError}

          <button
            type="button"
            className="button button-outline button-sm"
            onClick={() => setAttempt(value => value + 1)}
          >
            Retry
          </button>
        </div>
      ) : (
        <>
          {/* Show the saved result when it has already been released. */}
          {released && !isReevaluating ? (
            <div className="evaluation-summary">
              <div className="released-evaluation">
                <div className="released-evaluation-heading">
                  <FileCheck2 size={18} />

                  <div>
                    <strong>Evaluation released</strong>

                    <small>
                      Last evaluated {dateTime(evaluation.evaluatedAt)}
                    </small>
                  </div>

                  <b>
                    {evaluation.marks} / {assignment.maxMarks}
                  </b>
                </div>

                {evaluation.feedback && (
                  <p>{evaluation.feedback}</p>
                )}
                <EvaluationRubricResult assignment={assignment} evaluation={evaluation} />
              </div>

              <div className="evaluation-actions">
                <button
                  type="button"
                  className="button button-outline button-sm"
                  disabled={busy}
                  onClick={beginReevaluation}
                >
                  Re-evaluate
                </button>
              </div>
            </div>
          ) : (
            <form
              className="evaluation-form"
              onSubmit={event => {
                event.preventDefault();

                if (!released) {
                  save(false);
                }
              }}
            >
              {assignment.rubric?.length > 0 ? <fieldset className="evaluation-rubric" disabled={busy}>
                <legend>Rubric criteria</legend>
                {assignment.rubric.map(criterion => <div className="evaluation-rubric-row" key={criterion.id}>
                  <div className="evaluation-rubric-copy"><strong>{criterion.name}</strong><small>{criterion.description || `Maximum ${criterion.maxMarks} marks`}</small></div>
                  <label className="field"><span>Marks / {criterion.maxMarks}</span><input type="number" min="0" max={criterion.maxMarks} step="0.01" value={rubricScores[criterion.id]?.marks ?? ''} onChange={event => setRubricScores(current => ({ ...current, [criterion.id]: { ...current[criterion.id], marks: event.target.value } }))} /></label>
                  <label className="field"><span>Criterion feedback</span><textarea rows="2" maxLength="5000" value={rubricScores[criterion.id]?.feedback || ''} onChange={event => setRubricScores(current => ({ ...current, [criterion.id]: { ...current[criterion.id], feedback: event.target.value } }))} placeholder="Optional feedback" /></label>
                </div>)}
                {(() => { try { const total = calculateRubricResult(assignment.rubric, rubricScores); return <p className="rubric-live-total">Total: {total.marks} / {total.maxMarks} · {total.percentage.toFixed(1)}%</p>; } catch (issue) { return <p className="rubric-live-total is-invalid" role="alert">{issue.message}</p>; } })()}
              </fieldset> : <label className="field">
                <span>
                  Marks (maximum {assignment.maxMarks})
                </span>

                <input
                  type="number"
                  min="0"
                  max={assignment.maxMarks}
                  step="0.01"
                  value={marks}
                  onChange={event =>
                    setMarks(event.target.value)
                  }
                  required
                  disabled={busy}
                />
              </label>}

              <label className="field">
                <span>Feedback</span>

                <textarea
                  rows="3"
                  maxLength="5000"
                  value={feedback}
                  onChange={event =>
                    setFeedback(event.target.value)
                  }
                  placeholder="Add feedback for the student…"
                  disabled={busy}
                />
              </label>

              {error && (
                <div className="inline-error" role="alert">
                  {error}
                </div>
              )}

              {notice && (
                <p className="evaluation-success" role="status">
                  {notice}
                </p>
              )}

              <div className="evaluation-actions">
                {released ? (
                  <>
                    <button
                      type="button"
                      className="button button-outline button-sm"
                      disabled={busy}
                      onClick={cancelReevaluation}
                    >
                      Cancel
                    </button>

                    <button
                      type="button"
                      className="button button-primary button-sm"
                      disabled={busy}
                      onClick={event => {
                        const form = event.currentTarget.form;

                        if (form?.reportValidity()) {
                          save(true);
                        }
                      }}
                    >
                      {busy
                        ? 'Updating…'
                        : 'Save changes and release'}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      className="button button-outline button-sm"
                      type="submit"
                      disabled={busy}
                    >
                      {busy ? 'Saving…' : 'Save evaluation'}
                    </button>

                    <button
                      type="button"
                      className="button button-primary button-sm"
                      disabled={busy}
                      onClick={event => {
                        const form = event.currentTarget.form;

                        if (form?.reportValidity()) {
                          save(true);
                        }
                      }}
                    >
                      {busy
                        ? 'Releasing…'
                        : 'Release to student'}
                    </button>
                  </>
                )}
              </div>
            </form>
          )}
        </>
      )}
    </article>
  );
}

// --------------------------------------------------
// Faculty submissions panel
// --------------------------------------------------

export function FacultySubmissionsPanel({
  assignment,
  faculty
}) {
  const [rows, setRows] = useState([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = () => {
    setLoading(true);
    setError('');

    listAssignmentSubmissions(
      assignment.id,
      faculty.uid,
      faculty.departmentId
    )
      .then(setRows)
      .catch(issue => {
        setError(
          issue?.message ||
          'Could not load submissions.'
        );
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [assignment.id]);

  return (
    <section className="panel submission-panel faculty-submissions-panel">
      <div className="panel-heading">
        <div>
          <h2>Student submissions</h2>

          <p>
            {rows.length} submitted file
            {rows.length === 1 ? '' : 's'}
          </p>
        </div>
      </div>

      {loading ? (
        <div className="submission-loading">
          <LoaderCircle size={17} className="spin" />
          Loading submissions…
        </div>
      ) : error ? (
        <ErrorState onRetry={load}>
          {error}
        </ErrorState>
      ) : rows.length ? (
        <div className="submission-review-list">
          {rows.map(row => (
            <SubmissionEvaluationCard
              key={row.id}
              assignment={assignment}
              faculty={faculty}
              submission={row}
            />
          ))}
        </div>
      ) : (
        <EmptyState
          icon={FileText}
          title="No submissions yet"
        >
          Student PDFs will appear here after they submit.
        </EmptyState>
      )}
    </section>
  );
}
