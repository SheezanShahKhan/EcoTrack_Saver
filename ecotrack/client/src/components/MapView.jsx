import { useEffect } from 'react';
import { MapContainer, TileLayer, Marker, Popup, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Link } from 'react-router-dom';
import { directionsUrl } from '../utils/format';

const icon = (color, pulse) => L.divIcon({
  className: '',
  html: `<div style="width:22px;height:22px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:${color};border:2px solid #fff;box-shadow:0 2px 6px rgba(15,23,42,.35);${pulse ? 'outline:4px solid ' + color + '40;' : ''}"></div>`,
  iconSize: [22, 22], iconAnchor: [11, 22], popupAnchor: [0, -22],
});
function Fit({ markers }) {
  const map = useMap();
  useEffect(() => {
    if (!markers.length) return;
    if (markers.length === 1) map.setView([markers[0].lat, markers[0].lng], 16);
    else map.fitBounds(markers.map((m) => [m.lat, m.lng]), { padding: [40, 40], maxZoom: 16 });
  }, [markers.map((m) => `${m.lat},${m.lng}`).join('|')]); // eslint-disable-line
  return null;
}
function normLng(lng) {
  let x = ((lng + 180) % 360 + 360) % 360 - 180;
  return x === -180 && lng > 0 ? 180 : x;
}

function clampLat(lat) {
  return Math.max(-90, Math.min(90, lat));
}

function ViewportTracker({ onViewportChange }) {
  const map = useMapEvents({
    moveend: () => emit(),
    zoomend: () => emit(),
  });
  function emit() {
    if (!onViewportChange) return;
    const b = map.getBounds();
    const rawW = b.getWest();
    const rawE = b.getEast();
    const s = clampLat(b.getSouth());
    const n = clampLat(b.getNorth());
    const [w, e] = rawE - rawW >= 360 ? [-180, 180] : [normLng(rawW), normLng(rawE)];
    onViewportChange({ bbox: [w, s, e, n], zoom: map.getZoom() });
  }
  useEffect(() => {
    emit();
  }, []); // eslint-disable-line
  return null;
}

/** markers: [{id, lat, lng, title, subtitle, color, pulse, link}] */
export default function MapView({ markers = [], height = 380, directions = true, fit = true, onViewportChange, center = [20.59, 78.96], zoom = 5 }) {
  const valid = markers.filter((m) => Number.isFinite(m.lat) && Number.isFinite(m.lng));
  return (
    <div style={{ height }} className="overflow-hidden rounded-2xl border border-slate-200">
      <MapContainer center={center} zoom={zoom} scrollWheelZoom style={{ height: '100%', width: '100%' }}>
        <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        {fit && <Fit markers={valid} />}
        {onViewportChange && <ViewportTracker onViewportChange={onViewportChange} />}
        {valid.map((m) => (
          <Marker key={m.id} position={[m.lat, m.lng]} icon={icon(m.color || '#16A34A', m.pulse)}>
            <Popup>
              <p className="font-semibold">{m.title}</p>
              {m.subtitle && <p className="text-xs text-slate-500">{m.subtitle}</p>}
              <div className="mt-2 flex gap-3 text-xs font-semibold text-eco">
                {m.link && <Link to={m.link}>Open</Link>}
                {directions && <a href={directionsUrl(m.lat, m.lng)} target="_blank" rel="noreferrer">Directions</a>}
              </div>
            </Popup>
          </Marker>
        ))}
      </MapContainer>
    </div>
  );
}
