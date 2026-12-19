import useFetch from '../../hooks/useFetch';
import { Spinner, ErrorBox, PageHeader, Badge } from '../../components/ui';
export default function Settings() {
  const { data, loading, error, reload } = useFetch('/admin/system');
  if (loading) return <Spinner />; if (error) return <ErrorBox message={error} onRetry={reload} />;
  const rows = [
    ['Image storage', data.storage === 'cloudinary' ? 'Cloudinary connected' : 'Local server folder (set CLOUDINARY_* to use Cloudinary)', data.storage === 'cloudinary'],
    ['AI classification', data.ai.configured ? 'External AI endpoint configured' : 'Demo mode: sample results, clearly labelled, not real AI', data.ai.configured],
    ['Smart bin data', data.binSimulator ? 'Simulator running for bins flagged Simulated' : 'Simulator disabled; bins update only via /api/bins/ingest', !data.binSimulator],
    ['Reverse geocoding', data.geocoder, true], ['Real-time notifications', 'Socket.IO', data.socket],
  ];
  return (
    <div className="page max-w-3xl"><PageHeader title="Settings" subtitle="Integration status reported by the server. Change these in server/.env." />
      <div className="card divide-y divide-slate-100">{rows.map(([k, v, ok]) => (<div key={k} className="flex items-center justify-between gap-4 p-4 text-sm"><div><p className="font-semibold">{k}</p><p className="text-slate-500">{v}</p></div><Badge tone={ok ? 'Normal' : 'Pending'}>{ok ? 'Live' : 'Demo / local'}</Badge></div>))}</div>
    </div>
  );
}
