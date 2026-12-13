'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { CornerDownLeft, Loader2, Trash2, Wifi } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';

interface Conn { id: string; device: { id: string; hardwareId: string; name: string }; live?: { state: string; canCommand: boolean } | null }
interface ExecResult { messageId: number; topic: string; roundTripMs: number; ok: boolean; output: string; result: string | null; error: string | null; ms: number | null }
interface Entry { id: number; device: string; code: string; at: Date; pending: boolean; res?: ExecResult; fail?: string }

/** Commands understood by the C++ firmware's remote console (main/remote_console.cpp). */
export const SNIPPETS: Array<{ label: string; code: string }> = [
  { label: 'Help', code: 'help' },
  { label: 'Read sensor', code: 'sensor.read_data()' },
  { label: 'Sensor error', code: 'sensor.last_error' },
  { label: 'Wi-Fi info', code: 'wifi.get_network_info()' },
  { label: 'Signal (dBm)', code: 'wifi.get_signal_strength()' },
  { label: 'IP address', code: 'wifi.get_ip()' },
  { label: 'Location', code: 'location.get_location()' },
  { label: 'Free memory', code: 'gc.mem_free()' },
  { label: 'Uptime (s)', code: 'uptime' },
  { label: 'Power state', code: 'commands.power_on' },
];

const HISTORY_KEY = 'so.replHistory';
const DEVICE_KEY = 'so.replDevice';

function load<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* ignore */
  }
}

/**
 * Remote console over MQTT: the command typed here is published to the device's command topic as
 * {"command":"EXEC","code":…}; the C++ firmware's remote console runs it and replies on <base>/repl.
 */
