export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const fmtDateTime = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—');
export const CATEGORIES = ['Plastic', 'Paper', 'Metal', 'Glass', 'Organic', 'E-waste', 'Mixed Waste'];
export const STEPS = ['Pending', 'Under Review', 'Approved', 'Assigned', 'In Progress', 'Completed'];
export const STATUS_STYLE = {
  Pending: 'bg-amber-50 text-amber-700 ring-amber-200', 'Under Review': 'bg-sky-50 text-sky-700 ring-sky-200',
  Approved: 'bg-emerald-50 text-emerald-700 ring-emerald-200', Assigned: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  Accepted: 'bg-indigo-50 text-indigo-700 ring-indigo-200', 'In Progress': 'bg-cyan-50 text-cyan-700 ring-cyan-200',
  Completed: 'bg-green-100 text-green-800 ring-green-200', Rejected: 'bg-red-50 text-red-700 ring-red-200',
  'Pending Verification': 'bg-violet-50 text-violet-700 ring-violet-200', Reopened: 'bg-rose-50 text-rose-700 ring-rose-200',
  High: 'bg-red-50 text-red-700 ring-red-200', Medium: 'bg-amber-50 text-amber-700 ring-amber-200', Low: 'bg-slate-100 text-slate-600 ring-slate-200',
  Empty: 'bg-slate-100 text-slate-600 ring-slate-200', Normal: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  'Almost Full': 'bg-amber-50 text-amber-700 ring-amber-200', Full: 'bg-red-50 text-red-700 ring-red-200', Scheduled: 'bg-indigo-50 text-indigo-700 ring-indigo-200', Cancelled: 'bg-slate-100 text-slate-600 ring-slate-200',
};
export const CHART_COLORS = ['#16A34A', '#06B6D4', '#0F172A', '#F59E0B', '#84CC16', '#8B5CF6', '#94A3B8'];
export const directionsUrl = (lat, lng) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
