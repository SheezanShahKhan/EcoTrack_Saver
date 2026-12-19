import { ShieldCheck, ShieldAlert, MapPin, Clock, Server } from 'lucide-react';
import { fmtDateTime, directionsUrl } from '../utils/format';

/** Shows an evidence photo with its stored metadata (used by citizen, collector and admin). */
export default function EvidencePanel({ title = 'Evidence', photo, capture, submittedAt }) {
  if (!photo) return null;
  const live = capture?.source === 'live-camera';
  return (
    <div className="card overflow-hidden">
      <a href={photo.url} target="_blank" rel="noreferrer"><img src={photo.url} alt={title} className="max-h-80 w-full bg-slate-100 object-cover" /></a>
      <div className="space-y-2 p-4 text-sm">
        <div className="flex items-center justify-between"><h3 className="font-semibold">{title}</h3>
          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${capture?.verified ? 'bg-eco-light text-eco-dark' : 'bg-amber-50 text-amber-700'}`}>
            {capture?.verified ? <ShieldCheck className="h-3.5 w-3.5" /> : <ShieldAlert className="h-3.5 w-3.5" />}
            {capture?.verified ? 'Verified live capture' : live ? 'Live, no GPS' : 'Unverified upload'}</span></div>
        <p className="flex items-center gap-2"><Clock className="h-4 w-4 text-slate-400" /><span className="text-slate-500">Captured:</span> {capture?.capturedAt ? fmtDateTime(capture.capturedAt) : 'Unknown'}</p>
        {submittedAt && <p className="flex items-center gap-2"><Server className="h-4 w-4 text-slate-400" /><span className="text-slate-500">Submitted:</span> {fmtDateTime(submittedAt)}</p>}
        <p className="flex items-start gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
          <span>{capture?.lat != null ? <>{capture.lat.toFixed(6)}, {capture.lng.toFixed(6)}{capture.accuracy ? ` (±${Math.round(capture.accuracy)} m)` : ''}<br /><span className="text-slate-500">{capture.address || 'Address not available'}</span><br />
            <a className="font-semibold text-eco" href={directionsUrl(capture.lat, capture.lng)} target="_blank" rel="noreferrer">Get directions</a></> :
            <span className="text-amber-700">No GPS ({capture?.locationPermission === 'denied' ? 'location permission denied' : 'unavailable'})</span>}</span></p>
        <p className="text-xs text-slate-400">Stored with {photo.provider === 'cloudinary' ? 'Cloudinary' : 'local server storage'}</p>
      </div>
    </div>
  );
}
