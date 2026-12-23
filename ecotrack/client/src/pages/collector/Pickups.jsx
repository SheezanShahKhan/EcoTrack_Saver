import { useState } from 'react';
import toast from 'react-hot-toast';
import useFetch from '../../hooks/useFetch';
import api, { errMsg } from '../../services/api';
import { Spinner, ErrorBox, Empty, PageHeader, Badge } from '../../components/ui';
import { fmtDate } from '../../utils/format';

export default function Pickups() {
  const { data, loading, error, reload } = useFetch('/collector/pickups');
  const [busyId, setBusyId] = useState(null);

  const complete = async (id) => {
    setBusyId(id);
    try {
      await api.patch(`/collector/pickups/${id}/complete`, {});
      toast.success('Pickup marked completed');
      reload();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusyId(null);
    }
  };

  if (loading) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;

  const pickups = data?.pickups || [];

  return (
    <div className="page">
      <PageHeader title="Assigned pickups" subtitle="Scheduled doorstep pickup requests assigned to you." />
      {!pickups.length ? (
        <Empty title="No pickups assigned" hint="Scheduled pickup requests assigned to you will appear here." />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {pickups.map((p) => (
            <div key={p._id} className="card space-y-2 p-4">
              <div className="flex items-center justify-between">
                <p className="font-semibold text-navy">{p.wasteType}</p>
                <Badge>{p.status}</Badge>
              </div>
              <p className="text-sm text-slate-600">{p.address}</p>
              <p className="text-xs text-slate-400">
                Citizen: {p.citizen?.name || '—'} {p.citizen?.phone && `(${p.citizen.phone})`} · Preferred {fmtDate(p.preferredDate)}
              </p>
              {p.status === 'Scheduled' && (
                <button className="btn-primary btn-sm" disabled={busyId === p._id} onClick={() => complete(p._id)}>
                  Mark completed
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
