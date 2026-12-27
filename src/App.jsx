import StudentHistoryPage from './pages/StudentHistoryPage';
import { Navigate, Route, Routes } from 'react-router-dom';
import DashboardLayout from './layouts/DashboardLayout';
import { AdminApprovals, AdminDashboard, AdminUsers, FacultyDashboard, StudentDashboard, StudentDeadlines } from './pages/DashboardPages';
import { AssignmentDetailsPage, AssignmentFormPage, FacultyAssignmentsPage, StudentAssignmentsPage } from './pages/AssignmentPages';
import AssignmentCalendarPage from './pages/AssignmentCalendarPage';
import FacultySubmissionsPage from './pages/FacultySubmissionsPage';
import DepartmentManagement from './pages/DepartmentManagement';
import { AdminSubjects, FacultySubjects, StudentSubjects, SubjectDetailsPage } from './pages/SubjectPages';
import { Landing, Login, PasswordReset, Pending, Register } from './pages/PublicPages';
import { PendingFacultyRoute, PublicOnly, RequireAuth } from './components/RouteGuards';

export default function App() {
  return <Routes>
    <Route path="/" element={<Landing/>}/>
    <Route path="/login" element={<PublicOnly><Login/></PublicOnly>}/>
    <Route path="/reset-password" element={<PasswordReset/>}/>
    <Route path="/register/student" element={<PublicOnly><Register role="student"/></PublicOnly>}/>
    <Route path="/register/faculty" element={<PublicOnly><Register role="faculty"/></PublicOnly>}/>
    <Route path="/faculty/pending" element={<PendingFacultyRoute><Pending/></PendingFacultyRoute>}/>
    <Route element={<RequireAuth role="faculty"/>}><Route path="/faculty" element={<DashboardLayout role="faculty"/>}><Route index element={<FacultyDashboard/>}/><Route path="subjects" element={<FacultySubjects/>}/><Route path="subjects/:subjectId" element={<SubjectDetailsPage role="faculty"/>}/><Route path="assignments" element={<FacultyAssignmentsPage/>}/><Route path="assignments/new" element={<AssignmentFormPage/>}/><Route path="assignments/:assignmentId" element={<AssignmentDetailsPage role="faculty"/>}/><Route path="submissions" element={<FacultySubmissionsPage/>}/><Route path="calendar" element={<AssignmentCalendarPage role="faculty"/>}/></Route></Route>
    <Route element={<RequireAuth role="student"/>}><Route path="/student" element={<DashboardLayout role="student"/>}><Route index element={<StudentDashboard/>}/><Route path="subjects" element={<StudentSubjects/>}/><Route path="subjects/:subjectId" element={<SubjectDetailsPage role="student"/>}/><Route path="assignments" element={<StudentAssignmentsPage/>}/><Route path="assignments/:assignmentId" element={<AssignmentDetailsPage role="student"/>}/><Route path="deadlines" element={<StudentDeadlines/>}/><Route path="calendar" element={<AssignmentCalendarPage role="student"/>}/><Route path="submissions" element={<StudentHistoryPage/>}/></Route></Route>
    <Route element={<RequireAuth role="admin"/>}><Route path="/admin" element={<DashboardLayout role="admin"/>}><Route index element={<AdminDashboard/>}/><Route path="departments" element={<DepartmentManagement/>}/><Route path="subjects" element={<AdminSubjects/>}/><Route path="approvals" element={<AdminApprovals/>}/><Route path="users" element={<AdminUsers/>}/><Route path="calendar" element={<AssignmentCalendarPage role="admin"/>}/></Route></Route>
    <Route path="*" element={<Navigate to="/" replace/>}/>
  </Routes>;
}
