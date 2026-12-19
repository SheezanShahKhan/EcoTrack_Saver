import { Link } from 'react-router-dom';
import { ArrowRight, Sparkles } from 'lucide-react';
import { PublicNav, Footer, HeroArt, Features, HowItWorks, Stats, About } from '../../components/Sections';
export default function Landing() {
  return (<>
    <PublicNav />
    <section className="relative overflow-hidden">
      <div className="pointer-events-none absolute -left-24 -top-24 h-96 w-96 rounded-full bg-eco/10 blur-3xl" /><div className="pointer-events-none absolute -right-24 top-20 h-96 w-96 rounded-full bg-accent/10 blur-3xl" />
      <div className="relative mx-auto grid max-w-7xl items-center gap-10 px-4 py-16 sm:px-8 lg:grid-cols-2 lg:py-24">
        <div>
          <span className="glass inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold text-eco-dark"><Sparkles className="h-3.5 w-3.5" />Citizens · Collectors · Administrators</span>
          <h1 className="mt-5 text-4xl font-extrabold leading-tight sm:text-5xl lg:text-6xl">Building a Cleaner Tomorrow, One Report at a Time.</h1>
          <p className="mt-5 max-w-lg text-lg text-slate-600">Report waste, track collections, and make your community cleaner with EcoTrack.</p>
          <div className="mt-8 flex flex-wrap gap-3"><Link to="/register" className="btn-primary px-6 py-3">Get Started<ArrowRight className="h-4 w-4" /></Link><a href="#features" className="btn-ghost px-6 py-3">Explore Features</a></div>
        </div>
        <HeroArt />
      </div>
    </section>
    <Features /><HowItWorks /><Stats /><About /><Footer />
  </>);
}