export default function RemoteRepl() {
  const [device, setDevice] = useState('');
  const [code, setCode] = useState('');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [history, setHistory] = useState<string[]>([]);
  const histPos = useRef(-1);
  const seq = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);

  const conns = useQuery({ queryKey: ['mqtt-connections'], queryFn: () => api<Conn[]>('mqtt/connections'), refetchInterval: 10_000 });

  useEffect(() => setHistory(load<string[]>(HISTORY_KEY, [])), []);
  useEffect(() => {
    if (device || !conns.data?.length) return;
    const saved = load<string>(DEVICE_KEY, '');
    setDevice(conns.data.some((c) => c.device.hardwareId === saved) ? saved : conns.data[0].device.hardwareId);
  }, [conns.data, device]);
  useEffect(() => {
    // braces matter: newer browsers return a Promise from scrollIntoView, which React would treat as a cleanup
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [entries]);

  const link = conns.data?.find((c) => c.device.hardwareId === device)?.live;
  const ready = !!device && !!link?.canCommand;

  const run = useMutation({
    mutationFn: (v: { device: string; code: string }) =>
      api<ExecResult>(`devices/${encodeURIComponent(v.device)}/exec`, { method: 'POST', body: JSON.stringify({ code: v.code, timeoutMs: 15000 }) }),
  });

  const send = (raw: string) => {
    const text = raw.replace(/\r\n/g, '\n').trimEnd();
    if (!text || !ready) return;
    const id = ++seq.current;
    setEntries((e) => [...e, { id, device, code: text, at: new Date(), pending: true }].slice(-200));
    const next = [text, ...history.filter((h) => h !== text)].slice(0, 50);
    setHistory(next);
    save(HISTORY_KEY, next);
    save(DEVICE_KEY, device);
    histPos.current = -1;
    setCode('');
    run.mutate(
      { device, code: text },
      {
        onSuccess: (res) => setEntries((e) => e.map((x) => (x.id === id ? { ...x, pending: false, res } : x))),
        onError: (err) => setEntries((e) => e.map((x) => (x.id === id ? { ...x, pending: false, fail: (err as Error).message } : x))),
      },
    );
  };

  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send(code);
    } else if (e.key === 'ArrowUp' && !code.includes('\n') && history.length) {
      e.preventDefault();
      histPos.current = Math.min(history.length - 1, histPos.current + 1);
      setCode(history[histPos.current]);
    } else if (e.key === 'ArrowDown' && histPos.current >= 0) {
      e.preventDefault();
      histPos.current -= 1;
      setCode(histPos.current >= 0 ? history[histPos.current] : '');
    }
  };

  const busy = entries.some((e) => e.pending);

  return (
    <div className="space-y-4">
      <section className="card p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[240px]">
            <label htmlFor="repl-device" className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-300">
              <Wifi className="h-3.5 w-3.5 text-brand-300" /> Device
            </label>
            <select id="repl-device" className="input" value={device} onChange={(e) => setDevice(e.target.value)}>
              {conns.data?.map((c) => (
                <option key={c.id} value={c.device.hardwareId}>
                  {c.device.name} ({c.device.hardwareId})
                </option>
              ))}
            </select>
          </div>
          <span className={clsx('chip mb-2', ready ? 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/25' : 'bg-slate-500/10 text-slate-400 ring-slate-500/25')}>
            <span className="h-1.5 w-1.5 rounded-full bg-current" /> {ready ? 'Broker connected · ready' : link ? `Broker ${link.state}` : 'No connection'}
          </span>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-slate-500">
          Commands are published to the device&apos;s command topic as{' '}
          <code className="rounded bg-white/5 px-1 font-mono text-slate-300">{'{"command":"EXEC","code":"…"}'}</code>. The ESP32&apos;s C++ firmware runs them in its remote console and replies on{' '}
          <code className="rounded bg-white/5 px-1 font-mono text-slate-300">…/repl</code>. It understands a fixed set of commands (not Python): send{' '}
          <code className="rounded bg-white/5 px-1 font-mono text-slate-300">help</code> for the list.
        </p>
      </section>

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-2">
          <span className="text-xs font-medium text-slate-300">Session · {device || '—'}</span>
          <button className="btn-ghost px-2.5 py-1 text-xs" onClick={() => setEntries([])} disabled={!entries.length}>
            <Trash2 className="h-3.5 w-3.5" /> Clear
          </button>
        </div>
        <div className="h-[420px] overflow-y-auto bg-[#050a14] px-4 py-3 font-mono text-[13px] leading-relaxed" role="log" aria-live="polite" aria-label="Remote REPL output">
          {entries.length === 0 && <p className="text-slate-500">Send a console command below (try help) — it runs on the device and the result appears here.</p>}
          {entries.map((e) => (
            <div key={e.id} className="mb-3">
              <div className="flex items-start gap-2">
                <span className="select-none text-brand-400">&gt;&gt;&gt;</span>
                <pre className="whitespace-pre-wrap break-words text-slate-100">{e.code}</pre>
              </div>
              {e.pending && (
                <p className="mt-1 flex items-center gap-1.5 text-slate-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> waiting for {e.device}…</p>
              )}
              {e.res && (
                <>
                  {e.res.output && <pre className="mt-0.5 whitespace-pre-wrap break-words text-slate-300">{e.res.output.replace(/\n$/, '')}</pre>}
                  {e.res.result !== null && <pre className="mt-0.5 whitespace-pre-wrap break-words text-emerald-300">{e.res.result}</pre>}
                  {e.res.error && <pre className="mt-0.5 whitespace-pre-wrap break-words text-rose-300">{e.res.error.replace(/\n$/, '')}</pre>}
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    {e.at.toLocaleTimeString()} · ran in {e.res.ms ?? '?'} ms on device · round trip {e.res.roundTripMs} ms · message {e.res.messageId}
                  </p>
                </>
              )}
              {e.fail && <p className="mt-0.5 whitespace-pre-wrap text-amber-300">{e.fail}</p>}
            </div>
          ))}
          <div ref={endRef} />
        </div>

        <div className="border-t border-white/[0.06] p-3">
          <div className="flex gap-2">
            <label htmlFor="remote-instruction" className="sr-only">Console command</label>
            <textarea
              id="remote-instruction"
              rows={code.includes('\n') ? Math.min(8, code.split('\n').length) : 1}
              className="input resize-none font-mono"
              placeholder={ready ? 'Console command, e.g. sensor.read_data()  ·  help for the list · Enter to send · ↑ history' : 'The device\'s broker connection must be up to send commands'}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              onKeyDown={onKey}
              disabled={!ready}
              spellCheck={false}
            />
            <button className="btn-primary shrink-0 self-start" onClick={() => send(code)} disabled={!ready || !code.trim() || busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CornerDownLeft className="h-4 w-4" />} Run
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {SNIPPETS.map((s) => (
              <button
                key={s.label}
                className="rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 font-mono text-[11px] text-slate-300 hover:border-brand-400/40 hover:text-brand-200 disabled:opacity-40"
                disabled={!ready || busy}
                onClick={() => send(s.code)}
                title={s.code}
              >
                {s.label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-slate-500">Use the Restart device button on the dashboard to reboot (it asks for confirmation). Replies time out after 15 s.</p>
        </div>
      </section>
    </div>
  );
}
