import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, BookOpen, Building2, Check, FileClock, Plus, ShieldCheck, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge, ConfirmDialog, EmptyState, ErrorState, SectionHeading } from '../components/Primitives';
import { useAuth } from '../context/AuthContext';
import { listFacultyAssignments, listStudentAssignments } from '../services/assignmentService';
import { listDepartments } from '../services/departmentService';
import { listSubjectsForFaculty, listSubjectsForStudent } from '../services/subjectService';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '../firebase/client';
import { decideFacultyRegistration } from '../services/notificationService';
import { getStudentAssignmentStatuses } from '../services/submissionService';
import UpcomingDeadlinesWidget from '../components/UpcomingDeadlinesWidget';
import { AnalyticsBarList, MetricGrid } from '../components/DashboardAnalytics';
import { loadFacultyDashboardAnalytics, loadStudentDashboardSnapshot } from '../services/analyticsService';
import { calculateAdminAnalytics } from '../services/analyticsCalculations';
import { listAdminEvaluations } from '../services/evaluationService';
import { listAdminSubmissions } from '../services/submissionService';

function Table({ headers, rows, empty = 'No records found.' }) {
  return <div className="table-wrap"><table><thead><tr>{headers.map(header => <th key={header}>{header}</th>)}</tr></thead>{rows.length?<tbody>{rows.map((row,index)=><tr key={row.key||index}>{row.cells.map((cell,cellIndex)=><td key={cellIndex}>{cell}</td>)}</tr>)}</tbody>:<tbody><tr><td colSpan={headers.length} className="table-empty">{empty}</td></tr></tbody>}</table></div>;
}
function LoadState({ loading, error, retry, children }) {
  if (loading) return <div className="load-skeletons" aria-label="Loading"><span/><span/><span/></div>;
  if (error) return <ErrorState onRetry={retry}>{error}</ErrorState>;
  return children;
}
const dateOf=value=>value?.toDate?value.toDate():value?new Date(value):null;
const dateText=value=>{const date=dateOf(value);return date&&Number.isFinite(date.getTime())?new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(date):'—';};
const dueLabel=(value,now=new Date())=>{const date=dateOf(value);if(!date||!Number.isFinite(date.getTime()))return'Deadline unavailable';if(date<now)return'Overdue';if(date.toDateString()===now.toDateString())return'Due today';return'Upcoming';};
const errorText=error=>error?.code==='permission-denied'?'Your account is not authorized to view this data.':error?.code==='failed-precondition'?`Firestore query failed: ${error.message}`:error?.code==='unavailable'||error?.code==='deadline-exceeded'||error?.code==='network-request-failed'?'Could not reach Firestore. Check your connection and retry.':error?.message||'Could not load live Firestore data.';
function AssignmentList({rows,base}){
  if(!rows.length)return <EmptyState icon={FileClock} title="No assignments available">Published work will appear here when it matches your academic profile.</EmptyState>;
  return <div className="assignment-list">{rows.map(row=>{const label=row.studentStatus||(row.status==='closed'?'Closed':row.status==='draft'?'Draft':dueLabel(row.deadline));const tone=label==='Overdue'||label==='Missed'?'rose':label==='Due today'||label==='Draft'?'amber':label==='Closed'?'blue':'green';return <Link className="assignment-row assignment-link-row" to={`${base}/${row.id}`} key={row.id}><span className="course-icon"><BookOpen size={16}/></span><span className="assignment-main"><strong>{row.title}</strong><small>{row.subjectName||'Subject'} · {row.academicYear} · Semester {row.semester}</small></span><span className="assignment-due"><small>Due {dateText(row.deadline)}</small><Badge tone={tone}>{label}</Badge></span><ArrowRight size={15} className="row-arrow"/></Link>;})}</div>;
}

