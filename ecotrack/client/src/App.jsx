import { Routes, Route, Navigate } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute';
import DashboardLayout from './layouts/DashboardLayout';
import Landing from './pages/public/Landing';
import AboutPage from './pages/public/About';
import HowItWorksPage from './pages/public/HowItWorksPage';
import Accountability from './pages/public/Accountability';
import Auth from './pages/public/Auth';
import Notifications from './pages/shared/Notifications';
import Profile from './pages/shared/Profile';
import ComplaintDetail from './pages/shared/ComplaintDetail';
import CitizenDashboard from './pages/citizen/Dashboard';
import ReportWaste from './pages/citizen/ReportWaste';
import MyComplaints from './pages/citizen/Complaints';
import Pickups from './pages/citizen/Pickups';
import CollectorDashboard from './pages/collector/Dashboard';
import { AssignedTasks, CompletedTasks } from './pages/collector/Tasks';
import TaskDetails from './pages/collector/TaskDetails';
import CollectorMap from './pages/collector/MapPage';
import CollectorQueue from './pages/collector/Queue';
import CollectorPickups from './pages/collector/Pickups';
import AdminDashboard from './pages/admin/Dashboard';
import AdminComplaints from './pages/admin/Complaints';
import AdminIncidents from './pages/admin/Incidents';
import Bins from './pages/admin/Bins';
import Analytics from './pages/admin/Analytics';
import Users from './pages/admin/Users';
import Collectors from './pages/admin/Collectors';
import AdminPickups from './pages/admin/Pickups';
import Settings from './pages/admin/Settings';

const Shell = ({ role }) => (<ProtectedRoute roles={[role]}><DashboardLayout /></ProtectedRoute>);
export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} /><Route path="/about" element={<AboutPage />} /><Route path="/how-it-works" element={<HowItWorksPage />} /><Route path="/accountability" element={<Accountability />} />
      <Route path="/login" element={<Auth mode="login" />} /><Route path="/register" element={<Auth mode="register" />} />
      <Route path="/citizen" element={<Shell role="citizen" />}>
        <Route index element={<CitizenDashboard />} /><Route path="report" element={<ReportWaste />} /><Route path="complaints" element={<MyComplaints />} /><Route path="complaints/:id" element={<ComplaintDetail />} />
        <Route path="pickups" element={<Pickups />} /><Route path="notifications" element={<Notifications />} /><Route path="profile" element={<Profile />} />
      </Route>
      <Route path="/collector" element={<Shell role="collector" />}>
        <Route index element={<CollectorDashboard />} /><Route path="queue" element={<CollectorQueue />} /><Route path="tasks" element={<AssignedTasks />} /><Route path="tasks/:id" element={<TaskDetails />} /><Route path="pickups" element={<CollectorPickups />} /><Route path="map" element={<CollectorMap />} />
        <Route path="completed" element={<CompletedTasks />} /><Route path="notifications" element={<Notifications />} /><Route path="profile" element={<Profile />} />
      </Route>
      <Route path="/admin" element={<Shell role="admin" />}>
        <Route index element={<AdminDashboard />} /><Route path="incidents" element={<AdminIncidents />} /><Route path="complaints" element={<AdminComplaints />} /><Route path="complaints/:id" element={<AdminComplaints />} />
        <Route path="assign" element={<AdminComplaints preset={{ status: 'Approved', unassigned: true }} />} /><Route path="bins" element={<Bins />} /><Route path="analytics" element={<Analytics />} />
        <Route path="users" element={<Users />} /><Route path="collectors" element={<Collectors />} /><Route path="pickups" element={<AdminPickups />} /><Route path="notifications" element={<Notifications />} /><Route path="settings" element={<Settings />} /><Route path="profile" element={<Profile />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
