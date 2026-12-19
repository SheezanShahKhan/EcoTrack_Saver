import { Camera, MapPin, RefreshCw, ImagePlus, ShieldCheck, ShieldAlert, Loader2, Clock, LocateFixed } from 'lucide-react';
import { fmtDateTime } from '../utils/format';

export default function LiveCapture({ cap, label = 'Capture live photo' }) {
  const { videoRef, cameraState, cameraError, locState, locError, capture, start, snap, useGalleryFile, reset } = cap;
  const verified = capture?.source === 'live-camera' && capture.lat !== null;
  return (
    <div className="space-y-3">
      {!capture && cameraState !== 'ready' && (
        <div className="card flex flex-col items-center gap-3 border-dashed p-8 text-center">
          <div className="rounded-2xl bg-eco-light p-3 text-eco"><Camera className="h-6 w-6" /></div>
          <p className="text-sm text-slate-600">Take a live photo so the report is stamped with the real time and your GPS location.</p>
          <button type="button" className="btn-primary" onClick={start} disabled={cameraState === 'starting'}>
            {cameraState === 'starting' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}{label}
          </button>
          <label className="btn-ghost btn-sm cursor-pointer">
            <ImagePlus className="h-4 w-4" />Upload from gallery instead
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => e.target.files[0] && useGalleryFile(e.target.files[0])} />
          </label>
          <p className="text-xs text-slate-400">Gallery uploads are accepted but flagged as unverified: no live capture time or GPS.</p>
        </div>
      )}
      {['denied', 'unsupported', 'error'].includes(cameraState) && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{cameraError}</p>
      )}
      {cameraState === 'ready' && (
        <div className="overflow-hidden rounded-2xl bg-navy">
          <video ref={videoRef} playsInline muted className="aspect-[4/3] w-full object-cover" />
          <div className="flex justify-center p-3"><button type="button" className="btn-primary" onClick={snap}><Camera className="h-4 w-4" />Take photo</button></div>
        </div>
      )}
      {capture && (
        <div className="card overflow-hidden">
          <div className="relative">
            <img src={capture.previewUrl} alt="Captured evidence preview" className="aspect-[4/3] w-full object-cover" />
            <span className={`absolute left-3 top-3 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${verified ? 'bg-eco text-white' : 'bg-amber-500 text-white'}`}>
              {verified ? <ShieldCheck className="h-3.5 w-3.5" /> : <ShieldAlert className="h-3.5 w-3.5" />}{verified ? 'Verified live capture' : capture.source === 'live-camera' ? 'Live photo, no GPS' : 'Gallery upload, unverified'}
            </span>
          </div>
          <dl className="grid gap-x-6 gap-y-2 p-4 text-sm sm:grid-cols-2">
            <div className="flex items-start gap-2"><Clock className="mt-0.5 h-4 w-4 text-slate-400" /><div><dt className="text-xs text-slate-500">Captured</dt><dd className="font-medium">{capture.capturedAt ? fmtDateTime(capture.capturedAt) : 'Unknown (not a live capture)'}</dd></div></div>
            <div className="flex items-start gap-2"><LocateFixed className="mt-0.5 h-4 w-4 text-slate-400" /><div><dt className="text-xs text-slate-500">Latitude / longitude</dt>
              <dd className="font-medium">{locState === 'locating' ? 'Locating…' : capture.lat !== null ? `${capture.lat.toFixed(6)}, ${capture.lng.toFixed(6)}${capture.accuracy ? ` (±${Math.round(capture.accuracy)} m)` : ''}` : 'Not available'}</dd></div></div>
            <div className="flex items-start gap-2 sm:col-span-2"><MapPin className="mt-0.5 h-4 w-4 text-slate-400" /><div><dt className="text-xs text-slate-500">Detected address</dt>
              <dd className="font-medium">{capture.addressState === 'loading' ? 'Looking up address…' : capture.address || (capture.lat !== null ? 'Address lookup unavailable, coordinates will still be saved' : 'Not available')}</dd></div></div>
          </dl>
          {locError && <p role="alert" className="mx-4 mb-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">{locError}</p>}
          <div className="border-t border-slate-100 p-3"><button type="button" className="btn-ghost btn-sm" onClick={reset}><RefreshCw className="h-3.5 w-3.5" />Retake</button></div>
        </div>
      )}
    </div>
  );
}
