'use client';

import clsx from 'clsx';
import {
  Bell, BarChart3, ChevronDown, Cpu, LogOut, Menu, PlugZap, Radio, Search, Settings, ShieldAlert, TerminalSquare, X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import Logo from '@/components/ui/Logo';
import { usePoll } from '@/lib/api';
import type { Summary, User } from '@/lib/types';

const NAV = [
  { href: '/dashboard', label: 'Live device', icon: Radio },
  { href: '/dashboard/setup', label: 'Device setup', icon: PlugZap },
  { href: '/dashboard/console', label: 'Device console', icon: TerminalSquare },
  { href: '/dashboard/devices', label: 'Devices', icon: Cpu },
  { href: '/dashboard/alerts', label: 'Alerts', icon: ShieldAlert, badge: true },
  { href: '/dashboard/analytics', label: 'Analytics', icon: BarChart3 },
  { href: '/dashboard/settings', label: 'Settings', icon: Settings },
];

const UserContext = createContext<User | undefined>(undefined);
export const useCurrentUser = () => useContext(UserContext);

function Clock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <span className="hidden font-mono text-xs tabular-nums text-slate-400 md:inline">
      {now ? now.toLocaleString(undefined, { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : ''}
    </span>
  );
}

export default function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { data: user } = usePoll<User>('auth/me', 0);
  const { data: summary } = usePoll<Summary>('dashboard/summary', 15000);
  const health = usePoll<{ status: string; database: string; dbLatencyMs: number }>('health', 15000);
  const healthy = health.data?.status === 'ok' && !health.error;
  const [drawer, setDrawer] = useState(false);
  const [menu, setMenu] = useState(false);
  const [query, setQuery] = useState('');
  const menuRef = useRef<HTMLDivElement>(null);

  const activeAlerts = summary?.alerts.total ?? 0;

  useEffect(() => setDrawer(false), [pathname]);
  useEffect(() => {
    const close = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.replace('/login');
    router.refresh();
  }

  const initials = user?.fullName?.split(' ').map((p) => p[0]).slice(0, 2).join('') ?? '··';

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center justify-between px-5">
        <Logo />
        <button className="rounded p-1 text-slate-400 lg:hidden" onClick={() => setDrawer(false)} aria-label="Close menu">
          <X className="h-5 w-5" />
        </button>
      </div>
      <nav className="mt-2 flex-1 space-y-1 px-3" aria-label="Primary">
        <p className="px-3 pb-2 pt-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">Monitoring</p>
        {NAV.map(({ href, label, icon: Icon, badge }) => {
          const active = href === '/dashboard' ? pathname === href : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              className={clsx(
                'group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition',
                active ? 'bg-white/[0.06] text-white' : 'text-slate-400 hover:bg-white/[0.03] hover:text-slate-200',
              )}
              aria-current={active ? 'page' : undefined}
            >
              {active && <span className="absolute -left-3 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r bg-brand-400" />}
              <Icon className={clsx('h-4 w-4', active ? 'text-brand-300' : 'text-slate-500 group-hover:text-slate-300')} />
              {label}
              {badge && activeAlerts > 0 && (
                <span className="ml-auto rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-300 ring-1 ring-inset ring-rose-500/30">
                  {activeAlerts}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
      <div className="m-3 rounded-xl border border-white/[0.06] bg-gradient-to-br from-brand-500/10 to-accent-500/[0.04] p-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
          <span className="relative flex h-2 w-2">
            {healthy && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />}
            <span className={clsx('relative inline-flex h-2 w-2 rounded-full', healthy ? 'bg-emerald-400' : health.error ? 'bg-rose-400' : 'bg-slate-500')} />
          </span>
          {healthy ? 'API & database online' : health.error ? 'Service unavailable' : 'Checking status…'}
        </div>
        <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
          {healthy
            ? `DB round-trip ${health.data!.dbLatencyMs} ms · checked ${health.updatedAt?.toLocaleTimeString() ?? ''}`
            : health.error
              ? health.error.message
              : 'Contacting the API…'}
        </p>
      </div>
    </div>
  );

  return (
    <UserContext.Provider value={user}>
      <div className="min-h-screen bg-ink-950">
        <div className="pointer-events-none fixed inset-0">
          <div className="absolute right-0 top-0 h-[500px] w-[700px] rounded-full bg-brand-500/[0.06] blur-[120px]" />
        </div>

        {/* Sidebar */}
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-white/[0.06] bg-ink-900/70 backdrop-blur-xl lg:block">{sidebar}</aside>
        {drawer && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <div className="absolute inset-0 bg-black/60" onClick={() => setDrawer(false)} />
            <aside className="absolute inset-y-0 left-0 w-72 border-r border-white/10 bg-ink-900">{sidebar}</aside>
          </div>
        )}

        <div className="relative lg:pl-64">
          {/* Top bar */}
          <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-white/[0.06] bg-ink-950/75 px-4 backdrop-blur-xl sm:px-6">
            <button className="rounded-lg p-2 text-slate-400 hover:bg-white/5 lg:hidden" onClick={() => setDrawer(true)} aria-label="Open menu">
              <Menu className="h-5 w-5" />
            </button>
            <form
              className="relative hidden max-w-md flex-1 sm:block"
              onSubmit={(e) => {
                e.preventDefault();
                router.push(`/dashboard/devices?q=${encodeURIComponent(query)}`);
              }}
              role="search"
            >
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                className="input h-9 py-0 pl-9 text-[13px]"
                placeholder="Search devices by name, ID or location…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search devices"
              />
            </form>
            <div className="ml-auto flex items-center gap-3 sm:gap-4">
              <Clock />
              <span className="chip hidden bg-emerald-500/10 text-emerald-300 ring-emerald-500/25 sm:inline-flex">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" /> Live
              </span>
              <Link href="/dashboard/alerts" className="relative rounded-lg p-2 text-slate-400 hover:bg-white/5 hover:text-slate-200" aria-label={`${activeAlerts} active alerts`}>
                <Bell className="h-5 w-5" />
                {activeAlerts > 0 && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-ink-950" />}
              </Link>
              <div className="relative" ref={menuRef}>
                <button
                  onClick={() => setMenu((m) => !m)}
                  className="flex items-center gap-2.5 rounded-lg py-1 pl-1 pr-2 hover:bg-white/5"
                  aria-haspopup="menu"
                  aria-expanded={menu}
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-brand-300 to-brand-600 text-xs font-bold text-ink-950">
                    {initials}
                  </span>
                  <span className="hidden text-left leading-tight md:block">
                    <span className="block text-sm font-medium text-slate-100">{user?.fullName ?? '…'}</span>
                    <span className="block text-[11px] capitalize text-slate-500">{user?.role ?? ''}</span>
                  </span>
                  <ChevronDown className="hidden h-4 w-4 text-slate-500 md:block" />
                </button>
                {menu && (
                  <div role="menu" className="absolute right-0 mt-2 w-60 animate-fade-up rounded-xl border border-white/10 bg-ink-900 p-1.5 shadow-2xl">
                    <div className="border-b border-white/5 px-3 py-2.5">
                      <p className="text-sm font-medium text-slate-100">{user?.fullName}</p>
                      <p className="text-xs text-slate-500">@{user?.username} · {user?.email}</p>
                    </div>
                    <Link href="/dashboard/settings" role="menuitem" className="mt-1 flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-white/5">
                      <Settings className="h-4 w-4" /> Account & system
                    </Link>
                    <button role="menuitem" onClick={logout} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-rose-300 hover:bg-rose-500/10">
                      <LogOut className="h-4 w-4" /> Sign out
                    </button>
                  </div>
                )}
              </div>
            </div>
          </header>

          <main className="relative mx-auto max-w-[1600px] px-4 py-6 sm:px-6 lg:px-8">{children}</main>
        </div>
      </div>
    </UserContext.Provider>
  );
}
