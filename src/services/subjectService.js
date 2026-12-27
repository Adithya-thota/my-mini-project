import { collection, doc, getDoc, getDocs, orderBy, query, runTransaction, serverTimestamp, where } from 'firebase/firestore';
import { db } from '../firebase/client';

const subjects = () => collection(db, 'subjects');
const trim = value => String(value || '').trim();
const codeKey = ({ departmentId, academicYear, subjectCode }) => `${departmentId}_${academicYear}_${trim(subjectCode).toUpperCase()}`.replace(/[^A-Z0-9_-]/gi, '_');
const asSubject = item => ({ id: item.id, ...item.data() });

// Faculty discover all active subjects in their registered department. Search and
// year/semester filters are applied client-side to this security-rule-scoped list.
export async function listSubjectsForFaculty(uid, departmentId) {
  if (!uid || !departmentId) throw new Error('Faculty profile is missing its user or department ID. Sign in again or ask an administrator to repair the profile.');
  const snapshot = await getDocs(query(subjects(), where('active', '==', true), where('departmentId', '==', departmentId), orderBy('subjectName')));
  return snapshot.docs.map(asSubject);
}

export async function listSubjectsForStudent(student) {
  if (!student?.departmentId || !student?.year || student?.semester == null) return [];
  const snapshot = await getDocs(query(subjects(), where('active', '==', true), where('departmentId', '==', student.departmentId), where('academicYear', '==', student.year), where('semester', '==', Number(student.semester)), orderBy('subjectName')));
  return snapshot.docs.map(asSubject);
}

export async function getSubject(id) {
  const snapshot = await getDoc(doc(db, 'subjects', id));
  return snapshot.exists() ? asSubject(snapshot) : null;
}

export async function listAllSubjects() {
  const snapshot = await getDocs(query(subjects(), orderBy('subjectName')));
  return snapshot.docs.map(asSubject);
}

export async function saveSubject({ id, subjectName, subjectCode, departmentId, academicYear, semester, active }) {
  const name = trim(subjectName); const code = trim(subjectCode).toUpperCase();
  const year = trim(academicYear); const term = Number(semester);
  if (name.length < 2 || name.length > 100) throw new Error('Subject name must be between 2 and 100 characters.');
  if (!/^[A-Z0-9-]{2,16}$/.test(code)) throw new Error('Subject code must be 2–16 letters, numbers, or hyphens.');
  if (!departmentId || !year || !Number.isInteger(term) || term < 1 || term > 12) throw new Error('Select a department, academic year, and valid semester.');
  const subjectRef = id ? doc(db, 'subjects', id) : doc(subjects());
  const codeRef = doc(db, 'subjectCodes', codeKey({ departmentId, academicYear: year, subjectCode: code }));
  const duplicates = await getDocs(query(subjects(), where('departmentId', '==', departmentId), where('academicYear', '==', year)));
  if (duplicates.docs.some(item => item.id !== subjectRef.id && trim(item.data().subjectCode).toUpperCase() === code)) throw new Error('That subject code is already in use for this department and academic year.');
  await runTransaction(db, async transaction => {
    const existing = id ? await transaction.get(subjectRef) : null;
    if (id && !existing.exists()) throw new Error('This subject no longer exists. Refresh and try again.');
    const reservation = await transaction.get(codeRef);
    if (reservation.exists() && reservation.data().subjectId !== subjectRef.id) throw new Error('That subject code is already in use for this department and academic year.');
    const old = existing?.data();
    const oldKey = old?.subjectCode ? codeKey({ departmentId: old.departmentId, academicYear: old.academicYear, subjectCode: old.subjectCode }) : null;
    if (oldKey && oldKey !== codeRef.id) transaction.delete(doc(db, 'subjectCodes', oldKey));
    transaction.set(subjectRef, {
      subjectName: name, subjectCode: code, departmentId, academicYear: year, semester: term,
      active: Boolean(active), createdAt: old?.createdAt || serverTimestamp(), updatedAt: serverTimestamp()
    }, { merge: true });
    transaction.set(codeRef, { subjectId: subjectRef.id });
  });
}
