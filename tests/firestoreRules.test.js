import test, { after, before, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';

const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;

if (!emulatorHost) {
  test('Firestore rules emulator suite (run npm run test:rules)', { skip: true }, () => {});
} else {
  const [host, portText] = emulatorHost.split(':');
  const projectId = 'demo-assigntrack-rules';
  let environment;
  let futureDeadline;

  const profile = (uid, name, rollNumber, role = 'student') => ({
    uid,
    name,
    email: `${uid}@example.test`,
    role,
    status: role === 'faculty' ? 'approved' : 'active',
    departmentId: 'CSE',
    ...(role === 'student' ? { rollNumber, year: 'First year', semester: 1 } : { facultyId: `ID-${uid}` }),
    createdAt: new Date(),
  });

  const assignment = () => ({
    title: 'Security test assignment',
    description: 'Fixture',
    questions: '',
    attachments: [],
    departmentId: 'CSE',
    subjectId: 'subject-a',
    subjectName: 'Foundations',
    facultyId: 'faculty-a',
    facultyName: 'Faculty A',
    academicYear: 'First year',
    semester: 1,
    deadline: futureDeadline,
    maxMarks: 100,
    allowResubmission: true,
    allowLateSubmissions: false,
    status: 'published',
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  const submission = (studentUid = 'student-a', values = {}) => ({
    assignmentId: 'assignment-a',
    studentUid,
    studentName: studentUid === 'student-a' ? 'Student A' : 'Student B',
    studentRollNumber: studentUid === 'student-a' ? 'R-A' : 'R-B',
    facultyUid: 'faculty-a',
    departmentId: 'CSE',
    academicYear: 'First year',
    semester: 1,
    filePath: `submissions/${studentUid}/assignment-a/f13411ae-7507-4ce6-8ad4-7d9e4f8735ca.pdf`,
    originalFileName: 'work.pdf',
    fileSize: 1000,
    mimeType: 'application/pdf',
    late: false,
    status: 'submitted',
    submittedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...values,
  });

  const evaluation = (studentUid = 'student-a', values = {}) => ({
    submissionId: `assignment-a__${studentUid}`,
    assignmentId: 'assignment-a',
    studentUid,
    facultyUid: 'faculty-a',
    departmentId: 'CSE',
    marks: 74,
    feedback: 'Good work',
    released: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    evaluatedAt: serverTimestamp(),
    ...values,
  });

  async function seedBase({ includeSubmission = true } = {}) {
    await environment.clearFirestore();
    futureDeadline = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await environment.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      await setDoc(doc(db, 'users/faculty-a'), profile('faculty-a', 'Faculty A', '', 'faculty'));
      await setDoc(doc(db, 'users/faculty-b'), profile('faculty-b', 'Faculty B', '', 'faculty'));
      await setDoc(doc(db, 'users/student-a'), profile('student-a', 'Student A', 'R-A'));
      await setDoc(doc(db, 'users/student-b'), profile('student-b', 'Student B', 'R-B'));
      await setDoc(doc(db, 'assignments/assignment-a'), assignment());
      if (includeSubmission) await setDoc(doc(db, 'submissions/assignment-a__student-a'), submission());
    });
  }

  before(async () => {
    const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
    environment = await initializeTestEnvironment({
      projectId,
      firestore: { host, port: Number(portText), rules },
    });
  });
  beforeEach(seedBase);
  after(async () => environment?.cleanup());

  describe('Firestore security rules for submission and evaluation', () => {
    test('rejects an evaluation when the deterministic submission does not exist', async () => {
      await seedBase({ includeSubmission: false });
      const db = environment.authenticatedContext('faculty-a').firestore();
      await assertFails(setDoc(doc(db, 'evaluations/assignment-a__student-a'), evaluation()));
    });

    test('rejects evaluation data whose target does not match that student submission ID', async () => {
      const db = environment.authenticatedContext('faculty-a').firestore();
      await assertFails(setDoc(doc(db, 'evaluations/assignment-a__student-b'), evaluation('student-b', {
        submissionId: 'assignment-a__student-a',
      })));
    });

    test('rejects an unauthorized faculty member evaluating another faculty assignment', async () => {
      const db = environment.authenticatedContext('faculty-b').firestore();
      await assertFails(setDoc(doc(db, 'evaluations/assignment-a__student-a'), evaluation()));
    });

    test('accepts a complete faculty draft evaluation for an existing matching submission', async () => {
      const db = environment.authenticatedContext('faculty-a').firestore();
      const reference = doc(db, 'evaluations/assignment-a__student-a');
      await assertSucceeds(setDoc(reference, evaluation()));
      assert.equal((await getDoc(reference)).exists(), true);
    });

    test('blocks students from changing their released evaluation', async () => {
      await environment.withSecurityRulesDisabled(async context => {
        await setDoc(doc(context.firestore(), 'evaluations/assignment-a__student-a'), evaluation('student-a', {
          released: true,
          releasedAt: new Date(),
        }));
      });
      const db = environment.authenticatedContext('student-a').firestore();
      await assertFails(updateDoc(doc(db, 'evaluations/assignment-a__student-a'), { marks: 100 }));
    });

    test('rejects student submission identity that differs from the authenticated profile', async () => {
      const db = environment.authenticatedContext('student-a').firestore();
      await assertFails(setDoc(doc(db, 'submissions/assignment-a__student-a'), submission('student-a', {
        studentName: 'Someone Else',
      })));
      await assertFails(setDoc(doc(db, 'submissions/assignment-a__student-a'), submission('student-a', {
        studentRollNumber: 'R-OTHER',
      })));
    });

    test('rejects backdated submission timestamps', async () => {
      const db = environment.authenticatedContext('student-a').firestore();
      await assertFails(setDoc(doc(db, 'submissions/assignment-a__student-a'), submission('student-a', {
        submittedAt: new Date(0),
      })));
      await assertFails(setDoc(doc(db, 'submissions/assignment-a__student-a'), submission('student-a', {
        updatedAt: new Date(0),
      })));
    });

    test('accepts a valid server-timestamped submission and a permitted replacement', async () => {
      const db = environment.authenticatedContext('student-a').firestore();
      const reference = doc(db, 'submissions/assignment-a__student-a');
      await seedBase({ includeSubmission: false });
      await assertSucceeds(setDoc(reference, submission()));
      await assertSucceeds(updateDoc(reference, {
        filePath: 'submissions/student-a/assignment-a/20d8af71-9d4e-4a50-b41c-2143562f4e66.pdf',
        originalFileName: 'replacement.pdf',
        fileSize: 1200,
        submittedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }));
    });

    test('accepts faculty re-evaluation on the same deterministic record', async () => {
      const db = environment.authenticatedContext('faculty-a').firestore();
      const reference = doc(db, 'evaluations/assignment-a__student-a');
      await assertSucceeds(setDoc(reference, evaluation('student-a', {
        released: true,
        releasedAt: serverTimestamp(),
      })));
      await assertSucceeds(updateDoc(reference, {
        marks: 88,
        feedback: 'Updated after review',
        updatedAt: serverTimestamp(),
        evaluatedAt: serverTimestamp(),
        releasedAt: serverTimestamp(),
      }));
      assert.equal((await getDoc(reference)).data().marks, 88);
    });

    test('preserves rubric evaluation writes and re-evaluation against the same submission', async () => {
      await environment.withSecurityRulesDisabled(async context => {
        await updateDoc(doc(context.firestore(), 'assignments/assignment-a'), {
          rubric: [{ id: 0, name: 'Concepts', description: '', maxMarks: 100, order: 0 }],
        });
      });
      const db = environment.authenticatedContext('faculty-a').firestore();
      const reference = doc(db, 'evaluations/assignment-a__student-a');
      await assertSucceeds(setDoc(reference, evaluation('student-a', {
        marks: 74,
        maxMarks: 100,
        rubricScores: [{ criterionId: 0, marks: 74, feedback: 'Clear explanation' }],
      })));
      await assertSucceeds(updateDoc(reference, {
        marks: 86,
        rubricScores: [{ criterionId: 0, marks: 86, feedback: 'Revised after review' }],
        updatedAt: serverTimestamp(),
        evaluatedAt: serverTimestamp(),
      }));
    });

    test('allows first release and its notification atomically, then re-evaluation without another notification', async () => {
      const db = environment.authenticatedContext('faculty-a').firestore();
      const evaluationRef = doc(db, 'evaluations/assignment-a__student-a');
      const notificationRef = doc(db, 'notifications/evaluation-released-assignment-a-student-a');
      await assertSucceeds(runTransaction(db, async transaction => {
        transaction.set(evaluationRef, evaluation('student-a', {
          released: true,
          releasedAt: serverTimestamp(),
        }));
        transaction.set(notificationRef, {
          recipientUid: 'student-a',
          type: 'evaluation_released',
          title: 'Your assignment has been evaluated',
          message: 'Marks and faculty feedback are available.',
          assignmentId: 'assignment-a',
          createdAt: serverTimestamp(),
          read: false,
        });
      }));
      const studentDb = environment.authenticatedContext('student-a').firestore();
      assert.equal((await getDoc(doc(studentDb, notificationRef.path))).exists(), true);
      await assertSucceeds(updateDoc(evaluationRef, {
        marks: 81,
        feedback: 'Updated after review',
        updatedAt: serverTimestamp(),
        evaluatedAt: serverTimestamp(),
        releasedAt: serverTimestamp(),
      }));
    });
  });
}
