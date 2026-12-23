import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import api from '../services/api';
import { compressImage } from '../utils/imageCompress';

/**
 * Live evidence capture: camera stream + GPS + capture timestamp.
 * Nothing is fabricated: missing GPS stays null and the permission state is recorded.
 */
export default function useLiveCapture({ tokenRequest = null } = {}) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const watchIdRef = useRef(null);
  const watchPosRef = useRef(null);
  const locPermRef = useRef('unavailable');
  const tokenRef = useRef(null);
  const [cameraState, setCameraState] = useState('idle'); // idle | starting | ready | denied | unsupported | error
  const [cameraError, setCameraError] = useState('');
  const [locState, setLocState] = useState('idle');       // idle | locating | granted | denied | unavailable
  const [locError, setLocError] = useState('');
  const [capture, setCapture] = useState(null);
  const [compressing, setCompressing] = useState(false);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (watchIdRef.current !== null && navigator.geolocation?.clearWatch) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);
  useEffect(() => stop, [stop]);

  const start = useCallback(async () => {
    setCapture(null);
    tokenRef.current = null;
    watchPosRef.current = null;
    if (!navigator.mediaDevices?.getUserMedia) { setCameraState('unsupported'); setCameraError('Camera access needs HTTPS (or localhost) and a supported browser.'); return; }
    setCameraState('starting');
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
      streamRef.current = s;
      setCameraState('ready');
      if (tokenRequest) {
        api.post('/capture/token', tokenRequest).then(({ data }) => { tokenRef.current = data.captureToken; }).catch(() => {});
      }
      if (navigator.geolocation?.watchPosition) {
        watchIdRef.current = navigator.geolocation.watchPosition(
          (p) => { watchPosRef.current = { coords: p.coords, at: Date.now() }; locPermRef.current = 'granted'; setLocState('granted'); setLocError(''); },
          (e) => { locPermRef.current = e.code === 1 ? 'denied' : 'unavailable'; },
          { enableHighAccuracy: true, maximumAge: 0 },
        );
      }
      requestAnimationFrame(() => { if (videoRef.current) { videoRef.current.srcObject = s; videoRef.current.play().catch(() => {}); } });
    } catch (e) {
      if (e.name === 'NotAllowedError' || e.name === 'SecurityError') { setCameraState('denied'); setCameraError('Camera permission was denied. Allow camera access in your browser settings to take a verified photo.'); }
      else { setCameraState('error'); setCameraError(e.name === 'NotFoundError' ? 'No camera was found on this device.' : `Could not start the camera (${e.name}).`); }
    }
  }, [tokenRequest]);

  const getPosition = () => new Promise((resolve) => {
    if (!navigator.geolocation) { locPermRef.current = 'unavailable'; setLocState('unavailable'); setLocError('This browser does not support geolocation.'); return resolve(null); }
    setLocState('locating');
    navigator.geolocation.getCurrentPosition(
      (p) => { locPermRef.current = 'granted'; setLocState('granted'); setLocError(''); resolve(p.coords); },
      (e) => {
        if (e.code === 1) { locPermRef.current = 'denied'; setLocState('denied'); setLocError('Location permission denied. The report will be marked as unverified (no GPS).'); }
        else { locPermRef.current = 'unavailable'; setLocState('unavailable'); setLocError(e.code === 3 ? 'Location request timed out.' : 'Location is currently unavailable.'); }
        resolve(null);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  });

  const snap = useCallback(async () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return null;
    const capturedAt = new Date(); // device clock at the moment of capture
    const { blob } = await compressImage(v);
    const captureToken = tokenRef.current;
    tokenRef.current = null;
    const cachedPos = watchPosRef.current && Date.now() - watchPosRef.current.at <= 20000 ? watchPosRef.current.coords : null;
    stop(); setCameraState('idle');
    const result = { blob, previewUrl: URL.createObjectURL(blob), capturedAt: capturedAt.toISOString(), source: 'live-camera',
      captureToken, lat: null, lng: null, accuracy: null, address: '', area: '', addressState: 'none', locationPermission: 'unavailable' };
    setCapture(result);
    const c = cachedPos || await getPosition();
    if (c) {
      result.lat = c.latitude; result.lng = c.longitude; result.accuracy = c.accuracy; result.locationPermission = 'granted';
      setCapture({ ...result, addressState: 'loading' });
      try {
        const { data } = await api.get('/geo/reverse', { params: { lat: c.latitude, lng: c.longitude } });
        Object.assign(result, { address: data.address || '', area: data.area || '', addressState: data.address ? 'ok' : 'failed' });
      } catch { result.addressState = 'failed'; }
    } else result.locationPermission = locPermRef.current === 'denied' ? 'denied' : 'unavailable';
    setCapture({ ...result });
    return result;
  }, [stop]);

  /** Fallback: gallery file. Explicitly NOT treated as live evidence. */
  const useGalleryFile = useCallback(async (file) => {
    setCompressing(true);
    try {
      const { blob } = await compressImage(file);
      if (blob.size > 8 * 1024 * 1024) {
        toast.error('Image exceeds 8 MB limit even after compression');
        return;
      }
      const wrapped = blob instanceof File ? blob : new File([blob], file.name || 'upload.jpg', { type: blob.type || 'image/jpeg' });
      setCapture({ blob: wrapped, previewUrl: URL.createObjectURL(wrapped), source: 'gallery-upload', capturedAt: null, lat: null, lng: null, accuracy: null, address: '', area: '', addressState: 'none', locationPermission: 'unavailable' });
    } finally {
      setCompressing(false);
    }
  }, []);

  const reset = useCallback(() => { stop(); setCapture(null); setCameraState('idle'); setLocState('idle'); setLocError(''); tokenRef.current = null; }, [stop]);
  return { videoRef, cameraState, cameraError, locState, locError, capture, compressing, start, stop, snap, useGalleryFile, reset };
}

/** Builds the FormData fields for capture metadata. */
export function appendCapture(fd, c) {
  fd.append('photo', c.blob, c.source === 'live-camera' ? 'capture.jpg' : c.blob.name || 'upload.jpg');
  fd.append('captureSource', c.source);
  if (c.capturedAt) fd.append('capturedAt', c.capturedAt);
  if (c.lat !== null) { fd.append('lat', c.lat); fd.append('lng', c.lng); if (c.accuracy !== null) fd.append('accuracy', c.accuracy); }
  fd.append('address', c.address || ''); fd.append('area', c.area || ''); fd.append('locationPermission', c.locationPermission);
  if (c.captureToken) fd.append('captureToken', c.captureToken);
  if (c.clientRequestId) fd.append('clientRequestId', c.clientRequestId);
  if (c.offlineQueued) fd.append('offlineQueued', 'true');
}
