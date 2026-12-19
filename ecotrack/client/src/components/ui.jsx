import { Link } from 'react-router-dom';
import { Loader2, Inbox, AlertCircle } from 'lucide-react';
import { STATUS_STYLE } from '../utils/format';

export const Badge = ({ children, tone }) => (
  <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${STATUS_STYLE[tone || children] || 'bg-slate-100 text-slate-600 ring-slate-200'}`}>{children}</span>
);
export const Spinner = ({ label = 'Loading…' }) => (
  <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500" role="status"><Loader2 className="h-4 w-4 animate-spin" />{label}</div>
);
export const ErrorBox = ({ message, onRetry }) => (
  <div className="card flex items-center gap-3 border-red-200 bg-red-50 p-4 text-sm text-red-700" role="alert">
    <AlertCircle className="h-5 w-5 shrink-0" /><span className="flex-1">{message}</span>
    {onRetry && <button className="btn-ghost btn-sm" onClick={onRetry}>Retry</button>}
  </div>
);
export const Empty = ({ title, hint, action }) => (
  <div className="card flex flex-col items-center gap-2 px-6 py-14 text-center">
    <div className="rounded-2xl bg-slate-100 p-3 text-slate-400"><Inbox className="h-6 w-6" /></div>
    <p className="font-semibold text-navy">{title}</p>
    {hint && <p className="max-w-sm text-sm text-slate-500">{hint}</p>}
    {action && <Link to={action.to} className="btn-primary mt-2">{action.label}</Link>}
  </div>
);
export const PageHeader = ({ title, subtitle, children }) => (
  <div className="flex flex-wrap items-end justify-between gap-3">
    <div><h1 className="text-2xl font-bold">{title}</h1>{subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}</div>
    <div className="flex flex-wrap gap-2">{children}</div>
  </div>
);
export const StatCard = ({ icon: Icon, label, value, tone = 'text-eco bg-eco-light', hint }) => (
  <div className="card p-5">
    <div className="flex items-center justify-between">
      <p className="text-sm text-slate-500">{label}</p>
      <span className={`rounded-xl p-2 ${tone}`}><Icon className="h-4 w-4" /></span>
    </div>
    <p className="mt-3 text-3xl font-bold tracking-tight text-navy">{value ?? '—'}</p>
    {hint && <p className="mt-1 text-xs text-slate-400">{hint}</p>}
  </div>
);
export const Modal = ({ open, onClose, title, children, wide }) => !open ? null : (
  <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy/50 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
    <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}
      className={`card max-h-[92vh] w-full overflow-y-auto rounded-b-none p-5 sm:rounded-b-2xl ${wide ? 'max-w-3xl' : 'max-w-lg'}`}>
      <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-bold">{title}</h2><button className="btn-ghost btn-sm" onClick={onClose}>Close</button></div>
      {children}
    </div>
  </div>
);
