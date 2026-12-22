import useFetch from '../../hooks/useFetch';
import { PublicNav, Footer } from '../../components/Sections';
import { Spinner, ErrorBox, Empty, StatCard } from '../../components/ui';
import { Clock, CheckCircle2, AlertTriangle, FileText } from 'lucide-react';

export default function Accountability() {
  const { data, loading, error, reload } = useFetch('/public/sla');

  return (
    <div className="min-h-screen bg-slate-50">
      <PublicNav />
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-10 sm:px-8">
        <div>
          <h1 className="text-3xl font-bold text-navy">Public SLA Accountability</h1>
          <p className="mt-1 text-sm text-slate-500">
            Aggregated citywide resolution metrics (last {data?.windowDays || 30} days). Small groups are suppressed for privacy.
          </p>
        </div>

        {loading ? <Spinner /> : error ? <ErrorBox message={error} onRetry={reload} /> : !data ? (
          <Empty title="No accountability data yet" hint="Aggregated SLA metrics will appear once incidents are recorded." />
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard icon={FileText} label="Reports received" value={data.totals.reportsReceived} />
              <StatCard icon={CheckCircle2} label="Incidents resolved" value={data.totals.incidentsResolved} />
              <StatCard icon={Clock} label="Median resolution" value={`${data.resolution.medianHours} h`} hint={`p90: ${data.resolution.p90Hours} h`} />
              <StatCard icon={AlertTriangle} label="SLA compliance" value={`${Math.round(data.resolution.slaComplianceRate * 100)}%`} hint={`Open breached: ${data.totals.openBreached}`} />
            </div>

            {data.totals.incidentsOpened === 0 && data.totals.incidentsResolved === 0 ? (
              <Empty title="No incidents in this window" hint="Metrics update automatically as incidents are opened and resolved." />
            ) : (
              <div className="grid gap-6 md:grid-cols-2">
                <section className="card p-5">
                  <h2 className="mb-3 font-semibold text-navy">Open incidents by age</h2>
                  <ul className="space-y-2 text-sm">
                    {data.openByAge.map((b) => (
                      <li key={b.bucket} className="flex justify-between border-b border-slate-100 pb-1">
                        <span className="text-slate-600">{b.bucket}</span>
                        <span className="font-semibold text-navy">{b.count}</span>
                      </li>
                    ))}
                  </ul>
                </section>
                <section className="card p-5">
                  <h2 className="mb-3 font-semibold text-navy">By category</h2>
                  {!data.byCategory.length ? <p className="text-sm text-slate-500">Groups below threshold suppressed.</p> : (
                    <ul className="space-y-2 text-sm">
                      {data.byCategory.map((c) => (
                        <li key={c.name} className="flex justify-between border-b border-slate-100 pb-1">
                          <span className="text-slate-600">{c.name}</span>
                          <span className="font-semibold text-navy">{c.resolved} resolved · {c.medianHours}h</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            )}

            {data.suppressed > 0 && (
              <p className="text-xs text-slate-400">{data.suppressed} small group(s) suppressed to preserve k-anonymity.</p>
            )}
          </>
        )}
      </main>
      <Footer />
    </div>
  );
}
