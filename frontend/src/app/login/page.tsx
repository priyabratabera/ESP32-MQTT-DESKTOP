import { Activity, Cpu, Radio, ShieldCheck } from 'lucide-react';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import LoginForm from '@/components/login/LoginForm';
import { PlacedMoon } from '@/components/login/Moon';
import NetworkScene from '@/components/login/NetworkScene';
import SkyBackground from '@/components/login/SkyBackground';
import Logo from '@/components/ui/Logo';

export const metadata: Metadata = { title: 'Sign in' };

const FEATURES = [
  { icon: Activity, title: 'Real-time telemetry', text: 'Second-level visibility across every node' },
  { icon: Radio, title: 'Multi-path connectivity', text: 'Wi-Fi, gateway & satellite backhaul' },
  { icon: Cpu, title: 'Fleet health', text: 'Battery, signal & firmware at a glance' },
];

export default function LoginPage() {
  return (
    <main className="relative flex min-h-screen flex-col overflow-hidden bg-ink-950 lg:flex-row">
      {/* ambient background */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -left-40 top-[-10%] h-[600px] w-[600px] rounded-full bg-brand-500/10 blur-[120px]" />
        <div className="absolute bottom-[-20%] left-1/3 h-[500px] w-[500px] rounded-full bg-accent-500/10 blur-[120px]" />
        <div
          className="absolute inset-0 opacity-[0.12]"
          style={{
            backgroundImage:
              'linear-gradient(rgba(148,163,184,.08) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,.08) 1px, transparent 1px)',
            backgroundSize: '48px 48px',
            maskImage: 'radial-gradient(ellipse at 40% 40%, black 30%, transparent 75%)',
          }}
        />
      </div>

      <SkyBackground />

      {/* Left: interactive scene */}
      <section className="relative flex flex-col px-5 pb-2 pt-6 sm:px-8 lg:min-h-screen lg:flex-1 lg:px-10 lg:py-7 xl:px-16">
        <PlacedMoon />
        <div className="relative z-10">
          <Logo />
        </div>
        <div className="relative z-10 mt-6 max-w-xl animate-fade-up lg:mt-8">
          <span className="chip bg-brand-500/10 text-brand-300 ring-brand-400/20">
            <span className="h-1.5 w-1.5 rounded-full bg-brand-400" /> Live network topology
          </span>
          <h1 className="mt-4 text-[28px] font-semibold leading-[1.12] tracking-tight text-white sm:text-4xl xl:text-[44px]">
            Every sensor. Every signal.{' '}
            <span className="bg-gradient-to-r from-brand-300 via-brand-400 to-accent-300 bg-clip-text text-transparent">One console.</span>
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-400 sm:text-[15px] lg:mt-4">
            Monitor ESP32 devices from the edge to orbit and back. Hover or tap any node to inspect its live link.
          </p>
        </div>

        <div className="relative z-10 -mx-2 flex flex-1 items-center justify-center py-2 sm:mx-0">
          <NetworkScene />
        </div>

        <div className="relative z-10 hidden max-w-3xl grid-cols-3 gap-4 lg:grid">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <div key={title} className="flex items-start gap-3">
              <div className="rounded-lg border border-white/10 bg-white/[0.03] p-2">
                <Icon className="h-4 w-4 text-brand-300" />
              </div>
              <div>
                <div className="text-sm font-medium text-slate-200">{title}</div>
                <div className="text-xs text-slate-500">{text}</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Right: sign-in */}
      <section className="relative flex w-full items-center justify-center border-t border-white/[0.06] bg-ink-900/40 px-5 py-10 backdrop-blur-xl sm:px-8 lg:w-[480px] lg:border-l lg:border-t-0 xl:w-[520px]">
        <div className="w-full max-w-sm animate-fade-up" style={{ animationDelay: '.1s' }}>
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-white">Welcome back</h2>
            <p className="mt-1.5 text-sm text-slate-400">Sign in to the SensorOps operations console.</p>
          </div>

          <div className="mt-8">
            <Suspense>
              <LoginForm />
            </Suspense>
          </div>

          <div className="mt-8 flex items-center gap-3 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3.5 py-3">
            <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-400" />
            <p className="text-xs leading-relaxed text-slate-400">
              Sessions use signed, httpOnly tokens. Repeated failed attempts are rate-limited.
            </p>
          </div>

          <p className="mt-10 text-center text-[11px] text-slate-600">
            © {new Date().getFullYear()} SensorOps Platform · v1.0.0
          </p>
        </div>
      </section>
    </main>
  );
}
