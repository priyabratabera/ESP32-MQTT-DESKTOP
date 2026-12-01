'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import clsx from 'clsx';
import { AlertTriangle, CheckCircle2, ChevronDown, Eye, EyeOff, Loader2, PlugZap, RefreshCw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm, type FieldError } from 'react-hook-form';
import { z } from 'zod';
import { api } from '@/lib/api';
import type { DeviceType } from '@/lib/types';

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

export interface ConnectionRecord {
  id: string;
  name: string;
  protocol: 'mqtt' | 'mqtts' | 'ws' | 'wss';
  host: string;
  port: number;
  path: string;
  clientId: string;
  username: string | null;
  hasPassword: boolean;
  rejectUnauthorized: boolean;
  certificateMode: 'ca_signed' | 'self_signed';
  caCert: string | null;
  alpn: string | null;
  mqttVersion: '3.1' | '3.1.1' | '5.0';
  connectTimeoutSec: number;
  keepAliveSec: number;
  autoReconnect: boolean;
  reconnectPeriodMs: number;
  topics: string[];
  qos: 0 | 1 | 2;
  commandTopic: string | null;
  enabled: boolean;
  lastConnectedAt: string | null;
  lastError: string | null;
  device: { id: string; hardwareId: string; name: string; type: DeviceType; location: string; zone: string; status: string; lastSeenAt: string | null };
}

/* ------------------------------------------------------------------ */
/*  Validation                                                          */
/* ------------------------------------------------------------------ */

