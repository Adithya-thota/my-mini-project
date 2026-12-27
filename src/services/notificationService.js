import { collection, doc, onSnapshot, orderBy, query, runTransaction, serverTimestamp, updateDoc, where } from 'firebase/firestore';
import { db } from '../firebase/client';

export const FACULTY_APPROVED_NOTIFICATION = 'faculty_approved';
export const FACULTY_APPROVED_MESSAGE = 'Your faculty account has been approved. You can now access your faculty workspace.';

export async function decideFacultyRegistration(uid, status) {
  if (!uid || !['approved', 'rejected'].includes(status)) throw new Error('A valid faculty profile and approval decision are required.');
  const userRef = doc(db, 'users', uid);
  const notificationRef = doc(db, 'notifications', `faculty-approved-${uid}`);
  await runTransaction(db, async transaction => {
    const profile = await transaction.get(userRef);
    if (!profile.exists() || profile.data().role !== 'faculty') throw new Error('This faculty profile no longer exists. Refresh the approval list.');
    if (profile.data().status === status) return;
    const sendApprovalNotification = status === 'approved' && profile.data().approvalNotificationSent !== true;
    transaction.update(userRef, { status, ...(sendApprovalNotification ? { approvalNotificationSent: true } : {}) });
    if (sendApprovalNotification) {
      transaction.set(notificationRef, {
        recipientUid: uid,
        type: FACULTY_APPROVED_NOTIFICATION,
        title: 'Faculty account approved',
        message: FACULTY_APPROVED_MESSAGE,
        createdAt: serverTimestamp(),
        read: false,
      });
    }
  });
}

export function subscribeToUserNotifications(uid, onNotifications, onError) {
  const notificationsQuery = query(collection(db, 'notifications'), where('recipientUid', '==', uid), orderBy('createdAt', 'desc'));
  return onSnapshot(notificationsQuery, snapshot => {
    onNotifications(snapshot.docs.map(item => ({ id: item.id, ...item.data() })));
  }, error => onError(error));
}

export async function markNotificationRead(notificationId) {
  await updateDoc(doc(db, 'notifications', notificationId), { read: true });
}
