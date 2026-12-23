import { useState } from 'react';
import toast from 'react-hot-toast';
import { CheckCircle2, RotateCcw } from 'lucide-react';
import api, { errMsg } from '../services/api';
import { fmtDateTime } from '../utils/format';

export default function VerificationPanel({ report, onDone }) {
  const [reopening, setReopening] = useState(false);
  const [reason, setReason] = useState('');
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (action) => {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('action', action);
      if (action === 'reopen') {
        fd.append('reason', reason.trim());
        if (photo) fd.append('photo', photo);
      }
      await api.post(`/reports/${report._id}/verify`, fd);
      toast.success(action === 'confirm' ? 'Collection confirmed' : 'Incident reopened');
      onDone?.();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card space-y-4 border-violet-200 bg-violet-50/50 p-5">
      <div>
        <h3 className="font-semibold text-navy">Verify collection</h3>
        <p className="mt-1 text-sm text-slate-600">
          Confirm the waste was cleared or reopen if the issue remains.
          {report.verification?.dueAt && ` Auto-closes ${fmtDateTime(report.verification.dueAt)}.`}
        </p>
      </div>
      {!reopening ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary" disabled={busy} onClick={() => submit('confirm')}>
            <CheckCircle2 className="h-4 w-4" />Confirm cleared
          </button>
          <button type="button" className="btn-ghost" disabled={busy} onClick={() => setReopening(true)}>
            <RotateCcw className="h-4 w-4" />Reopen
          </button>
        </div>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit('reopen'); }}>
          <div>
            <label className="label" htmlFor="reopen-reason">Reason (min 10 characters)</label>
            <textarea id="reopen-reason" className="input" rows={3} minLength={10} maxLength={500} required value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="reopen-photo">Optional photo</label>
            <input id="reopen-photo" type="file" accept="image/jpeg,image/png,image/webp" className="input" onChange={(e) => setPhoto(e.target.files?.[0] || null)} />
          </div>
          <div className="flex gap-2">
            <button type="submit" className="btn-primary" disabled={busy}>Submit reopen</button>
            <button type="button" className="btn-ghost" disabled={busy} onClick={() => setReopening(false)}>Cancel</button>
          </div>
        </form>
      )}
    </div>
  );
}