const HOST_RE = /^[A-Za-z0-9.-]+$|^\[[0-9a-fA-F:]+\]$/;
const TOPIC_RE = /^(?!.*#.)[^\s]+$/;

const schema = z
  .object({
    deviceId: z.string().trim().min(1, 'Required').max(32).regex(/^[\w.:-]+$/, 'Letters, digits and _ . : - only'),
    deviceName: z.string().trim().min(1, 'Required').max(120),
    deviceType: z.enum(['environmental', 'air_quality', 'power', 'gateway']),
    location: z.string().trim().max(120),
    zone: z.string().trim().max(60),
    name: z.string().trim().min(1, 'Required').max(80),
    protocol: z.enum(['mqtt', 'mqtts', 'ws', 'wss']),
    host: z
      .string()
      .trim()
      .min(1, 'Required')
      .max(253)
      .refine((v) => !/^[a-z]+:\/\//i.test(v), 'Enter the host only — pick the protocol on the left')
      .refine((v) => !v.includes(':') || v.startsWith('['), 'Enter the port in the Port field')
      .refine((v) => HOST_RE.test(v), 'Not a valid hostname or IP address'),
    port: z.number({ invalid_type_error: 'Required' }).int().min(1).max(65535),
    path: z.string().trim().regex(/^\/[\w\-./]*$/, 'Must start with /').max(120),
    clientId: z.string().trim().min(1, 'Required').max(128),
    username: z.string().trim().max(128),
    password: z.string().max(512),
    rejectUnauthorized: z.boolean(),
    certificateMode: z.enum(['ca_signed', 'self_signed']),
    caCert: z.string(),
    alpn: z.string().trim().max(120),
    mqttVersion: z.enum(['3.1', '3.1.1', '5.0']),
    connectTimeoutSec: z.number({ invalid_type_error: 'Required' }).int().min(1).max(120),
    keepAliveSec: z.number({ invalid_type_error: 'Required' }).int().min(0).max(3600),
    autoReconnect: z.boolean(),
    reconnectPeriodMs: z.number({ invalid_type_error: 'Required' }).int().min(500).max(600000),
    topicsText: z.string(),
    qos: z.union([z.literal(0), z.literal(1), z.literal(2)]),
    commandTopic: z.string().trim().max(255).refine((v) => !v || /^[^#+\s]+$/.test(v), 'No wildcards (+ #) or spaces'),
  })
  .superRefine((v, ctx) => {
    const topics = splitTopics(v.topicsText);
    if (!topics.length) ctx.addIssue({ path: ['topicsText'], code: 'custom', message: 'Add at least one topic to subscribe to' });
    const bad = topics.find((t) => !TOPIC_RE.test(t));
    if (bad) ctx.addIssue({ path: ['topicsText'], code: 'custom', message: `Invalid topic "${bad}" — # is only allowed at the end` });
    if (topics.length > 20) ctx.addIssue({ path: ['topicsText'], code: 'custom', message: 'At most 20 topics' });
    const tls = v.protocol === 'mqtts' || v.protocol === 'wss';
    if (tls && v.certificateMode === 'self_signed' && v.rejectUnauthorized && !v.caCert.trim()) {
      ctx.addIssue({ path: ['caCert'], code: 'custom', message: 'Paste the CA certificate, or turn off SSL Secure' });
    }
    if (v.caCert.trim() && !/-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----/.test(v.caCert)) {
      ctx.addIssue({ path: ['caCert'], code: 'custom', message: 'Must be a PEM certificate (-----BEGIN CERTIFICATE-----)' });
    }
  });

type FormValues = z.infer<typeof schema>;

function splitTopics(text: string) {
  return text.split(/[\n,]/).map((t) => t.trim()).filter(Boolean);
}

const DEFAULT_PORT: Record<FormValues['protocol'], number> = { mqtt: 1883, mqtts: 8883, ws: 8083, wss: 8084 };
const newClientId = () => `sensorops-${Math.random().toString(16).slice(2, 10)}`;

function defaults(c?: ConnectionRecord): FormValues {
  if (!c) {
    return {
      deviceId: '', deviceName: '', deviceType: 'environmental', location: '', zone: '',
      name: '', protocol: 'mqtts', host: '', port: 8883, path: '/mqtt', clientId: newClientId(), username: '', password: '',
      rejectUnauthorized: true, certificateMode: 'ca_signed', caCert: '', alpn: '',
      mqttVersion: '5.0', connectTimeoutSec: 10, keepAliveSec: 60, autoReconnect: true, reconnectPeriodMs: 4000,
      topicsText: '', qos: 1, commandTopic: '',
    };
  }
  return {
    deviceId: c.device.hardwareId, deviceName: c.device.name, deviceType: c.device.type, location: c.device.location ?? '', zone: c.device.zone === 'Default' ? '' : c.device.zone,
    name: c.name, protocol: c.protocol, host: c.host, port: c.port, path: c.path || '/mqtt', clientId: c.clientId, username: c.username ?? '', password: '',
    rejectUnauthorized: c.rejectUnauthorized, certificateMode: c.certificateMode, caCert: c.caCert ?? '', alpn: c.alpn ?? '',
    mqttVersion: c.mqttVersion, connectTimeoutSec: c.connectTimeoutSec, keepAliveSec: c.keepAliveSec, autoReconnect: c.autoReconnect, reconnectPeriodMs: c.reconnectPeriodMs,
    topicsText: c.topics.join('\n'), qos: c.qos, commandTopic: c.commandTopic ?? '',
  };
}

function brokerBody(v: FormValues, editing?: ConnectionRecord) {
  const tls = v.protocol === 'mqtts' || v.protocol === 'wss';
  return {
    protocol: v.protocol,
    host: v.host,
    port: v.port,
    path: v.path,
    clientId: v.clientId,
    username: v.username || null,
    // blank password while editing = keep the stored one
    ...(v.password || !editing ? { password: v.password } : {}),
    rejectUnauthorized: tls ? v.rejectUnauthorized : true,
    certificateMode: v.certificateMode,
    caCert: tls && v.certificateMode === 'self_signed' ? v.caCert.trim() || null : null,
    alpn: v.alpn || null,
    mqttVersion: v.mqttVersion,
    connectTimeoutSec: v.connectTimeoutSec,
    keepAliveSec: v.keepAliveSec,
    autoReconnect: v.autoReconnect,
    reconnectPeriodMs: v.reconnectPeriodMs,
  };
}

/* ------------------------------------------------------------------ */
/*  Small form widgets                                                 */
/* ------------------------------------------------------------------ */

function Field({ label, required, error, hint, children, className }: { label: string; required?: boolean; error?: FieldError; hint?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className={clsx('space-y-1.5', className)}>
      <label className="text-xs font-medium text-slate-300">
        {required && <span className="mr-0.5 text-rose-400">*</span>}
        {label}
      </label>
      {children}
      {error ? <p className="text-[11px] text-rose-300">{error.message}</p> : hint ? <p className="text-[11px] text-slate-500">{hint}</p> : null}
    </div>
  );
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={clsx('relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition', checked ? 'border-brand-400/50 bg-brand-500/80' : 'border-white/10 bg-white/[0.06]')}
    >
      <span className={clsx('absolute h-4 w-4 rounded-full bg-white shadow transition-all', checked ? 'left-[22px]' : 'left-[3px]')} />
    </button>
  );
}

function Section({ title, subtitle, children, collapsible, defaultOpen = true }: { title: string; subtitle?: string; children: React.ReactNode; collapsible?: boolean; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="rounded-xl border border-white/[0.06] bg-white/[0.015]">
      <button
        type="button"
        className={clsx('flex w-full items-center justify-between px-5 py-3.5 text-left', !collapsible && 'cursor-default')}
        onClick={() => collapsible && setOpen((o) => !o)}
        aria-expanded={open}
      >
        <span>
          <span className="block text-sm font-semibold text-slate-100">{title}</span>
          {subtitle && <span className="block text-[11px] text-slate-500">{subtitle}</span>}
        </span>
        {collapsible && <ChevronDown className={clsx('h-4 w-4 text-slate-500 transition', open && 'rotate-180')} />}
      </button>
      {open && <div className="grid gap-4 border-t border-white/[0.05] px-5 py-4 sm:grid-cols-2">{children}</div>}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/*  Drawer form                                                         */
/* ------------------------------------------------------------------ */

export default function ConnectionForm({ editing, onClose, onSaved }: { editing?: ConnectionRecord; onClose: () => void; onSaved: () => void }) {
  const {
    register, handleSubmit, watch, setValue, trigger, getValues, formState: { errors, isSubmitting, dirtyFields },
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: defaults(editing), mode: 'onTouched' });
  const [showPw, setShowPw] = useState(false);
  const [test, setTest] = useState<{ state: 'idle' | 'running' | 'ok' | 'fail'; msg?: string }>({ state: 'idle' });
  const [saveError, setSaveError] = useState<string | null>(null);

  const protocol = watch('protocol');
  const tls = protocol === 'mqtts' || protocol === 'wss';
  const isWs = protocol === 'ws' || protocol === 'wss';
  const certificateMode = watch('certificateMode');
  const rejectUnauthorized = watch('rejectUnauthorized');
  const autoReconnect = watch('autoReconnect');
  const deviceId = watch('deviceId');

  // Default port follows the protocol unless the user typed their own.
  useEffect(() => {
    if (!dirtyFields.port) setValue('port', DEFAULT_PORT[protocol]);
  }, [protocol, dirtyFields.port, setValue]);

  // Close on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  function toggleTls(on: boolean) {
    setValue('protocol', on ? (isWs ? 'wss' : 'mqtts') : isWs ? 'ws' : 'mqtt', { shouldDirty: true });
  }

  async function runTest() {
    const ok = await trigger(['protocol', 'host', 'port', 'path', 'clientId', 'username', 'caCert', 'connectTimeoutSec', 'keepAliveSec', 'reconnectPeriodMs']);
    if (!ok) return setTest({ state: 'fail', msg: 'Fix the highlighted broker fields first' });
    setTest({ state: 'running' });
    try {
      const v = getValues();
      const r = await api<{ ok: boolean; latencyMs: number; error?: string }>('mqtt/test', {
        method: 'POST',
        body: JSON.stringify({ ...brokerBody(v, editing), ...(editing && !v.password ? { connectionId: editing.id } : {}) }),
      });
      setTest(r.ok ? { state: 'ok', msg: `Connected in ${r.latencyMs} ms` } : { state: 'fail', msg: r.error ?? 'Connection failed' });
    } catch (e) {
      setTest({ state: 'fail', msg: (e as Error).message });
    }
  }

  async function onSubmit(v: FormValues) {
    setSaveError(null);
    const body = {
      ...brokerBody(v, editing),
      deviceId: v.deviceId,
      deviceName: v.deviceName,
      deviceType: v.deviceType,
      location: v.location,
      zone: v.zone,
      name: v.name,
      topics: splitTopics(v.topicsText),
      qos: v.qos,
      commandTopic: v.commandTopic || null,
    };
    try {
      await api(editing ? `mqtt/connections/${editing.id}` : 'mqtt/connections', { method: editing ? 'PATCH' : 'POST', body: JSON.stringify(body) });
      onSaved();
    } catch (e) {
      setSaveError((e as Error).message);
    }
  }

  const num = { valueAsNumber: true } as const;

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={editing ? 'Edit device' : 'Add device'}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <form
        onSubmit={handleSubmit(onSubmit)}
        className="absolute inset-y-0 right-0 flex w-full max-w-2xl animate-fade-up flex-col border-l border-white/10 bg-ink-900 shadow-2xl"
        noValidate
      >
        <header className="flex items-center justify-between border-b border-white/[0.06] px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold text-white">{editing ? `Edit ${editing.device.hardwareId}` : 'Add device'}</h2>
            <p className="text-xs text-slate-400">Device identity and the MQTT broker the dashboard subscribes to.</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-slate-200" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {/* ---------- Device ---------- */}
          <Section title="Device" subtitle="Must match the device_id field in the payloads">
            <Field label="Device ID" required error={errors.deviceId} hint="e.g. ESP32-001">
              <input className="input font-mono" placeholder="ESP32-001" {...register('deviceId')} />
            </Field>
            <Field label="Display name" required error={errors.deviceName}>
              <input className="input" placeholder="Living Room Sensor" {...register('deviceName')} />
            </Field>
            <Field label="Type" error={errors.deviceType}>
              <select className="input" {...register('deviceType')}>
                <option value="environmental">Environmental (temp / humidity)</option>
                <option value="air_quality">Air quality</option>
                <option value="power">Power meter</option>
                <option value="gateway">Gateway</option>
              </select>
            </Field>
            <Field label="Zone" error={errors.zone} hint="Optional grouping, e.g. Home, Factory A">
              <input className="input" placeholder="Home" {...register('zone')} />
            </Field>
            <Field label="Location" error={errors.location} hint="Optional — updated automatically from the payload's location" className="sm:col-span-2">
              <input className="input" placeholder="Living room" {...register('location')} />
            </Field>
          </Section>

          {/* ---------- Broker ---------- */}
          <Section title="MQTT broker" subtitle="Connection used by the dashboard backend">
            <Field label="Connection name" required error={errors.name} className="sm:col-span-2">
              <input className="input" placeholder="OracleServer" {...register('name')} />
            </Field>
            <Field label="Host" required error={errors.host} className="sm:col-span-2">
              <div className="flex gap-2">
                <select className="input w-32 shrink-0 font-mono" {...register('protocol')} aria-label="Protocol">
                  <option value="mqtt">mqtt://</option>
                  <option value="mqtts">mqtts://</option>
                  <option value="ws">ws://</option>
                  <option value="wss">wss://</option>
                </select>
                <input className="input font-mono" placeholder="broker.example.com" autoComplete="off" {...register('host')} />
              </div>
            </Field>
            <Field label="Port" required error={errors.port}>
              <input type="number" className="input font-mono" {...register('port', num)} />
            </Field>
            {isWs ? (
              <Field label="WebSocket path" error={errors.path}>
                <input className="input font-mono" {...register('path')} />
              </Field>
            ) : (
              <div className="hidden sm:block" />
            )}
            <Field
              label="Client ID"
              required
              error={errors.clientId}
              hint={<span className="text-amber-300/80">Must be unique on the broker — don&apos;t reuse the ESP32&apos;s own client ID, or the broker will disconnect one of them.</span>}
              className="sm:col-span-2"
            >
              <div className="flex gap-2">
                <input className="input font-mono" {...register('clientId')} />
                <button type="button" className="btn-ghost shrink-0 px-3" onClick={() => setValue('clientId', newClientId(), { shouldDirty: true })} title="Generate a new client ID">
                  <RefreshCw className="h-4 w-4" />
                </button>
              </div>
            </Field>
            <Field label="Username" error={errors.username}>
              <input className="input" autoComplete="off" {...register('username')} />
            </Field>
            <Field label="Password" error={errors.password} hint={editing?.hasPassword ? 'Leave blank to keep the stored password' : 'Stored encrypted (AES-256-GCM)'}>
              <div className="relative">
                <input
                  className="input pr-10"
                  type={showPw ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder={editing?.hasPassword ? '•••••••• (unchanged)' : ''}
                  {...register('password')}
                />
                <button type="button" onClick={() => setShowPw((s) => !s)} className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-300" aria-label={showPw ? 'Hide password' : 'Show password'}>
                  {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </Field>
          </Section>

          {/* ---------- TLS ---------- */}
          <Section title="Security" subtitle="SSL/TLS settings">
            <div className="flex items-center justify-between gap-3 sm:col-span-2">
              <div>
                <p className="text-sm text-slate-200">SSL/TLS</p>
                <p className="text-[11px] text-slate-500">Encrypt the connection ({tls ? protocol : 'off'})</p>
              </div>
              <Switch checked={tls} onChange={toggleTls} label="SSL/TLS" />
            </div>
            {tls && (
              <>
                <div className="flex items-center justify-between gap-3 sm:col-span-2">
                  <div>
                    <p className="text-sm text-slate-200">SSL Secure</p>
                    <p className="text-[11px] text-slate-500">Verify the broker certificate and hostname</p>
                  </div>
                  <Switch checked={rejectUnauthorized} onChange={(v) => setValue('rejectUnauthorized', v, { shouldDirty: true })} label="SSL Secure" />
                </div>
                {!rejectUnauthorized && (
                  <p className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200 sm:col-span-2">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Certificate verification is off — the connection is encrypted but the broker&apos;s identity is not checked.
                  </p>
                )}
                <Field label="Certificate" className="sm:col-span-2">
                  <div className="flex flex-wrap gap-4 pt-1 text-sm text-slate-300">
                    <label className="flex items-center gap-2">
                      <input type="radio" value="ca_signed" className="accent-teal-500" {...register('certificateMode')} /> CA signed server certificate
                    </label>
                    <label className="flex items-center gap-2">
                      <input type="radio" value="self_signed" className="accent-teal-500" {...register('certificateMode')} /> CA or self-signed certificate
                    </label>
                  </div>
                </Field>
                {certificateMode === 'self_signed' && (
                  <Field label="CA certificate (PEM)" error={errors.caCert} className="sm:col-span-2">
                    <textarea className="input h-28 font-mono text-[11px]" placeholder={'-----BEGIN CERTIFICATE-----\n…\n-----END CERTIFICATE-----'} {...register('caCert')} />
                  </Field>
                )}
                <Field label="ALPN" error={errors.alpn} hint="Optional, comma-separated (e.g. mqtt)" className="sm:col-span-2">
                  <input className="input font-mono" {...register('alpn')} />
                </Field>
              </>
            )}
          </Section>

          {/* ---------- Topics ---------- */}
          <Section title="Topics" subtitle="What the dashboard subscribes and publishes to">
            <Field
              label="Subscribe topics"
              required
              error={errors.topicsText}
              hint="One per line. Wildcards: + (one level), # (all below)."
              className="sm:col-span-2"
            >
              <textarea
                className="input h-24 font-mono text-[12px]"
                placeholder={`devices/${deviceId || 'ESP32-001'}/telemetry\ndevices/${deviceId || 'ESP32-001'}/status`}
                {...register('topicsText')}
              />
            </Field>
            <Field label="QoS" error={errors.qos as FieldError | undefined}>
              <select className="input" {...register('qos', { setValueAs: (v) => Number(v) })}>
                <option value={0}>0 · at most once</option>
                <option value={1}>1 · at least once</option>
                <option value={2}>2 · exactly once</option>
              </select>
            </Field>
            <Field label="Command topic" error={errors.commandTopic} hint="Optional · enables LED / power controls. {device_id} is replaced.">
              <input className="input font-mono text-[12px]" placeholder="devices/{device_id}/cmd" {...register('commandTopic')} />
            </Field>
          </Section>

          {/* ---------- Advanced ---------- */}
          <Section title="Advanced" collapsible defaultOpen={false}>
            <Field label="MQTT version" error={errors.mqttVersion}>
              <select className="input" {...register('mqttVersion')}>
                <option value="5.0">5.0</option>
                <option value="3.1.1">3.1.1</option>
                <option value="3.1">3.1</option>
              </select>
            </Field>
            <Field label="Connect timeout (s)" error={errors.connectTimeoutSec}>
              <input type="number" className="input font-mono" {...register('connectTimeoutSec', num)} />
            </Field>
            <Field label="Keep alive (s)" error={errors.keepAliveSec}>
              <input type="number" className="input font-mono" {...register('keepAliveSec', num)} />
            </Field>
            <div className="flex items-center justify-between gap-3 self-end pb-2">
              <span className="text-sm text-slate-200">Auto reconnect</span>
              <Switch checked={autoReconnect} onChange={(v) => setValue('autoReconnect', v, { shouldDirty: true })} label="Auto reconnect" />
            </div>
            {autoReconnect && (
              <Field label="Reconnect period (ms)" error={errors.reconnectPeriodMs}>
                <input type="number" className="input font-mono" {...register('reconnectPeriodMs', num)} />
              </Field>
            )}
          </Section>
        </div>

        <footer className="space-y-3 border-t border-white/[0.06] px-6 py-4">
          {test.state !== 'idle' && (
            <div
              role="status"
              className={clsx(
                'flex items-center gap-2 rounded-lg border px-3 py-2 text-xs',
                test.state === 'ok' && 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200',
                test.state === 'fail' && 'border-rose-500/30 bg-rose-500/10 text-rose-200',
                test.state === 'running' && 'border-white/10 bg-white/[0.03] text-slate-300',
              )}
            >
              {test.state === 'running' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : test.state === 'ok' ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
              {test.state === 'running' ? 'Connecting to broker…' : test.msg}
            </div>
          )}
          {saveError && <div role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">{saveError}</div>}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button type="button" className="btn-ghost mr-auto" onClick={runTest} disabled={test.state === 'running'}>
              <PlugZap className="h-4 w-4" /> Test connection
            </button>
            <button type="button" className="btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {editing ? 'Save & reconnect' : 'Add device & connect'}
            </button>
          </div>
        </footer>
      </form>
    </div>
  );
}
