import { useState } from 'react';
import { WifiOff, RefreshCw, AlertTriangle } from 'lucide-react';
import { useOffline } from '../context/OfflineContext';
import { Modal } from './ui';

export default function OfflineBanner() {
  const { online, items, queued, conflicts, syncNow, retry, discard } = useOffline();
  const [open, setOpen] = useState(false);

  if (online && queued === 0 && conflicts === 0) return null;
  const issueItems = items.filter((i) => ['conflict', 'failed'].includes(i.status));

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {!online && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
            <WifiOff className="h-3 w-3" />Offline
          </span>
        )}
        {queued > 0 && (
          <button type="button" onClick={syncNow} className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-semibold text-sky-800 hover:bg-sky-200">
            <RefreshCw className="h-3 w-3" />{queued} pending · Sync now
          </button>
        )}
        {conflicts > 0 && (
          <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-800 hover:bg-red-200">
            <AlertTriangle className="h-3 w-3" />{conflicts} failed upload(s)
          </button>
        )}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Offline upload issues">
        <div className="space-y-3 text-sm">
          {issueItems.map((item) => (
            <div key={item.clientRequestId} className="card space-y-2 p-3">
              <p className="font-semibold text-navy">{item.code}</p>
              <p className="text-xs text-red-600">{item.lastError || 'Upload failed'}</p>
              <div className="flex gap-2">
                {item.status === 'failed' && (
                  <button type="button" className="btn-primary btn-sm" onClick={() => retry(item.clientRequestId)}>Retry</button>
                )}
                <button type="button" className="btn-ghost btn-sm text-red-600" onClick={() => discard(item.clientRequestId)}>Discard</button>
              </div>
            </div>
          ))}
        </div>
      </Modal>
    </>
  );
}
