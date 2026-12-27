import { useEffect, useState } from 'react';
import { Bell, CheckCircle2, LoaderCircle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { markNotificationRead, subscribeToUserNotifications } from '../services/notificationService';

export default function NotificationMenu({ compact = false, onNotificationOpen }) {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [openingId, setOpeningId] = useState('');

  useEffect(() => {
    if (!user?.uid || !['faculty', 'student'].includes(user.role)) { setLoading(false); return undefined; }
    setLoading(true);
    return subscribeToUserNotifications(user.uid, rows => { setItems(rows); setError(''); setLoading(false); }, err => {
      if (import.meta.env.DEV) console.error('[AssignTrack] Notification listener failed', { code: err?.code, message: err?.message });
      setError(err?.code === 'permission-denied' ? 'You are not allowed to read these notifications.' : err?.code === 'failed-precondition' ? `Notification query needs an index: ${err.message}` : 'Could not connect to notifications. Check your network and retry.');
      setLoading(false);
    });
  }, [user?.uid, user?.role]);

  if (!['faculty', 'student'].includes(user?.role)) return null;
  const unread = items.filter(item => item.read !== true).length;
  const openNotification = async item => {
    setOpeningId(item.id); setError('');
    try {
      if (item.read !== true) await markNotificationRead(item.id);
      if (onNotificationOpen) await onNotificationOpen(item);
      else {
        if (item.type === 'evaluation_released' && item.assignmentId) navigate(`/student/assignments/${item.assignmentId}`);
        else if (item.type === 'submission_received' && item.assignmentId) navigate(`/faculty/assignments/${item.assignmentId}`);
        else if (item.type === 'faculty_approved') { await refreshUser(); navigate('/faculty'); }
        else navigate(user.role === 'student' ? '/student' : '/faculty');
      }
      setOpen(false);
    } catch (err) {
      setError(err?.code === 'permission-denied' ? 'Could not update this notification. Check its recipient and Firestore rules.' : err?.message || 'Could not open this notification.');
    } finally { setOpeningId(''); }
  };

  return <div className={`notification-menu ${compact ? 'notification-menu-compact' : ''}`}>
    <button type="button" className="icon-button notification-trigger" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} aria-expanded={open} onClick={() => setOpen(value => !value)}><Bell size={18}/>{unread > 0 && <span className="notification-count">{unread > 9 ? '9+' : unread}</span>}</button>
    {open && <section className="notification-popover" aria-label="Notifications"><div className="notification-popover-heading"><strong>Notifications</strong>{unread > 0 && <small>{unread} unread</small>}</div>
      {error && <div className="notification-message notification-error" role="alert">{error}</div>}
      {loading ? <div className="notification-message"><LoaderCircle size={15} className="spin"/> Loading notifications…</div> : items.length === 0 ? <div className="notification-message">You’re all caught up. New notifications will appear here.</div> : <div className="notification-list">{items.map(item => <button type="button" className={`notification-item ${item.read ? '' : 'notification-unread'}`} key={item.id} disabled={openingId === item.id} onClick={() => openNotification(item)}><span className="notification-icon"><CheckCircle2 size={16}/></span><span className="notification-copy"><strong>{item.title}</strong><small>{item.message}</small>{item.createdAt?.toDate && <time>{item.createdAt.toDate().toLocaleString()}</time>}</span>{openingId === item.id && <LoaderCircle size={15} className="spin"/>}</button>)}</div>}
    </section>}
  </div>;
}
