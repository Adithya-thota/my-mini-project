import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase/client';
export async function getUserProfile(uid) { const snap = await getDoc(doc(db, 'users', uid)); return snap.exists() ? { uid: snap.id, ...snap.data() } : null; }
