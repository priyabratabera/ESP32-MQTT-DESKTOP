'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { formatDistanceToNowStrict } from 'date-fns';
import { AlertTriangle, Loader2, Lock, Pencil, PlugZap, Plus, Radio, Send, Server, Trash2, Unlock } from 'lucide-react';
import { useState } from 'react';
import ConnectionForm, { type ConnectionRecord } from '@/components/setup/ConnectionForm';
import IdMismatch from '@/components/setup/IdMismatch';
import { EmptyState, ErrorBanner, PageHeader, Skeleton } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { useDeviceFeed, type LinkState } from '@/lib/device-feed';

const STATE: Record<LinkState, { label: string; cls: string; dot: string }> = {
  connected: { label: 'Connected', cls: 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/25', dot: 'bg-emerald-400' },
  connecting: { label: 'Connecting', cls: 'bg-amber-500/10 text-amber-300 ring-amber-500/25', dot: 'bg-amber-400' },
  reconnecting: { label: 'Reconnecting', cls: 'bg-amber-500/10 text-amber-300 ring-amber-500/25', dot: 'bg-amber-400' },
  disconnected: { label: 'Disconnected', cls: 'bg-rose-500/10 text-rose-300 ring-rose-500/25', dot: 'bg-rose-400' },
  error: { label: 'Error', cls: 'bg-rose-500/10 text-rose-300 ring-rose-500/25', dot: 'bg-rose-400' },
  disabled: { label: 'Disabled', cls: 'bg-white/[0.04] text-slate-400 ring-white/10', dot: 'bg-slate-500' },
};

function Toggle({ on, busy, onChange, label }: { on: boolean; busy: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={busy}
      onClick={() => onChange(!on)}
      className={clsx('relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition disabled:opacity-60', on ? 'border-brand-400/50 bg-brand-500/80' : 'border-white/10 bg-white/[0.06]')}
    >
      <span className={clsx('absolute flex h-4 w-4 items-center justify-center rounded-full bg-white shadow transition-all', on ? 'left-[22px]' : 'left-[3px]')}>
        {busy && <Loader2 className="h-3 w-3 animate-spin text-ink-900" />}
      </span>
    </button>
  );
}

export default function DeviceSetupPage() {
  const qc = useQueryClient();
  const links = useDeviceFeed((s) => s.links);
  const [form, setForm] = useState<{ open: boolean; editing?: ConnectionRecord }>({ open: false });
  const [confirmDelete, setConfirmDelete] = useState<ConnectionRecord | null>(null);

  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ['mqtt-connections'],
    queryFn: () => api<ConnectionRecord[]>('mqtt/connections'),
    refetchInterval: 30_000,
  });

  const toggle = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) => api(`mqtt/connections/${id}/enabled/${enabled}`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['mqtt-connections'] }),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`mqtt/connections/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setConfirmDelete(null);
      void qc.invalidateQueries({ queryKey: ['mqtt-connections'] });
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Device setup"
        subtitle="Register ESP32 devices and the MQTT broker each one publishes to. The backend connects, subscribes and streams data live."
        actions={
          <button className="btn-primary" onClick={() => setForm({ open: true })}>
            <Plus className="h-4 w-4" /> Add device
          </button>
        }
      />
      <ErrorBanner error={error as Error | undefined} onRetry={() => void refetch()} />

      {isLoading ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-56" />
          <Skeleton className="h-56" />
        </div>
      ) : !data?.length ? (
        <div className="card">
          <EmptyState icon={PlugZap} title="No devices yet" text="Add your first device with its MQTT broker host, port, credentials and the topics it publishes to." />
          <div className="flex justify-center pb-10">
            <button className="btn-primary" onClick={() => setForm({ open: true })}>
              <Plus className="h-4 w-4" /> Add device
            </button>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {data.map((c) => {
            const live = links[c.id];
            const state: LinkState = live?.state ?? (c.enabled ? 'connecting' : 'disabled');
            const st = STATE[state];
            const err = live?.error ?? (state === 'error' ? c.lastError : null);
            const tls = c.protocol === 'mqtts' || c.protocol === 'wss';
            return (
              <article key={c.id} className="card flex flex-col">
                <div className="flex items-start justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-mono text-base font-semibold text-white">{c.device.hardwareId}</h2>
                      <span className={clsx('chip', st.cls)}>
                        <span className={clsx('h-1.5 w-1.5 rounded-full', st.dot, state === 'connected' && 'animate-pulse')} /> {st.label}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-sm text-slate-400">
                      {c.device.name}
                      {c.device.location ? ` · ${c.device.location}` : ''}
                    </p>
                  </div>
                  <Toggle
                    on={c.enabled}
                    busy={toggle.isPending && toggle.variables?.id === c.id}
                    onChange={(enabled) => toggle.mutate({ id: c.id, enabled })}
                    label={`${c.enabled ? 'Disable' : 'Enable'} ${c.device.hardwareId}`}
                  />
                </div>

                <dl className="grid flex-1 grid-cols-2 gap-x-5 gap-y-3 px-5 py-4 text-sm">
                  <div className="col-span-2">
                    <dt className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-slate-500"><Server className="h-3 w-3" /> Broker · {c.name}</dt>
                    <dd className="mt-0.5 flex items-center gap-1.5 truncate font-mono text-slate-100">
                      {tls ? <Lock className="h-3.5 w-3.5 shrink-0 text-emerald-400" /> : <Unlock className="h-3.5 w-3.5 shrink-0 text-amber-400" />}
                      {c.protocol}://{c.host}:{c.port}
                      {c.protocol.startsWith('ws') ? c.path : ''}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] uppercase tracking-wider text-slate-500">Client ID</dt>
                    <dd className="mt-0.5 truncate font-mono text-slate-200">{c.clientId}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] uppercase tracking-wider text-slate-500">Auth · MQTT</dt>
                    <dd className="mt-0.5 truncate text-slate-200">
                      {c.username ? `${c.username} · ${c.hasPassword ? 'password set' : 'no password'}` : 'Anonymous'} · v{c.mqttVersion}
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-slate-500"><Radio className="h-3 w-3" /> Subscribed · QoS {c.qos}</dt>
                    <dd className="mt-1 flex flex-wrap gap-1.5">
                      {c.topics.map((t) => (
                        <span key={t} className="rounded-md bg-white/[0.05] px-2 py-0.5 font-mono text-[11px] text-slate-200 ring-1 ring-inset ring-white/10">{t}</span>
                      ))}
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-slate-500"><Send className="h-3 w-3" /> Commands</dt>
                    <dd className="mt-0.5 font-mono text-[12px] text-slate-300">{c.commandTopic ?? <span className="font-sans text-slate-500">Not configured (controls stay read-only)</span>}</dd>
                  </div>
                </dl>

                {live && (
                  <div className="mx-5 mb-3">
                    <IdMismatch link={live} compact />
                  </div>
                )}

                {err && state !== 'connected' && (
                  <p className="mx-5 mb-3 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {err}
                  </p>
                )}

                <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] px-5 py-3">
                  <span className="text-xs text-slate-500">
                    {c.lastConnectedAt ? `Last connected ${formatDistanceToNowStrict(new Date(c.lastConnectedAt), { addSuffix: true })}` : 'Never connected'}
                  </span>
                  <div className="flex gap-2">
                    <button className="btn-ghost px-3 py-1.5 text-xs" onClick={() => setForm({ open: true, editing: c })}>
                      <Pencil className="h-3.5 w-3.5" /> Edit
                    </button>
                    <button className="btn-ghost px-3 py-1.5 text-xs text-rose-300 hover:bg-rose-500/10" onClick={() => setConfirmDelete(c)}>
                      <Trash2 className="h-3.5 w-3.5" /> Remove
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {form.open && (
        <ConnectionForm
          key={form.editing?.id ?? 'new'}
          editing={form.editing}
          onClose={() => setForm({ open: false })}
          onSaved={() => {
            setForm({ open: false });
            void qc.invalidateQueries({ queryKey: ['mqtt-connections'] });
          }}
        />
      )}

      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="alertdialog" aria-modal="true" aria-labelledby="del-title">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setConfirmDelete(null)} />
          <div className="relative w-full max-w-md animate-fade-up rounded-xl border border-white/10 bg-ink-900 p-6 shadow-2xl">
            <h2 id="del-title" className="text-base font-semibold text-white">Remove {confirmDelete.device.hardwareId}?</h2>
            <p className="mt-2 text-sm text-slate-400">
              This disconnects from the broker and permanently deletes the device, its stored readings and alerts. Data on the MQTT broker is not affected.
            </p>
            {remove.error && <p className="mt-3 text-xs text-rose-300">{(remove.error as Error).message}</p>}
            <div className="mt-6 flex justify-end gap-2">
              <button className="btn-ghost" onClick={() => setConfirmDelete(null)}>Cancel</button>
              <button className="btn bg-rose-500 text-white hover:bg-rose-400" disabled={remove.isPending} onClick={() => remove.mutate(confirmDelete.id)}>
                {remove.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Remove device
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
