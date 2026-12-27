import { collection, doc, getDoc, getDocs, getDocsFromServer, query, runTransaction, where } from 'firebase/firestore';
import { db } from '../firebase/client';

const clean = value => value.trim();
const codeKey = value => clean(value).toUpperCase();
export async function listDepartments({ activeOnly = false } = {}) {
  const source = collection(db, 'departments');
  // The active-only registration query can be satisfied by Firestore's single-field index.
  // Sort names in memory so registration does not depend on a composite index.
  const q = activeOnly ? query(source, where('active', '==', true)) : query(source);
  // Registration must reflect the configured project's current data. A cache-only
  // empty result during a network failure must not be reported as no departments.
  const snapshot = activeOnly ? await getDocsFromServer(q) : await getDocs(q);
  const rows = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
  if (activeOnly) {
    const malformed = rows.find(item => typeof item.name !== 'string' || !item.name.trim() || typeof item.code !== 'string' || !/^[A-Z0-9-]{2,12}$/.test(item.code));
    if (malformed) throw Object.assign(new Error(`Active department ${malformed.id} is missing a valid name or code. Edit it in Admin → Departments.`), { code: 'department/invalid-data' });
  }
  return rows.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
}
export async function getDepartment(id) {
  const snapshot = await getDoc(doc(db, 'departments', id));
  return snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null;
}
export async function saveDepartment({ id, name, code, active }) {
  if (typeof name !== 'string' || typeof code !== 'string' || typeof active !== 'boolean') throw new Error('Department name, code, and active status must be provided using their expected text and boolean fields.');
  const normalizedCode = codeKey(code);
  const nameValue = clean(name);
  if (nameValue.length < 2 || nameValue.length > 80 || !/^[A-Z0-9-]{2,12}$/.test(normalizedCode)) throw new Error('Enter a department name of 2–80 characters and a code of 2–12 letters, numbers, or hyphens.');
  const departmentRef = id ? doc(db, 'departments', id) : doc(collection(db, 'departments'));
  const codeRef = doc(db, 'departmentCodes', normalizedCode);
  const legacyMatches = await getDocs(collection(db, 'departments'));
  if (legacyMatches.docs.some(item => item.id !== departmentRef.id && codeKey(item.data().code || '') === normalizedCode)) throw new Error('That department code is already in use.');
  await runTransaction(db, async transaction => {
    const [existing, codeRecord] = await Promise.all([transaction.get(departmentRef), transaction.get(codeRef)]);
    if (id && !existing.exists()) throw new Error('This department no longer exists. Refresh and try again.');
    if (codeRecord.exists() && codeRecord.data().departmentId !== departmentRef.id) throw new Error('That department code is already in use.');
    const previousCode = existing.exists() ? existing.data().code : null;
    if (previousCode && codeKey(previousCode) !== normalizedCode) transaction.delete(doc(db, 'departmentCodes', codeKey(previousCode)));
    transaction.set(departmentRef, { name: nameValue, code: normalizedCode, active, updatedAt: new Date() }, { merge: true });
    transaction.set(codeRef, { departmentId: departmentRef.id });
  });
}
