import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  getIdTokenResult
} from 'firebase/auth';

import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc
} from 'firebase/firestore';

import { auth, db, firebaseConfigured } from '../firebase/client';

const ensureFirebase = () => {
  if (!firebaseConfigured) {
    throw new Error(
      'Firebase is not configured yet. Add your web app values to .env and restart the server.'
    );
  }
};

export async function registerAccount(values, role) {
  ensureFirebase();

  const credential = await createUserWithEmailAndPassword(
    auth,
    values.email.trim(),
    values.password
  );

  await updateProfile(credential.user, {
    displayName: values.name.trim()
  });

  const profile = {
    uid: credential.user.uid,
    name: values.name.trim(),
    email: values.email.trim(),
    role,
    status: role === 'faculty' ? 'pending' : 'active',
    departmentId: values.departmentId,
    createdAt: serverTimestamp(),
    ...(role === 'student'
      ? {
          rollNumber: values.rollNumber.trim(),
          year: values.year,
          semester: Number(values.semester)
        }
      : {
          facultyId: values.facultyId.trim()
        })
  };

  await setDoc(doc(db, 'users', credential.user.uid), profile);

  const token = await getIdTokenResult(credential.user, true);

  return {
    ...profile,
    adminAuthorized: token.claims.admin === true,
    createdAt: new Date()
  };
}

export async function loginAccount(email, password) {
  ensureFirebase();

  const result = await signInWithEmailAndPassword(
    auth,
    email.trim(),
    password
  );

  try {
    const snapshot = await getDoc(
      doc(db, 'users', result.user.uid)
    );

    if (!snapshot.exists()) {
      throw new Error(
        'Your account profile is missing. Contact your administrator.'
      );
    }

    const profile = snapshot.data();

    const token = await getIdTokenResult(result.user, true);
    const adminAuthorized = token.claims.admin === true;

    if ((profile.role === 'admin') !== adminAuthorized) {
      throw new Error(
        'The admin profile and Firebase admin claim do not match. Contact the system administrator.'
      );
    }

    return {
      uid: result.user.uid,
      ...profile,
      adminAuthorized
    };

  } catch (error) {
    await signOut(auth);
    throw error;
  }
}

export const logoutAccount = () =>
  auth ? signOut(auth) : Promise.resolve();