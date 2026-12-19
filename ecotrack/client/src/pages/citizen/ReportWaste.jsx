import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Sparkles, Loader2, Send, FlaskConical } from 'lucide-react';
import LiveCapture from '../../components/LiveCapture';
import useLiveCapture, { appendCapture } from '../../hooks/useLiveCapture';
import api, { errMsg } from '../../services/api';
import { PageHeader } from '../../components/ui';
import { CATEGORIES } from '../../utils/format';

export default function ReportWaste() {
  const cap = useLiveCapture(); const nav = useNavigate();
  const { capture } = cap;
  const [ai, setAi] = useState(null); const [aiBusy, setAiBusy] = useState(false); const [aiErr, setAiErr] = useState(null);
  const [category, setCategory] = useState(''); const [description, setDescription] = useState(''); const [busy, setBusy] = useState(false);

  const classify = async (demo = false) => {
    setAiBusy(true); setAiErr(null);
    try {
      const fd = new FormData(); fd.append('image', capture.blob, 'waste.jpg'); if (demo) fd.append('demo', 'true');
      const { data } = await api.post('/ai/classify', fd); setAi(data); setCategory(data.category);
    } catch (e) { setAiErr({ message: errMsg(e), demoAvailable: e.response?.data?.demoAvailable || e.response?.status === 502 }); }
    finally { setAiBusy(false); }
  };
  const submit = async (e) => {
    e.preventDefault();
    if (!capture) return toast.error('Add a photo first');
    if (!category) return toast.error('Choose a waste category');
    setBusy(true);
    try {
      const fd = new FormData(); appendCapture(fd, capture);
      fd.append('category', category); fd.append('description', description);
      if (ai) { fd.append('aiCategory', ai.category); fd.append('aiMode', ai.mode); if (ai.confidence != null) fd.append('aiConfidence', ai.confidence); }
      const { data } = await api.post('/reports', fd);
      toast.success(`Complaint ${data.report.complaintId} submitted`); nav(`/citizen/complaints/${data.report._id}`);
    } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  return (
    <div className="page max-w-3xl">
      <PageHeader title="Report waste" subtitle="Take a live photo, confirm the category, and describe the problem." />
      <form onSubmit={submit} className="space-y-6">
        <section className="space-y-2"><h2 className="font-semibold">1. Photo evidence</h2><LiveCapture cap={cap} /></section>
        {capture && (
          <section className="card space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">2. Waste category</h2>
              <button type="button" className="btn-ghost btn-sm" onClick={() => classify(false)} disabled={aiBusy}>{aiBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}Detect with AI</button></div>
            {ai && (ai.mode === 'demo'
              ? <p className="flex gap-2 rounded-xl bg-violet-50 p-3 text-sm text-violet-800"><FlaskConical className="mt-0.5 h-4 w-4 shrink-0" /><span><b>Demo mode.</b> {ai.notice} Suggested sample: <b>{ai.category}</b></span></p>
              : <p className="rounded-xl bg-eco-light p-3 text-sm text-eco-dark">AI predicts <b>{ai.category}</b>{ai.confidence != null && ` (${Math.round(ai.confidence * 100)}% confidence)`}. {ai.notice || 'Confirm it or pick another category below.'}</p>)}
            {aiErr && <div role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">{aiErr.message}{aiErr.demoAvailable && <button type="button" className="ml-2 font-semibold underline" onClick={() => classify(true)}>Use labelled demo result</button>}</div>}
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Waste category">
              {CATEGORIES.map((c) => (<button type="button" key={c} role="radio" aria-checked={category === c} onClick={() => setCategory(c)}
                className={`rounded-xl border px-3.5 py-2 text-sm font-medium transition ${category === c ? 'border-eco bg-eco text-white' : 'border-slate-200 bg-white hover:border-eco/50'}`}>{c}</button>))}
            </div>
            {ai && category && category !== ai.category && <p className="text-xs text-slate-500">You changed the prediction from {ai.category} to {category}. Your choice is what gets saved.</p>}
            <div><label className="label" htmlFor="desc">3. Description</label><textarea id="desc" className="input min-h-28" required maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Where is it, how large is it, is it blocking anything?" /></div>
            <button className="btn-primary w-full sm:w-auto" disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}Submit complaint</button>
          </section>)}
      </form>
    </div>
  );
}
