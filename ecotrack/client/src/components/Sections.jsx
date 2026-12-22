import { Link } from 'react-router-dom';
import { Recycle, Camera, Cpu, Map, Bell, BarChart3, ShieldCheck, Truck, MapPin, CheckCircle2, Send } from 'lucide-react';
import useFetch from '../hooks/useFetch';

export const PublicNav = () => (
  <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-white/75 backdrop-blur-xl">
    <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-8">
      <Link to="/" className="flex items-center gap-2 text-lg font-bold text-navy"><Recycle className="h-6 w-6 text-eco" />EcoTrack</Link>
      <nav className="hidden items-center gap-7 text-sm font-medium text-slate-600 md:flex">
        <Link to="/about" className="hover:text-navy">About</Link><Link to="/how-it-works" className="hover:text-navy">How it works</Link><Link to="/accountability" className="hover:text-navy">Public SLA</Link><a href="/#features" className="hover:text-navy">Features</a>
      </nav>
      <div className="flex gap-2"><Link to="/login" className="btn-ghost btn-sm">Log in</Link><Link to="/register" className="btn-primary btn-sm">Get started</Link></div>
    </div>
  </header>
);
export const Footer = () => (
  <footer className="bg-navy text-slate-400">
    <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-4 py-8 text-sm sm:flex-row sm:px-8">
      <p className="flex items-center gap-2 font-semibold text-white"><Recycle className="h-5 w-5 text-eco" />EcoTrack</p>
      <p>Smart waste reporting, collection and monitoring for cleaner communities.</p>
      <div className="flex gap-4"><Link to="/about" className="hover:text-white">About</Link><Link to="/how-it-works" className="hover:text-white">How it works</Link><Link to="/login" className="hover:text-white">Log in</Link></div>
    </div>
  </footer>
);
export const HeroArt = () => (
  <svg viewBox="0 0 480 400" className="w-full" role="img" aria-label="Illustration of a city with recycling bins and a collection truck">
    <defs><linearGradient id="sky" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#DCFCE7" /><stop offset="1" stopColor="#ECFEFF" /></linearGradient></defs>
    <rect width="480" height="400" rx="32" fill="url(#sky)" />
    <circle cx="390" cy="80" r="38" fill="#FDE68A" />
    <g fill="#0F172A" opacity=".9"><rect x="40" y="170" width="60" height="150" rx="6" /><rect x="110" y="120" width="70" height="200" rx="6" /><rect x="190" y="190" width="56" height="130" rx="6" /></g>
    <g fill="#06B6D4" opacity=".7">{[0, 1, 2, 3].map((i) => <rect key={i} x="122" y={138 + i * 40} width="14" height="14" rx="3" />)}{[0, 1, 2, 3].map((i) => <rect key={i} x="150" y={138 + i * 40} width="14" height="14" rx="3" />)}</g>
    <rect x="0" y="320" width="480" height="80" fill="#0F172A" />
    <rect x="0" y="352" width="480" height="4" fill="#334155" strokeDasharray="20 14" />
    <g transform="translate(250 262)"><rect width="120" height="56" rx="8" fill="#16A34A" /><rect x="120" y="14" width="44" height="42" rx="8" fill="#15803D" /><rect x="130" y="22" width="22" height="14" rx="3" fill="#CFFAFE" /><circle cx="32" cy="58" r="12" fill="#0F172A" stroke="#fff" strokeWidth="4" /><circle cx="136" cy="58" r="12" fill="#0F172A" stroke="#fff" strokeWidth="4" /></g>
    <g transform="translate(60 268)"><path d="M0 8h44l-5 44H5z" fill="#06B6D4" /><rect x="-3" y="0" width="50" height="10" rx="4" fill="#0891B2" /><path d="M22 22l8 14h-16z" fill="#fff" opacity=".9" /></g>
    <g transform="translate(130 268)"><path d="M0 8h44l-5 44H5z" fill="#16A34A" /><rect x="-3" y="0" width="50" height="10" rx="4" fill="#15803D" /><circle cx="22" cy="32" r="9" fill="none" stroke="#fff" strokeWidth="3" /></g>
    <g transform="translate(300 90)"><path d="M24 0C11 0 2 10 2 22c0 16 22 38 22 38s22-22 22-38C46 10 37 0 24 0z" fill="#EF4444" /><circle cx="24" cy="22" r="8" fill="#fff" /></g>
  </svg>
);
const FEATURES = [
  [Camera, 'Live evidence capture', 'Photos are taken with the device camera and stamped with time, GPS and a readable address.'],
  [Cpu, 'AI waste detection', 'Classify waste from a photo, then confirm or correct the result before you submit.'],
  [Recycle, 'Smart bin monitoring', 'Fill levels trigger alerts at 80% and high-priority flags at 90%.'],
  [Map, 'Live maps', 'Collectors see every stop on an OpenStreetMap map with one-tap directions.'],
  [Bell, 'Real-time updates', 'Approvals, assignments and completions arrive instantly through Socket.IO.'],
  [BarChart3, 'Admin analytics', 'Monthly trends, category mix, hotspots and collector performance in one place.'],
];
export const Features = () => (
  <section id="features" className="mx-auto max-w-7xl px-4 py-20 sm:px-8">
    <h2 className="max-w-xl text-3xl font-bold">Everything between a reported pile and a cleared street</h2>
    <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {FEATURES.map(([Icon, t, d]) => (<div key={t} className="card p-6"><span className="inline-flex rounded-xl bg-eco-light p-2.5 text-eco"><Icon className="h-5 w-5" /></span><h3 className="mt-4 font-semibold">{t}</h3><p className="mt-1.5 text-sm text-slate-500">{d}</p></div>))}
    </div>
  </section>
);
const STEPS = [
  [Camera, 'Capture', 'A citizen photographs the waste with the live camera. Time and GPS are recorded automatically.'],
  [ShieldCheck, 'Verify', 'An administrator reviews the evidence, then approves or rejects the complaint.'],
  [Truck, 'Assign', 'Approved complaints are assigned to a waste collector in the right zone.'],
  [MapPin, 'Collect', 'The collector navigates to the spot and starts the collection.'],
  [CheckCircle2, 'Prove', 'A live completion photo with time and GPS closes the loop for everyone.'],
];
export const HowItWorks = () => (
  <section className="bg-white py-20">
    <div className="mx-auto max-w-7xl px-4 sm:px-8">
      <h2 className="text-3xl font-bold">How EcoTrack works</h2>
      <ol className="mt-10 grid gap-5 md:grid-cols-5">
        {STEPS.map(([Icon, t, d], i) => (<li key={t} className="card p-5"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-navy text-white"><Icon className="h-5 w-5" /></span><p className="mt-4 text-xs font-semibold text-eco">Step {i + 1}</p><h3 className="font-semibold">{t}</h3><p className="mt-1 text-sm text-slate-500">{d}</p></li>))}
      </ol>
    </div>
  </section>
);
export const Stats = () => {
  const { data, loading } = useFetch('/public/stats');
  const items = [['Reports filed', data?.reports], ['Collections completed', data?.completed], ['Citizens', data?.citizens], ['Collectors', data?.collectors]];
  return (
    <section className="bg-navy py-16">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 text-center sm:grid-cols-2 sm:px-8 lg:grid-cols-4">
        {items.map(([l, v]) => (<div key={l}><p className="text-4xl font-extrabold text-white">{loading ? '…' : v ?? '—'}</p><p className="mt-1 text-sm text-slate-400">{l}</p></div>))}
      </div>
      <p className="mt-6 text-center text-xs text-slate-500">Live counts from the EcoTrack database.</p>
    </section>
  );
};
export const About = () => (
  <section className="mx-auto max-w-7xl px-4 py-20 sm:px-8">
    <div className="grid items-center gap-10 lg:grid-cols-2">
      <div><h2 className="text-3xl font-bold">About EcoTrack</h2>
        <p className="mt-4 text-slate-600">EcoTrack connects three groups who usually work in the dark about each other: citizens who see waste, collectors who clear it, and administrators who coordinate the city.</p>
        <p className="mt-3 text-slate-600">Every report carries evidence that can be checked: a live photo, the capture time, GPS coordinates and an address. Collectors close each task with the same kind of proof, so nobody has to guess whether a spot was cleaned.</p>
        <Link to="/register" className="btn-primary mt-6"><Send className="h-4 w-4" />Create a citizen account</Link></div>
      <ul className="grid gap-3 text-sm">
        {['Citizens report and track complaints and request pickups', 'Collectors work from a map of assigned tasks', 'Administrators verify, assign and watch smart bins and analytics'].map((t) => (
          <li key={t} className="card flex items-center gap-3 p-4"><CheckCircle2 className="h-5 w-5 shrink-0 text-eco" />{t}</li>))}
      </ul>
    </div>
  </section>
);
