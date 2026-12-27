import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { BookOpen, Building2, CalendarDays, ChevronDown, ClipboardList, FileClock, GraduationCap, History, LayoutDashboard, LogOut, Menu, PanelLeftClose, PanelLeftOpen, ShieldCheck, Users, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { Brand, ThemeToggle } from '../components/Primitives';
import NotificationMenu from '../components/NotificationMenu';

const navs={admin:[['Overview','/admin',LayoutDashboard],['Calendar','/admin/calendar',CalendarDays],['Departments','/admin/departments',Building2],['Subjects','/admin/subjects',BookOpen],['Faculty approvals','/admin/approvals',ShieldCheck],['Users','/admin/users',Users]],faculty:[['Overview','/faculty',LayoutDashboard],['Calendar','/faculty/calendar',CalendarDays],['Subjects','/faculty/subjects',BookOpen],['Assignments','/faculty/assignments',ClipboardList],['Submissions','/faculty/submissions',FileClock]],student:[['Overview','/student',LayoutDashboard],['Calendar','/student/calendar',CalendarDays],['Subjects','/student/subjects',BookOpen],['Assignments','/student/assignments',ClipboardList],['Deadlines','/student/deadlines',GraduationCap],['Submission history','/student/submissions',History]]};
const titleFor = path => ({admin:'Admin overview','admin/calendar':'Assignment calendar','admin/departments':'Departments','admin/subjects':'Subjects','admin/approvals':'Faculty approvals','admin/users':'Users',faculty:'Faculty overview','faculty/calendar':'Assignment calendar','faculty/subjects':'Subject catalog','faculty/assignments':'Assignments','faculty/assignments/new':'Create assignment','faculty/submissions':'Submission management',student:'Student overview','student/calendar':'Assignment calendar','student/subjects':'My subjects','student/assignments':'My assignments','student/deadlines':'Deadlines','student/submissions':'Submission history'}[path] || (path.includes('/subjects/')?'Subject details':path.includes('/assignments/')?'Assignment details':'Workspace'));
const initials = name => String(name||'User').trim().split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase();

export default function DashboardLayout({role}) {
  const {user,logout}=useAuth(); const navigate=useNavigate(); const location=useLocation();
  const [open,setOpen]=useState(false); const [collapsed,setCollapsed]=useState(()=>{try{return localStorage.getItem('assigntrack-sidebar')==='collapsed';}catch{return false;}}); const [profileOpen,setProfileOpen]=useState(false);
  const roleName=role[0].toUpperCase()+role.slice(1);
  const crumb=useMemo(()=>{const parts=location.pathname.split('/').filter(Boolean); return titleFor(parts.join('/'));},[location.pathname]);
  const toggleSidebar=()=>setCollapsed(value=>{const next=!value;try{localStorage.setItem('assigntrack-sidebar',next?'collapsed':'expanded');}catch{}return next;});
  const signOut=async()=>{try{await logout();navigate('/login',{replace:true});}finally{setProfileOpen(false);}};
  return <div className={`app-shell ${collapsed?'sidebar-collapsed':''}`}>
    <aside className={`sidebar ${open?'sidebar-open':''}`} aria-label={`${roleName} navigation`}>
      <div className="sidebar-top"><Brand/><button type="button" className="mobile-close" onClick={()=>setOpen(false)} aria-label="Close menu"><X size={19}/></button><button type="button" className="sidebar-collapse" onClick={toggleSidebar} aria-label={collapsed?'Expand sidebar':'Collapse sidebar'} title={collapsed?'Expand sidebar':'Collapse sidebar'}>{collapsed?<PanelLeftOpen size={17}/>:<PanelLeftClose size={17}/>}</button></div>
      <div className="workspace-label">WORKSPACE</div>
      <nav>{navs[role].map(([label,to,Icon])=><NavLink end={to===`/${role}`} className={({isActive})=>`side-link ${isActive?'active':''}`} to={to} key={to} title={collapsed?label:undefined} onClick={()=>setOpen(false)}><Icon size={18}/><span>{label}</span></NavLink>)}</nav>
      <div className="sidebar-bottom"><div className="profile-mini"><div className="avatar">{initials(user?.name)}</div><div className="profile-mini-copy"><strong>{user?.name||'Account'}</strong><small>{roleName} account</small></div><button type="button" aria-label="Sign out" title="Sign out" onClick={signOut}><LogOut size={17}/></button></div></div>
    </aside>
    {open&&<button className="mobile-scrim" aria-label="Close navigation" onClick={()=>setOpen(false)}/>}
    <main className="dashboard-main"><header className="topbar"><div className="topbar-leading"><button type="button" className="mobile-menu" aria-label="Open menu" onClick={()=>setOpen(true)}><Menu size={20}/></button><div className="breadcrumb"><span>AssignTrack</span><span className="breadcrumb-separator">/</span><strong>{crumb}</strong></div></div><div className="top-actions">{role==='student'&&user?.year&&<span className="term-chip">{user.year}<span>·</span> Semester {user.semester}</span>}{['faculty','student'].includes(role)&&<NotificationMenu/>}<ThemeToggle/><div className="profile-menu-wrap"><button type="button" className="profile-trigger" aria-haspopup="menu" aria-expanded={profileOpen} onClick={()=>setProfileOpen(value=>!value)}><span className="avatar avatar-small">{initials(user?.name)}</span><span className="profile-trigger-name">{user?.name?.split(/\s+/)[0]||'Account'}</span><ChevronDown size={14}/></button>{profileOpen&&<><button className="menu-dismiss" aria-label="Close profile menu" onClick={()=>setProfileOpen(false)}/><div className="profile-dropdown" role="menu"><div className="profile-dropdown-head"><strong>{user?.name||'Account'}</strong><small>{user?.email}</small><span>{roleName} workspace</span></div><button role="menuitem" onClick={signOut}><LogOut size={16}/> Sign out</button></div></>}</div></div></header>
      <div className="page-content"><Outlet/></div>
    </main>
  </div>;
}