export function StudentDashboard() {
  const { user } = useAuth();
  const [data, setData] = useState({ assignments: [], subjects: [], analytics: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = (isCurrent = () => true) => {
    setLoading(true); setError('');
    Promise.all([loadStudentDashboardSnapshot(user), listSubjectsForStudent(user)])
      .then(([snapshot, subjects]) => { if (isCurrent()) setData({ ...snapshot, subjects }); })
      .catch(err => { if (isCurrent()) setError(errorText(err)); })
      .finally(() => { if (isCurrent()) setLoading(false); });
  };
  const retry = () => load();
  useEffect(() => {
    let cancelled = false;
    load(() => !cancelled);
    return () => { cancelled = true; };
  }, [user.uid, user.departmentId, user.year, user.semester]);
  useEffect(() => { const refresh = () => load(); window.addEventListener('assigntrack:submission-updated', refresh); return () => window.removeEventListener('assigntrack:submission-updated', refresh); }, [user.uid, user.departmentId, user.year, user.semester]);
  const analytics = data.analytics;
  const active = data.assignments.filter(item => item.status === 'published' && dateOf(item.deadline) >= new Date());
  const weekEnd = new Date(); weekEnd.setDate(weekEnd.getDate() + 7);
  const dueWeek = active.filter(item => dateOf(item.deadline) <= weekEnd).length;
  const firstName = user.name?.trim().split(/\s+/)[0] || 'Student';
  return <>
    <SectionHeading eyebrow="STUDENT WORKSPACE" title={`Welcome, ${firstName}.`} description="Your current subjects, assignment progress, and released results." action={<Link className="button button-primary" to="/student/assignments">View assignments <ArrowRight size={15}/></Link>} />
    <LoadState loading={loading} error={error} retry={retry}>{analytics && <>
      <h2 className="analytics-section-title">Assignment progress</h2>
      <MetricGrid items={[
        { label: 'Total assignments', value: analytics.totalAssignments, note: 'Published for your current academic profile' },
        { label: 'Submitted', value: analytics.submittedAssignments, note: 'Includes evaluated submissions' },
        { label: 'Pending', value: analytics.pendingAssignments, note: 'Not submitted and not yet overdue' },
        { label: 'Overdue', value: analytics.overdueAssignments, note: 'Deadline passed without a submission' },
      ]} />
      <MetricGrid items={[
        { label: 'On-time submissions', value: analytics.onTimeSubmissions, note: 'Recorded as not late' },
        { label: 'Late submissions', value: analytics.lateSubmissions, note: 'Recorded as late' },
        { label: 'Average marks', value: analytics.overallAverageMarks === null ? '—' : analytics.overallAverageMarks.toFixed(1), note: `${analytics.releasedEvaluationCount} released evaluations` },
        { label: 'Average percentage', value: analytics.overallAveragePercentage === null ? '—' : `${analytics.overallAveragePercentage.toFixed(1)}%`, note: 'Released evaluations only' },
      ]} />
      <AnalyticsBarList title="Subject-wise performance" description="Average percentage across released evaluations in each subject." items={analytics.subjects.map(item => ({ id: item.subjectId, label: item.subjectName, detail: `${item.averageMarks.toFixed(1)} average marks · ${item.evaluatedAssignments} evaluated`, percentage: item.averagePercentage }))} />
      <div className="content-grid"><UpcomingDeadlinesWidget items={data.assignments} role="student" calendarHref="/student/calendar"/><section className="panel assignments-panel"><div className="panel-heading"><div><h2>Your subjects</h2><p>{user.year} · Semester {user.semester}</p></div><Link to="/student/subjects">View all <ArrowRight size={14}/></Link></div>{data.subjects.length?<div className="subject-list">{data.subjects.slice(0,5).map(subject=><Link className="subject-list-row" key={subject.id} to={`/student/subjects/${subject.id}`}><span className="course-icon"><BookOpen size={16}/></span><span><strong>{subject.subjectName}</strong><small>{subject.subjectCode} · Semester {subject.semester}</small></span><ArrowRight size={15}/></Link>)}</div>:<EmptyState icon={BookOpen} title="No matching subjects">Active subjects for your department and term will appear here.</EmptyState>}</section></div>
    </>}</LoadState>
  </>;
}

export function StudentDeadlines(){const{user}=useAuth();const[rows,setRows]=useState([]);const[loading,setLoading]=useState(true);const[error,setError]=useState('');const load=()=>{setLoading(true);setError('');listStudentAssignments(user).then(async assignments=>{const statuses=await getStudentAssignmentStatuses(user.uid,assignments);setRows(assignments.map(item=>({...item,studentStatus:statuses[item.id]?.status})));}).catch(err=>setError(errorText(err))).finally(()=>setLoading(false));};useEffect(load,[user.uid,user.departmentId,user.year,user.semester]);useEffect(()=>{const refresh=()=>load();window.addEventListener('assigntrack:submission-updated',refresh);return()=>window.removeEventListener('assigntrack:submission-updated',refresh);},[user.uid,user.departmentId,user.year,user.semester]);return <><SectionHeading eyebrow="PLAN AHEAD" title="Upcoming deadlines" description="Published assignments matched to your current academic profile."/><section className="panel assignments-panel full-panel"><div className="panel-heading"><div><h2>Assignment deadlines</h2><p>{rows.length} published assignment{rows.length===1?'':'s'}</p></div></div><LoadState loading={loading} error={error} retry={load}><AssignmentList rows={rows} base="/student/assignments"/></LoadState></section></>;}

export function FacultyDashboard() {
  const { user } = useAuth();
  const [data, setData] = useState({ assignments: [], subjects: [], analytics: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = async (isCurrent = () => true) => {
    setLoading(true); setError('');
    try {
      const [assignments, subjects] = await Promise.all([listFacultyAssignments(user.uid), listSubjectsForFaculty(user.uid, user.departmentId)]);
      const analytics = await loadFacultyDashboardAnalytics(user, assignments);
      if (isCurrent()) setData({ assignments, subjects, analytics });
    } catch (issue) { if (isCurrent()) setError(errorText(issue)); }
    finally { if (isCurrent()) setLoading(false); }
  };
  const retry = () => load();
  useEffect(() => {
    let cancelled = false;
    void load(() => !cancelled);
    return () => { cancelled = true; };
  }, [user.uid, user.departmentId]);
  const name = user.name?.trim().split(/\s+/)[0] || 'Faculty';
  return <>
    <SectionHeading eyebrow="FACULTY WORKSPACE" title={`Welcome, ${name}.`} description="Assignment activity, submissions, and released evaluation progress." action={<Link className="button button-primary" to="/faculty/subjects"><BookOpen size={16}/> Browse subjects</Link>} />
    <LoadState loading={loading} error={error} retry={retry}>{data.analytics && <>
      <MetricGrid items={[
        { label: 'Assignments created', value: data.analytics.totalAssignments, note: 'Assignments you own' },
        { label: 'Published', value: data.analytics.publishedAssignments, note: 'Visible to matching students' },
        { label: 'Drafts', value: data.analytics.draftAssignments, note: 'Not published' },
        { label: 'Submissions received', value: data.analytics.totalSubmissions, note: 'Across your assignments' },
      ]} />
      <MetricGrid items={[
        { label: 'Pending evaluations', value: data.analytics.pendingEvaluations, note: 'No released evaluation yet' },
        { label: 'Completed evaluations', value: data.analytics.completedEvaluations, note: 'Released results only' },
        { label: 'Evaluation completion', value: `${data.analytics.evaluationCompletionPercentage.toFixed(1)}%`, note: 'Released / submissions received' },
      ]} />
      <AnalyticsBarList title="Assignment-wise average marks" description="Average marks from released evaluations only; draft results are excluded." items={data.analytics.assignmentAverages.map(item => ({ id: item.assignmentId, label: item.title, detail: `${item.averageMarks.toFixed(1)} / ${item.maxMarks} average · ${item.evaluatedCount} released`, percentage: item.averagePercentage }))} />
      <div className="content-grid"><section className="panel assignments-panel"><div className="panel-heading"><div><h2>Recent assignments</h2><p>Your Firestore assignment records</p></div><Link to="/faculty/assignments">Manage all <ArrowRight size={14}/></Link></div><AssignmentList rows={data.assignments.slice(0,5)} base="/faculty/assignments"/></section><section className="panel assignments-panel"><div className="panel-heading"><div><h2>Available subjects</h2><p>Active catalog in your registered department</p></div><Link to="/faculty/subjects">Explore <ArrowRight size={14}/></Link></div>{data.subjects.length?<div className="subject-list">{data.subjects.slice(0,5).map(subject=><Link className="subject-list-row" to={`/faculty/subjects/${subject.id}`} key={subject.id}><span className="course-icon"><BookOpen size={16}/></span><span><strong>{subject.subjectName}</strong><small>{subject.subjectCode} · {subject.academicYear} · Semester {subject.semester}</small></span><ArrowRight size={15}/></Link>)}</div>:<EmptyState icon={BookOpen} title="No active subjects">Subjects for your department will appear here.</EmptyState>}</section></div>
    </>}</LoadState>
  </>;
}

export function AdminDashboard() {
  const [data, setData] = useState({ users: [], departments: [], subjects: [], assignments: [], submissions: [], evaluations: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = (isCurrent = () => true) => {
    setLoading(true); setError('');
    Promise.all([
      ...['users', 'departments', 'subjects', 'assignments'].map(name => getDocs(collection(db, name))),
      listAdminSubmissions(), listAdminEvaluations()
    ]).then(([users, departments, subjects, assignments, submissions, evaluations]) => {
      if (isCurrent()) setData({
        users: users.docs.map(record => ({ id: record.id, ...record.data() })),
        departments: departments.docs.map(record => ({ id: record.id, ...record.data() })),
        subjects: subjects.docs.map(record => ({ id: record.id, ...record.data() })),
        assignments: assignments.docs.map(record => ({ id: record.id, ...record.data() })),
        submissions, evaluations,
      });
    }).catch(issue => { if (isCurrent()) setError(errorText(issue)); })
      .finally(() => { if (isCurrent()) setLoading(false); });
  };
  const retry = () => load();
  useEffect(() => {
    let cancelled = false;
    load(() => !cancelled);
    return () => { cancelled = true; };
  }, []);
  const pending = data.users.filter(item => item.role === 'faculty' && item.status === 'pending');
  const departments = data.departments.filter(item => item.active === true);
  const subjects = data.subjects.filter(item => item.active === true);
  const metrics = calculateAdminAnalytics(data);
  const assignmentStatuses = [
    { key: 'published', label: 'Published', tone: 'published' },
    { key: 'draft', label: 'Draft', tone: 'draft' },
    { key: 'closed', label: 'Closed', tone: 'closed' },
  ].map(item => ({ ...item, count: data.assignments.filter(assignment => assignment.status === item.key).length }));
  const assignmentStatusTotal = assignmentStatuses.reduce((total, item) => total + item.count, 0);
  const subjectCounts = departments.map(department => ({ department, count: subjects.filter(subject => subject.departmentId === department.id).length })).sort((a, b) => b.count - a.count);
  return <>
    <SectionHeading eyebrow="CAMPUS OVERVIEW" title="Welcome to AssignTrack" description="A live view of people, academic structure, and coursework across your institution." action={<Link className="button button-outline" to="/admin/departments"><Building2 size={15}/> Manage departments</Link>} />
    <LoadState loading={loading} error={error} retry={retry}>{<>
      <MetricGrid items={[
        { label: 'Departments', value: metrics.departmentCount, note: `${metrics.activeDepartmentCount} active` },
        { label: 'Active students', value: metrics.activeStudentCount, note: 'Active student profiles' },
        { label: 'Active faculty', value: metrics.activeFacultyCount, note: 'Approved faculty profiles' },
        { label: 'Assignments', value: metrics.assignmentCount, note: 'All platform assignment records' },
        { label: 'Submissions', value: metrics.submissionCount, note: 'Stored submission records' },
        { label: 'Released evaluations', value: metrics.releasedEvaluationCount, note: 'Draft evaluations excluded' },
      ]} />
      <div className="content-grid admin-overview-grid">
        <section className="panel assignments-panel"><div className="panel-heading"><div><h2>Faculty approvals</h2><p>Registration requests awaiting review</p></div><Link to="/admin/approvals">Review queue <ArrowRight size={14}/></Link></div>{pending.length?<Table headers={['FACULTY','DEPARTMENT','REGISTERED']} rows={pending.slice(0,6).map(item=>({key:item.id,cells:[<><strong>{item.name}</strong><small>{item.email}</small></>,item.departmentId||'—',dateText(item.createdAt)]}))}/>:<EmptyState icon={ShieldCheck} title="No pending approvals">New faculty requests will appear here.</EmptyState>}</section>
        <section className="panel assignments-panel"><div className="panel-heading"><div><h2>Assignment status</h2><p>Current records by publishing state</p></div></div>{assignmentStatusTotal?<div className="status-overview"><div className="status-bar" role="img" aria-label={assignmentStatuses.map(item=>`${item.count} ${item.label.toLowerCase()}`).join(', ')}>{assignmentStatuses.map(item=><span key={item.key} className={`status-segment ${item.tone}`} style={{width:`${item.count/assignmentStatusTotal*100}%`}}/>)}</div>{assignmentStatuses.map(item=><div className="status-overview-row" key={item.key}><span><i className={`status-dot ${item.tone}`}/>{item.label}</span><strong>{item.count}</strong></div>)}</div>:<EmptyState icon={FileClock} title="No assignment records">Assignment status will appear here when coursework is created.</EmptyState>}</section>
        <section className="panel assignments-panel"><div className="panel-heading"><div><h2>Department activity</h2><p>Assignments, submissions, and faculty evaluation progress</p></div></div>{metrics.departmentStats.length?<Table headers={['DEPARTMENT','ASSIGNMENTS','SUBMISSIONS','RELEASED','PENDING','COMPLETE']} rows={metrics.departmentStats.map(item=>({key:item.departmentId,cells:[item.departmentName,item.assignmentCount,item.submissionCount,item.completedEvaluations,item.pendingEvaluations,`${item.evaluationCompletionPercentage.toFixed(1)}%`]}))}/>:<EmptyState icon={Building2} title="No departments">Department activity will appear when departments are created.</EmptyState>}</section>
        <section className="panel assignments-panel"><div className="panel-heading"><div><h2>Departments</h2><p>Active departments and subject counts</p></div><Link to="/admin/departments">Manage <ArrowRight size={14}/></Link></div>{subjectCounts.length?<div className="department-overview-list">{subjectCounts.slice(0,6).map(({department,count})=><div className="department-overview-row" key={department.id}><span><strong>{department.name}</strong><small>{department.code||'Department'}</small></span><b>{count}<small>{count===1?'subject':'subjects'}</small></b></div>)}</div>:<EmptyState icon={Building2} title="No active departments">Create or activate a department to get started.</EmptyState>}</section>
      </div>
    </>}</LoadState>
  </>;
}

export function AdminApprovals(){
  const[rows,setRows]=useState([]);const[departments,setDepartments]=useState([]);const[loading,setLoading]=useState(true);const[error,setError]=useState('');const[busy,setBusy]=useState('');const[decision,setDecision]=useState(null);
  const load=()=>{setLoading(true);setError('');Promise.all([getDocs(collection(db,'users')),listDepartments()]).then(([users,depts])=>{setRows(users.docs.map(doc=>({uid:doc.id,...doc.data()})).filter(user=>user.role==='faculty'&&user.status==='pending'));setDepartments(depts);}).catch(err=>setError(errorText(err))).finally(()=>setLoading(false));};useEffect(load,[]);
  const confirmDecision=async()=>{if(!decision)return;setBusy(decision.uid);setError('');try{await decideFacultyRegistration(decision.uid,decision.status);setDecision(null);await load();}catch(err){setError(errorText(err));}finally{setBusy('');}};const deptName=id=>departments.find(item=>item.id===id)?.name||id||'—';
  return <><SectionHeading eyebrow="ACCESS MANAGEMENT" title="Faculty approvals" description="Review faculty registrations before granting workspace access."/><section className="panel assignments-panel full-panel"><div className="panel-heading"><div><h2>Pending requests</h2><p>{rows.length} faculty profile{rows.length===1?'':'s'} awaiting review</p></div></div><LoadState loading={loading} error={error} retry={load}>{rows.length?<Table headers={['FACULTY','FACULTY ID','DEPARTMENT','REGISTERED','ACTIONS']} rows={rows.map(user=>({key:user.uid,cells:[<><strong>{user.name}</strong><small>{user.email}</small></>,user.facultyId||'—',deptName(user.departmentId),dateText(user.createdAt),<div className="row-actions"><button className="button button-primary button-sm" disabled={!!busy} onClick={()=>setDecision({uid:user.uid,name:user.name,status:'approved'})}><Check size={14}/> Approve</button><button className="button button-outline button-sm" disabled={!!busy} onClick={()=>setDecision({uid:user.uid,name:user.name,status:'rejected'})}>Decline</button></div>]}))}/>:<EmptyState icon={ShieldCheck} title="No faculty requests">There are no registrations waiting for review.</EmptyState>}</LoadState></section><ConfirmDialog open={!!decision} title={decision?.status==='approved'?'Approve faculty account?':'Decline faculty registration?'} confirmLabel={decision?.status==='approved'?'Approve account':'Decline request'} tone={decision?.status==='rejected'?'danger':'primary'} busy={!!busy} onCancel={()=>setDecision(null)} onConfirm={confirmDecision}>{decision?.status==='approved'?`${decision?.name} will receive access to the faculty workspace.`:`${decision?.name}'s faculty request will be marked as declined.`}</ConfirmDialog></>;
}

export function AdminUsers(){
  const[rows,setRows]=useState([]);const[departments,setDepartments]=useState([]);const[search,setSearch]=useState('');const[roleFilter,setRoleFilter]=useState('all');const[departmentFilter,setDepartmentFilter]=useState('all');const[statusFilter,setStatusFilter]=useState('all');const[loading,setLoading]=useState(true);const[error,setError]=useState('');
  const load=()=>{setLoading(true);setError('');Promise.all([getDocs(collection(db,'users')),listDepartments()]).then(([users,depts])=>{setRows(users.docs.map(doc=>({uid:doc.id,...doc.data()})));setDepartments(depts);}).catch(err=>setError(errorText(err))).finally(()=>setLoading(false));};useEffect(load,[]);
  const visible=useMemo(()=>rows.filter(user=>(roleFilter==='all'||user.role===roleFilter)&&(departmentFilter==='all'||user.departmentId===departmentFilter)&&(statusFilter==='all'||user.status===statusFilter)&&`${user.name||''} ${user.email||''} ${user.facultyId||''} ${user.rollNumber||''}`.toLowerCase().includes(search.toLowerCase())),[rows,roleFilter,departmentFilter,statusFilter,search]);const deptName=id=>departments.find(item=>item.id===id)?.name||id||'—';
  return <><SectionHeading eyebrow="PEOPLE & ACCESS" title="User management" description="Search registered profiles and narrow the list by role, department, and status."/><div className="department-toolbar user-toolbar"><label className="search-box"><Users size={16}/><input aria-label="Search users" placeholder="Search by name, email, or ID…" value={search} onChange={event=>setSearch(event.target.value)}/></label><select aria-label="Filter by role" value={roleFilter} onChange={event=>setRoleFilter(event.target.value)}><option value="all">All roles</option><option value="student">Students</option><option value="faculty">Faculty</option><option value="admin">Admins</option></select><select aria-label="Filter by department" value={departmentFilter} onChange={event=>setDepartmentFilter(event.target.value)}><option value="all">All departments</option>{departments.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select><select aria-label="Filter by status" value={statusFilter} onChange={event=>setStatusFilter(event.target.value)}><option value="all">All statuses</option><option value="active">Active</option><option value="approved">Approved</option><option value="pending">Pending</option><option value="rejected">Rejected</option></select><span className="result-count">{visible.length} profile{visible.length===1?'':'s'}</span></div><section className="panel assignments-panel full-panel"><div className="panel-heading"><div><h2>Registered users</h2><p>Profiles are managed through existing registration and approval workflows.</p></div></div><LoadState loading={loading} error={error} retry={load}>{visible.length?<Table headers={['USER','ROLE','DEPARTMENT','STATUS']} rows={visible.map(user=>({key:user.uid,cells:[<><strong>{user.name||'Unnamed profile'}</strong><small>{user.email||user.uid}</small></>,user.role||'—',deptName(user.departmentId),<Badge tone={user.status==='active'||user.status==='approved'?'green':user.status==='rejected'?'rose':'amber'}>{user.status||'Unknown'}</Badge>]}))}/>:<EmptyState icon={Users} title={rows.length?'No matching users':'No registered users'}>{rows.length?'Try changing your search or filters.':'Registered profiles will appear here.'}</EmptyState>}</LoadState></section></>;
}
