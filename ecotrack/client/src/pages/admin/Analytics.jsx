import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend, LineChart, Line } from 'recharts';
import useFetch from '../../hooks/useFetch';
import { Spinner, ErrorBox, PageHeader, Empty } from '../../components/ui';
import MapView from '../../components/MapView';
import { CHART_COLORS } from '../../utils/format';

const Card = ({ title, children }) => (<section className="card p-5"><h2 className="mb-4 font-semibold">{title}</h2><div className="h-72">{children}</div></section>);
export default function Analytics() {
  const { data, loading, error, reload } = useFetch('/admin/analytics');
  if (loading) return <Spinner />; if (error) return <ErrorBox message={error} onRetry={reload} />;
  const pointColor = (p) => (p.priority === 'High' ? '#DC2626' : p.status === 'Completed' ? '#16A34A' : '#F59E0B');
  return (
    <div className="page">
      <PageHeader title="Analytics" subtitle="Calculated from live database records." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Monthly complaints"><ResponsiveContainer><BarChart data={data.monthly}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" /><XAxis dataKey="month" tickLine={false} axisLine={false} /><YAxis allowDecimals={false} tickLine={false} axisLine={false} /><Tooltip cursor={{ fill: '#F1F5F9' }} /><Bar dataKey="complaints" fill="#16A34A" radius={[8, 8, 0, 0]} /></BarChart></ResponsiveContainer></Card>
        <Card title="Waste categories">{data.categories.length ? <ResponsiveContainer><PieChart><Pie data={data.categories} dataKey="value" nameKey="name" innerRadius={55} outerRadius={95} paddingAngle={2}>{data.categories.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}</Pie><Tooltip /><Legend /></PieChart></ResponsiveContainer> : <p className="pt-24 text-center text-sm text-slate-500">No categorised complaints yet.</p>}</Card>
        <Card title="Collection performance"><ResponsiveContainer><LineChart data={data.monthly}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" /><XAxis dataKey="month" tickLine={false} axisLine={false} /><YAxis allowDecimals={false} tickLine={false} axisLine={false} /><Tooltip /><Legend /><Line type="monotone" dataKey="complaints" name="Reported" stroke="#0F172A" strokeWidth={2.5} dot={false} /><Line type="monotone" dataKey="completed" name="Collected" stroke="#06B6D4" strokeWidth={2.5} dot={{ r: 3 }} /></LineChart></ResponsiveContainer></Card>
        <Card title="Top areas by complaints">{data.areas.length ? <ResponsiveContainer><BarChart data={data.areas} layout="vertical" margin={{ left: 20 }}><CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#E2E8F0" /><XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false} /><YAxis type="category" dataKey="name" width={110} tickLine={false} axisLine={false} /><Tooltip /><Bar dataKey="value" fill="#06B6D4" radius={[0, 8, 8, 0]} /></BarChart></ResponsiveContainer> : <p className="pt-24 text-center text-sm text-slate-500">Areas appear once reports include a detected address.</p>}</Card>
      </div>
      <section className="space-y-3"><h2 className="font-semibold">Complaint locations</h2><p className="text-xs text-slate-500">Red: high priority · Amber: open · Green: completed</p>
        {data.points.length ? <MapView height={460} markers={data.points.map((p) => ({ id: p._id, lat: p.capture.lat, lng: p.capture.lng, title: p.complaintId, subtitle: `${p.category} · ${p.status}`, color: pointColor(p), link: `/admin/complaints/${p._id}` }))} /> : <Empty title="No located complaints" hint="Complaints with GPS coordinates are plotted here." />}</section>
    </div>
  );
}
