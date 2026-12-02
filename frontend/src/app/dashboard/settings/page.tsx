'use client';

import { Database, KeyRound, Server, SlidersHorizontal, UserRound } from 'lucide-react';
import { useCurrentUser } from '@/components/dashboard/Shell';
import ReadingsCleanup from '@/components/settings/ReadingsCleanup';
import { PageHeader, Skeleton } from '@/components/ui/primitives';
import { usePoll } from '@/lib/api';
import { timeAgo } from '@/lib/format';

interface Health { status: string; database: string; dbLatencyMs: number; uptimeSec: number }
interface Rule { metric: string; label: string; unit: string; warn: number; crit: number; direction: 'above' | 'below' }

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-5 py-3 text-sm">
      <dt className="text-slate-400">{k}</dt>
      <dd className="text-right text-slate-100">{v}</dd>
    </div>
  );
}

function uptime(sec: number) {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m ${sec % 60}s`;
}

export default function SettingsPage() {
  const user = useCurrentUser();
  const health = usePoll<Health>('health', 10000);
  const rules = usePoll<Rule[]>('alerts/rules', 0);

  const curl = `curl -X POST http://<api-host>:4000/api/v1/telemetry/ingest \\
  -H "Content-Type: application/json" \\
  -H "X-Device-Key: $INGEST_API_KEY" \\
  -d '{"hardwareId":"ESP32-0001","temperature":24.6,"humidity":48.2,"rssi":-61,"batteryLevel":88}'`;

  return (
    <div className="space-y-6">
      <PageHeader title="Account & system" subtitle="Your profile, platform health and device integration details." />

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card">
          <div className="card-header">
            <h2 className="card-title flex items-center gap-2"><UserRound className="h-4 w-4 text-brand-300" /> Profile</h2>
          </div>
          {user ? (
            <dl className="divide-y divide-white/[0.05]">
              <Row k="Full name" v={user.fullName} />
              <Row k="Username" v={<span className="font-mono">{user.username}</span>} />
              <Row k="Email" v={user.email ?? '—'} />
              <Row k="Role" v={<span className="chip bg-brand-500/10 capitalize text-brand-300 ring-brand-400/25">{user.role}</span>} />
              <Row k="Last sign-in" v={timeAgo(user.lastLoginAt)} />
            </dl>
          ) : (
            <div className="space-y-2 p-5"><Skeleton className="h-8" /><Skeleton className="h-8" /><Skeleton className="h-8" /></div>
          )}
        </section>

        <section className="card">
          <div className="card-header">
            <h2 className="card-title flex items-center gap-2"><Server className="h-4 w-4 text-brand-300" /> Platform health</h2>
            {health.data && (
              <span className="chip bg-emerald-500/10 text-emerald-300 ring-emerald-500/25">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> {health.data.status === 'ok' ? 'Operational' : 'Degraded'}
              </span>
            )}
          </div>
          <dl className="divide-y divide-white/[0.05]">
            <Row k="API service" v="NestJS · /api/v1" />
            <Row k="API uptime" v={health.data ? uptime(health.data.uptimeSec) : '—'} />
            <Row k={'Database'} v={<span className="inline-flex items-center gap-1.5"><Database className="h-3.5 w-3.5 text-slate-400" /> PostgreSQL · esp32_sensor · {health.data?.database ?? '—'}</span>} />
            <Row k="DB round-trip" v={health.data ? `${health.data.dbLatencyMs} ms` : '—'} />
            <Row k="Last checked" v={health.updatedAt?.toLocaleTimeString() ?? '—'} />
          </dl>
        </section>

        <section className="card">
          <div className="card-header">
            <h2 className="card-title flex items-center gap-2"><SlidersHorizontal className="h-4 w-4 text-brand-300" /> Alert thresholds</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-white/[0.06] text-left text-[11px] uppercase tracking-wider text-slate-500">
                  <th className="px-5 py-2.5 font-medium">Metric</th>
                  <th className="px-3 py-2.5 font-medium">Condition</th>
                  <th className="px-3 py-2.5 text-right font-medium">Warning</th>
                  <th className="px-5 py-2.5 text-right font-medium">Critical</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {rules.data?.map((r) => (
                  <tr key={r.metric}>
                    <td className="px-5 py-2.5 text-slate-200">{r.label}</td>
                    <td className="px-3 py-2.5 text-slate-400">{r.direction}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-amber-300">{r.warn} {r.unit}</td>
                    <td className="px-5 py-2.5 text-right font-mono tabular-nums text-rose-300">{r.crit} {r.unit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card">
          <div className="card-header">
            <h2 className="card-title flex items-center gap-2"><KeyRound className="h-4 w-4 text-brand-300" /> Device ingest API</h2>
          </div>
          <div className="space-y-3 p-5 text-sm text-slate-400">
            <p>
              ESP32 firmware posts JSON readings to the ingest endpoint, authenticated with the shared <code className="rounded bg-white/5 px-1 font-mono text-xs text-slate-200">X-Device-Key</code> header
              (the <code className="rounded bg-white/5 px-1 font-mono text-xs text-slate-200">INGEST_API_KEY</code> value in the API&apos;s environment).
            </p>
            <pre className="overflow-x-auto rounded-lg border border-white/[0.06] bg-ink-950 p-4 font-mono text-[11.5px] leading-relaxed text-slate-300">{curl}</pre>
          </div>
        </section>

        <ReadingsCleanup isAdmin={user?.role === 'admin'} />
      </div>
    </div>
  );
}
