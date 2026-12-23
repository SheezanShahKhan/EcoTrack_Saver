import { useState } from 'react';
import { NavLink, Outlet, Link, useNavigate } from 'react-router-dom';
import { LayoutDashboard, FilePlus2, ListChecks, Truck, Bell, User, LogOut, Menu, X, Users, Trash2, BarChart3, Settings, Map, CheckCircle2, ClipboardList, Recycle, Container } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/NotificationContext';
import { useOffline } from '../context/OfflineContext';
import OfflineBanner from '../components/OfflineBanner';

const NAV = {
  citizen: [['/citizen', 'Dashboard', LayoutDashboard, true], ['/citizen/report', 'Report waste', FilePlus2], ['/citizen/complaints', 'My complaints', ListChecks], ['/citizen/pickups', 'Pickup requests', Truck], ['/citizen/notifications', 'Notifications', Bell], ['/citizen/profile', 'Profile', User]],
  collector: [['/collector', 'Dashboard', LayoutDashboard, true], ['/collector/queue', 'Priority queue', ListChecks], ['/collector/tasks', 'Assigned tasks', ClipboardList], ['/collector/pickups', 'Pickups', Truck], ['/collector/map', 'Location map', Map], ['/collector/completed', 'Completed', CheckCircle2], ['/collector/notifications', 'Notifications', Bell], ['/collector/profile', 'Profile', User]],
  admin: [['/admin', 'Dashboard', LayoutDashboard, true], ['/admin/incidents', 'Incidents', ClipboardList], ['/admin/complaints', 'Complaints', ListChecks], ['/admin/assign', 'Assign collectors', Truck], ['/admin/bins', 'Smart bins', Container], ['/admin/analytics', 'Analytics', BarChart3], ['/admin/users', 'Users', Users], ['/admin/collectors', 'Collectors', Trash2], ['/admin/pickups', 'Pickups', ClipboardList], ['/admin/notifications', 'Notifications', Bell], ['/admin/settings', 'Settings', Settings]],
};
export default function DashboardLayout() {
  const { user, logout } = useAuth(); const { unread } = useRealtime(); const { queued } = useOffline(); const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const handleLogout = () => {
    if (queued > 0 && !window.confirm(`${queued} unsynced completion(s) will be lost. Log out anyway?`)) return;
    logout(); nav('/');
  };
  const items = NAV[user.role];
  const links = (
    <nav className="flex flex-col gap-1 p-3" aria-label="Main">
      {items.map(([to, label, Icon, end]) => (
        <NavLink key={to} to={to} end={end} onClick={() => setOpen(false)}
          className={({ isActive }) => `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${isActive ? 'bg-eco text-white shadow-sm' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}>
          <Icon className="h-4 w-4" />{label}
          {label === 'Notifications' && unread > 0 && <span className="ml-auto rounded-full bg-accent px-2 text-xs font-bold text-navy">{unread}</span>}
        </NavLink>
      ))}
    </nav>
  );
  return (
    <div className="min-h-screen lg:flex">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col bg-navy lg:flex">
        <Link to="/" className="flex items-center gap-2 px-6 py-5 text-lg font-bold text-white"><Recycle className="h-6 w-6 text-eco" />EcoTrack</Link>
        <div className="flex-1 overflow-y-auto">{links}</div>
        <button onClick={handleLogout} className="m-3 flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-slate-300 hover:bg-white/10"><LogOut className="h-4 w-4" />Log out</button>
      </aside>
      {open && <div className="fixed inset-0 z-40 bg-navy/60 lg:hidden" onClick={() => setOpen(false)}>
        <aside className="h-full w-64 bg-navy" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center justify-between px-6 py-5 text-lg font-bold text-white"><span className="flex items-center gap-2"><Recycle className="h-6 w-6 text-eco" />EcoTrack</span><button aria-label="Close menu" onClick={() => setOpen(false)}><X className="h-5 w-5" /></button></div>
          {links}
        </aside></div>}
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white/80 px-4 py-3 backdrop-blur-xl sm:px-8">
          <button className="btn-ghost btn-sm lg:hidden" aria-label="Open menu" onClick={() => setOpen(true)}><Menu className="h-4 w-4" /></button>
          <p className="hidden text-sm text-slate-500 lg:block">Signed in as <span className="font-semibold text-navy">{user.name}</span> · {user.role}</p>
          <div className="flex items-center gap-2">
            <OfflineBanner />
            <Link to={`/${user.role}/notifications`} className="btn-ghost btn-sm relative" aria-label={`Notifications, ${unread} unread`}><Bell className="h-4 w-4" />{unread > 0 && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-accent" />}</Link>
            <button onClick={handleLogout} className="btn-ghost btn-sm lg:hidden" aria-label="Log out"><LogOut className="h-4 w-4" /></button>
          </div>
        </header>
        <main className="mx-auto max-w-7xl p-4 sm:p-8"><Outlet /></main>
      </div>
    </div>
  );
}
