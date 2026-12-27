import { collection, doc, getDoc, getDocs, orderBy, query, serverTimestamp, Timestamp, updateDoc, where, setDoc } from 'firebase/firestore';
import { db } from '../firebase/client';
import { removeOrphanedAssignmentPdf, uploadAssignmentPdf } from './privateStorageService';
import { validatePdfFile } from './workflowValidation';

const assignments = () => collection(db, 'assignments');
const asAssignment = item => ({ id: item.id, ...item.data() });

export async function listFacultyAssignments(uid) {
  const snapshot = await getDocs(query(assignments(), where('facultyId', '==', uid), orderBy('updatedAt', 'desc')));
  return snapshot.docs.map(asAssignment);
}

export async function listStudentAssignments(student) {
  const snapshot = await getDocs(query(assignments(), where('status', '==', 'published'), where('departmentId', '==', student.departmentId), where('academicYear', '==', student.year), where('semester', '==', Number(student.semester)), orderBy('deadline', 'asc')));
  return snapshot.docs.map(asAssignment);
}

export async function getAssignment(id) {
  const snapshot = await getDoc(doc(db, 'assignments', id));
  return snapshot.exists() ? asAssignment(snapshot) : null;
}

function validate({ title, description, questions, subject, faculty, deadline, maxMarks, status, attachments, attachmentFiles }) {
  const cleanTitle = String(title || '').trim(); const cleanDescription = String(description || '').trim(); const cleanQuestions = String(questions || '').trim();
  const marks = Number(maxMarks); const deadlineDate = new Date(deadline); const files = attachments || [];
  if (cleanTitle.length < 3 || cleanTitle.length > 140) throw new Error('Title must be between 3 and 140 characters.');
  if (cleanDescription.length > 10000 || cleanQuestions.length > 20000) throw new Error('Assignment text is too long.');
  const uploads = attachmentFiles || [];
  if (!cleanDescription && !cleanQuestions && !files.length && !uploads.length) throw new Error('Add instructions, questions, or an attachment.');
  if (!subject?.id || !faculty?.uid) throw new Error('Choose an active subject in your department.');
  if (!Number.isFinite(deadlineDate.getTime())) throw new Error('Enter a valid submission deadline.');
  if (!Number.isInteger(marks) || marks < 1 || marks > 10000) throw new Error('Maximum marks must be a whole number from 1 to 10,000.');
  if (!['draft', 'published'].includes(status)) throw new Error('Choose draft or published status.');
  if (status === 'published' && deadlineDate <= new Date()) throw new Error('A published assignment must have a future deadline.');
  if (files.length > 5 || uploads.length > 5 || files.length + uploads.length > 5) throw new Error('An assignment can have at most five PDF attachments.');
  uploads.forEach(validatePdfFile);
  return { cleanTitle, cleanDescription, cleanQuestions, marks, deadlineDate };
}

function assignmentData({ subject, faculty, status, attachments = [], allowResubmission = false, allowLateSubmissions = false, cleanTitle, cleanDescription, cleanQuestions, marks, deadlineDate }) {
  const data = {
    title: cleanTitle, description: cleanDescription, questions: cleanQuestions, attachments,
    departmentId: subject.departmentId, subjectId: subject.id, subjectName: subject.subjectName,
    academicYear: subject.academicYear,
    semester: Number(subject.semester), deadline: Timestamp.fromDate(deadlineDate), maxMarks: marks,
    allowResubmission: Boolean(allowResubmission), allowLateSubmissions: Boolean(allowLateSubmissions), status
  };
  if (faculty) { data.facultyId = faculty.uid; data.facultyName = faculty.name; }
  return data;
}

export async function createAssignment(input) {
  const validated = validate(input);
  const ref = doc(assignments());
  const uploaded = await uploadAssignmentFiles(ref.id, input, false);
  try {
    await setDoc(ref, { ...assignmentData({ ...input, ...validated, attachments: [...(input.attachments || []), ...uploaded] }), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  } catch (error) {
    await cleanupUploadedAttachments(uploaded, input.subject, ref.id);
    throw error;
  }
  return ref;
}

export async function updateDraftAssignment(id, input) {
  const validated = validate(input);
  const uploaded = await uploadAssignmentFiles(id, input, true);
  try {
    await updateDoc(doc(db, 'assignments', id), { ...assignmentData({ ...input, ...validated, attachments: [...(input.attachments || []), ...uploaded] }), updatedAt: serverTimestamp() });
  } catch (error) {
    await cleanupUploadedAttachments(uploaded, input.subject, id);
    throw error;
  }
}

async function cleanupUploadedAttachments(attachments, subject, assignmentId) {
  await Promise.all(attachments.map(item => removeOrphanedAssignmentPdf(item.path, { departmentId: subject.departmentId, assignmentId })
    .catch(error => { if (import.meta.env.DEV) console.warn('[AssignTrack] Uploaded assignment PDF cleanup failed', error?.message); })));
}

async function uploadAssignmentFiles(assignmentId, input, isDraftEdit) {
  const files = input.attachmentFiles || [];
  if (!files.length) return [];
  if (!input.subject?.departmentId || !input.subject?.id) throw new Error('Choose an active subject before uploading attachments.');
  const uploaded = [];
  for (const file of files) uploaded.push(await uploadAssignmentPdf({
    departmentId: input.subject.departmentId,
    subjectId: input.subject.id,
    assignmentId,
    file,
    isDraftEdit,
    onProgress: input.onUploadProgress,
  }));
  return uploaded;
}

export async function closeAssignment(id) {
  await updateDoc(doc(db, 'assignments', id), { status: 'closed', updatedAt: serverTimestamp() });
}
