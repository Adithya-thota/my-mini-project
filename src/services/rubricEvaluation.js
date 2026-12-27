export function validateRubric(criteria) {
  if (!Array.isArray(criteria) || criteria.length < 1 || criteria.length > 10) {
    throw new Error('Add between 1 and 10 evaluation criteria.');
  }
  const names = new Set();
  const ids = new Set();
  const rubric = criteria.map((item, index) => {
    const name = String(item?.name || '').trim();
    const description = String(item?.description || '').trim();
    const maxMarks = Number(item?.maxMarks);
    const id = index;
    if (!name || name.length > 100) throw new Error('Each criterion needs a name of 1 to 100 characters.');
    if (names.has(name.toLocaleLowerCase())) throw new Error('Criterion names must be unique.');
    if (ids.has(id) || !Number.isFinite(maxMarks) || maxMarks <= 0 || maxMarks > 10000) {
      throw new Error('Criteria must have positive maximum marks.');
    }
    if (description.length > 1000) throw new Error('Criterion descriptions must be 1,000 characters or fewer.');
    names.add(name.toLocaleLowerCase());
    ids.add(id);
    return { id, name, description, maxMarks, order: index };
  });
  const total = rubric.reduce((sum, item) => sum + item.maxMarks, 0);
  if (!Number.isFinite(total) || total <= 0) throw new Error('Rubric maximum marks must be greater than zero.');
  return { rubric, total };
}

export function calculateRubricResult(rubric, scores, { requireComplete = false } = {}) {
  const { rubric: validRubric, total: maxMarks } = validateRubric(rubric);
  const scoreMap = scores instanceof Map
    ? Object.fromEntries(scores)
    : Array.isArray(scores)
      ? Object.fromEntries(scores.map(item => [item.criterionId, item]))
      : (scores || {});
  let complete = true;
  const rubricScores = validRubric.map(criterion => {
    const value = scoreMap[criterion.id];
    const rawMarks = typeof value === 'object' && value !== null ? value.marks : value;
    const feedback = typeof value === 'object' && value !== null ? String(value.feedback || '').trim() : '';
    const missing = rawMarks === '' || rawMarks === undefined || rawMarks === null;
    if (missing) complete = false;
    const marks = missing ? null : Number(rawMarks);
    if (!missing && (!Number.isFinite(marks) || marks < 0 || marks > criterion.maxMarks)) {
      throw new Error(`${criterion.name} marks must be between 0 and ${criterion.maxMarks}.`);
    }
    if (feedback.length > 5000) throw new Error('Criterion feedback must be 5,000 characters or fewer.');
    return { criterionId: criterion.id, marks, feedback };
  });
  if (requireComplete && !complete) throw new Error('Enter marks for every criterion before releasing the evaluation.');
  const marks = rubricScores.reduce((sum, item) => sum + (item.marks ?? 0), 0);
  return { rubricScores, marks, maxMarks, percentage: maxMarks ? (marks / maxMarks) * 100 : 0, complete };
}

export function studentCanViewEvaluation(evaluation, studentUid) {
  return Boolean(evaluation && studentUid && evaluation.studentUid === studentUid && evaluation.released === true);
}

export const evaluationDocumentId = (assignmentId, studentUid) => `${assignmentId}__${studentUid}`;
