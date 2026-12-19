import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../services/api';

/**
 * Live evidence capture: camera stream + GPS + capture timestamp.
 * Nothing is fabricated: missing GPS stays null and the permission state is recorded.
 */
export default function useLiveCapture() {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [cameraState, setCameraState] = useState('idle'); // idle | starting | ready | denied | unsupported | error
  const [cameraError, setCameraError] = useState('');
  const [locState, setLocState] = useState('idle');       // idle | locating | granted | denied | unavailable
  const [locError, setLocError] = useState('');
  const [capture, setCapture] = useState(null);

  const stop = useCallback(() => { streamRef.current?.getTracks().forEach((t) => t.stop()); streamRef.current = null; }, []);
  useEffect(() => stop, [stop]);

  const start = useCallback(async () => {
    setCapture(null);
    if (!navigator.mediaDevices?.getUserMedia) { setCameraState('unsupported'); setCameraError('Camera access needs HTTPS (or localhost) and a supported browser.'); return; }
    setCameraState('starting');
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
      streamRef.current = s;
      setCameraState('ready');
      requestAnimationFrame(() => { if (videoRef.current) { videoRef.current.srcObject = s; videoRef.current.play().catch(() => {}); } });
    } catch (e) {
      if (e.name === 'NotAllowedError' || e.name === 'SecurityError') { setCameraState('denied'); setCameraError('Camera permission was denied. Allow camera access in your browser settings to take a verified photo.'); }
      else { setCameraState('error'); setCameraError(e.name === 'NotFoundError' ? 'No camera was found on this device.' : `Could not start the camera (${e.name}).`); }
    }
  }, []);

  const getPosition = () => new Promise((resolve) => {
    if (!navigator.geolocation) { setLocState('unavailable'); setLocError('This browser does not support geolocation.'); return resolve(null); }
    setLocState('locating');
    navigator.geolocation.getCurrentPosition(
      (p) => { setLocState('granted'); setLocError(''); resolve(p.coords); },
      (e) => {
        if (e.code === 1) { setLocState('denied'); setLocError('Location permission denied. The report will be marked as unverified (no GPS).'); }
        else { setLocState('unavailable'); setLocError(e.code === 3 ? 'Location request timed out.' : 'Location is currently unavailable.'); }
        resolve(null);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  });

  const snap = useCallback(async () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return null;
    const capturedAt = new Date(); // device clock at the moment of capture
    const canvas = document.createElement('canvas');
    canvas.width = v.videoWidth; canvas.height = v.videoHeight;
    canvas.getContext('2d').drawImage(v, 0, 0);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.9));
    stop(); setCameraState('idle');
    const result = { blob, previewUrl: URL.createObjectURL(blob), capturedAt: capturedAt.toISOString(), source: 'live-camera',
      lat: null, lng: null, accuracy: null, address: '', area: '', addressState: 'none', locationPermission: 'unavailable' };
    setCapture(result);
    const c = await getPosition();
    if (c) {
      result.lat = c.latitude; result.lng = c.longitude; result.accuracy = c.accuracy; result.locationPermission = 'granted';
      setCapture({ ...result, addressState: 'loading' });
      try {
        const { data } = await api.get('/geo/reverse', { params: { lat: c.latitude, lng: c.longitude } });
        Object.assign(result, { address: data.address || '', area: data.area || '', addressState: data.address ? 'ok' : 'failed' });
      } catch { result.addressState = 'failed'; }
    } else result.locationPermission = locState === 'denied' ? 'denied' : 'unavailable';
    setCapture({ ...result });
    return result;
  }, [stop, locState]);

  /** Fallback: gallery file. Explicitly NOT treated as live evidence. */
  const useGalleryFile = useCallback((file) => {
    setCapture({ blob: file, previewUrl: URL.createObjectURL(file), source: 'gallery-upload', capturedAt: null, lat: null, lng: null, accuracy: null, address: '', area: '', addressState: 'none', locationPermission: 'unavailable' });
  }, []);

  const reset = useCallback(() => { stop(); setCapture(null); setCameraState('idle'); setLocState('idle'); setLocError(''); }, [stop]);
  return { videoRef, cameraState, cameraError, locState, locError, capture, start, stop, snap, useGalleryFile, reset };
}

/** Builds the FormData fields for capture metadata. */
export function appendCapture(fd, c) {
  fd.append('photo', c.blob, c.source === 'live-camera' ? 'capture.jpg' : c.blob.name || 'upload.jpg');
  fd.append('captureSource', c.source);
  if (c.capturedAt) fd.append('capturedAt', c.capturedAt);
  if (c.lat !== null) { fd.append('lat', c.lat); fd.append('lng', c.lng); if (c.accuracy !== null) fd.append('accuracy', c.accuracy); }
  fd.append('address', c.address || ''); fd.append('area', c.area || ''); fd.append('locationPermission', c.locationPermission);
}
