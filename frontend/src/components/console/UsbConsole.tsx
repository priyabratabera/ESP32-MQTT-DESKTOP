'use client';

import '@xterm/xterm/css/xterm.css';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { CornerDownLeft, Play, RefreshCw, RotateCcw, Square, TerminalSquare, Usb, Zap } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { FitAddon } from '@xterm/addon-fit';
import type { Terminal } from '@xterm/xterm';
import { useCurrentUser } from '@/components/dashboard/Shell';
import { api } from '@/lib/api';
import { fetchTicket } from '@/lib/live-socket';

const LIVE_URL = process.env.NEXT_PUBLIC_LIVE_URL ?? 'http://localhost:4000';
const DEFAULT_PORT = '/dev/cu.usbserial-0001';
const PORT_KEY = 'so.serialPort';
const HISTORY_KEY = 'so.replHistory';

type ConsoleState = 'idle' | 'starting' | 'running' | 'exited';
interface ConsoleStatus { state: ConsoleState; port: string | null; command: string | null; startedBy: string | null; startedAt: string | null; exitCode: number | null; error: string | null }
interface SerialPortInfo { port: string; description: string }

const SNIPPETS: Array<{ label: string; code: string }> = [
  { label: 'help()', code: 'help()' },
  { label: 'Firmware', code: 'import os; os.uname()' },
  { label: 'Files', code: 'import os; os.listdir()' },
  { label: 'Free memory', code: 'import gc; gc.collect(); gc.mem_free()' },
  { label: 'CPU MHz', code: 'import machine; machine.freq() // 1_000_000' },
  { label: 'Wi-Fi config', code: 'import network; network.WLAN(network.STA_IF).ifconfig()' },
  { label: 'Unique ID', code: 'import machine, binascii; binascii.hexlify(machine.unique_id())' },
];

const STATE_UI: Record<ConsoleState | 'offline', { label: string; cls: string }> = {
  offline: { label: 'Not connected to API', cls: 'bg-slate-500/10 text-slate-400 ring-slate-500/25' },
  idle: { label: 'Closed', cls: 'bg-slate-500/10 text-slate-300 ring-slate-500/25' },
  starting: { label: 'Connecting…', cls: 'bg-amber-500/10 text-amber-300 ring-amber-500/25' },
  running: { label: 'REPL open', cls: 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/25' },
  exited: { label: 'Exited', cls: 'bg-rose-500/10 text-rose-300 ring-rose-500/25' },
};

function load<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

/** USB serial REPL: runs `mpremote connect <port> repl` on the API host. */
export default function UsbConsole() {
  const user = useCurrentUser();
  const isAdmin = user?.role === 'admin';
  const termEl = useRef<HTMLDivElement>(null);
  const term = useRef<Terminal | null>(null);
  const fit = useRef<FitAddon | null>(null);
  const sock = useRef<Socket | null>(null);
  const pending = useRef<string[]>([]); // output that arrives before the terminal is ready
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState<ConsoleStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [port, setPort] = useState(DEFAULT_PORT);
  const [instruction, setInstruction] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const histPos = useRef(-1);
  const running = status?.state === 'running' || status?.state === 'starting';

  useEffect(() => {
    setPort(load(PORT_KEY, DEFAULT_PORT));
    setHistory(load<string[]>(HISTORY_KEY, []));
  }, []);

  const ports = useQuery({
    queryKey: ['serial-ports'],
    queryFn: () => api<SerialPortInfo[]>('serial/ports'),
    enabled: isAdmin,
  });

  const write = (text: string) => {
    if (term.current) term.current.write(text);
    else pending.current.push(text);
  };

  /* terminal */
  useEffect(() => {
    if (!isAdmin) return;
    let disposed = false;
    let ro: ResizeObserver | null = null;
    (async () => {
      const [{ Terminal }, { FitAddon }] = await Promise.all([import('@xterm/xterm'), import('@xterm/addon-fit')]);
      if (disposed || !termEl.current) return;
      const t = new Terminal({
        cursorBlink: true,
        convertEol: false,
        // xterm measures glyphs on a canvas, which cannot resolve CSS variables — use the real family name
        fontFamily: `${getComputedStyle(document.documentElement).getPropertyValue('--font-mono').trim() || 'ui-monospace'}, Menlo, monospace`,
        fontSize: 13,
        lineHeight: 1.25,
        scrollback: 5000,
        theme: { background: '#050a14', foreground: '#e2e8f0', cursor: '#2dd4bf', selectionBackground: '#2dd4bf44', green: '#34d399', cyan: '#5eead4', yellow: '#e9c46a', red: '#fb7185', brightBlack: '#64748b' },
      });
      const f = new FitAddon();
      t.loadAddon(f);
      t.open(termEl.current);
      f.fit();
      term.current = t;
      fit.current = f;
      pending.current.splice(0).forEach((s) => t.write(s));
      // keystrokes typed directly in the terminal go straight to the REPL
      t.onData((d) => sock.current?.emit('input', d));
      ro = new ResizeObserver(() => f.fit());
      ro.observe(termEl.current);
    })();
    return () => {
      disposed = true;
      ro?.disconnect();
      term.current?.dispose();
      term.current = null;
    };
  }, [isAdmin]);

  /* socket */
  useEffect(() => {
    if (!isAdmin) return;
    const s = io(`${LIVE_URL}/serial`, {
      transports: ['websocket'],
      withCredentials: true,
      auth: (cb) => {
        fetchTicket()
          .then((token) => cb({ token }))
          .catch(() => cb({ token: '' }));
      },
    });
    sock.current = s;
    s.on('connect', () => setConnected(true));
    s.on('disconnect', () => setConnected(false));
    s.on('auth_error', (e: { message: string }) => setError(e.message));
    s.on('snapshot', (snap: { status: ConsoleStatus; scrollback: string }) => {
      setStatus(snap.status);
      term.current?.reset();
      if (snap.scrollback) write(snap.scrollback);
      if (snap.status.port) setPort(snap.status.port);
    });
    s.on('status', (st: ConsoleStatus) => setStatus(st));
    s.on('output', (text: string) => write(text));
    return () => {
      s.disconnect();
      sock.current = null;
    };
  }, [isAdmin]);

  const emit = useCallback((event: string, payload?: unknown) => {
    setError(null);
    sock.current?.emit(event, payload, (r: { ok: boolean; error?: string }) => !r.ok && setError(r.error ?? 'Request failed'));
  }, []);

  const open = () => {
    save(PORT_KEY, port);
    term.current?.reset();
    emit('open', { port: port.trim() });
    term.current?.focus();
  };

  /** Send a Python instruction. Multi-line code uses the REPL's paste mode (Ctrl-E … Ctrl-D). */
  const send = (code: string) => {
    const text = code.replace(/\r\n/g, '\n').trimEnd();
    if (!text) return;
    emit('input', text.includes('\n') ? `\x05${text.replace(/\n/g, '\r')}\x04` : `${text}\r`);
    const next = [text, ...history.filter((h) => h !== text)].slice(0, 50);
    setHistory(next);
    save(HISTORY_KEY, next);
    histPos.current = -1;
    setInstruction('');
  };

  const onInstructionKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send(instruction);
    } else if (e.key === 'ArrowUp' && !instruction.includes('\n') && history.length) {
      e.preventDefault();
      histPos.current = Math.min(history.length - 1, histPos.current + 1);
      setInstruction(history[histPos.current]);
    } else if (e.key === 'ArrowDown' && histPos.current >= 0) {
      e.preventDefault();
      histPos.current -= 1;
      setInstruction(histPos.current >= 0 ? history[histPos.current] : '');
    }
  };

  if (user && !isAdmin) {
    return <p className="card p-6 text-sm text-slate-400">Only administrators can open the device console.</p>;
  }

  const ui = STATE_UI[connected ? status?.state ?? 'idle' : 'offline'];
  const command = `mpremote connect ${port.trim() || DEFAULT_PORT} repl`;

  return (
    <div className="space-y-4">
      {/* connection */}
      <section className="card p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <p className="text-xs text-slate-400">Runs <code className="font-mono text-slate-300">mpremote</code> on the API host — the ESP32 must be plugged into that computer by USB.</p>
          <span className={clsx('chip', ui.cls)}><span className="h-1.5 w-1.5 rounded-full bg-current" /> {ui.label}</span>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[240px] flex-1">
            <label htmlFor="serial-port" className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-300">
              <Usb className="h-3.5 w-3.5 text-brand-300" /> Serial port
            </label>
            <div className="flex gap-2">
              <input
                id="serial-port"
                list="serial-ports"
                className="input font-mono"
                value={port}
                onChange={(e) => setPort(e.target.value)}
                disabled={running}
                spellCheck={false}
                autoComplete="off"
              />
              <datalist id="serial-ports">
                {ports.data?.map((p) => <option key={p.port} value={p.port}>{p.description}</option>)}
              </datalist>
              <button className="btn-ghost shrink-0 px-2.5" onClick={() => ports.refetch()} disabled={ports.isFetching} aria-label="Rescan serial ports" title="Rescan serial ports">
                <RefreshCw className={clsx('h-4 w-4', ports.isFetching && 'animate-spin')} />
              </button>
            </div>
          </div>
          {running ? (
            <button className="btn bg-rose-500 text-white hover:bg-rose-400" onClick={() => emit('close')}>
              <Square className="h-4 w-4" /> Disconnect
            </button>
          ) : (
            <button className="btn-primary" onClick={open} disabled={!connected || !port.trim()}>
              <Play className="h-4 w-4" /> Connect REPL
            </button>
          )}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
          <span>
            Command: <code className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-slate-200">{command}</code>
          </span>
          <span>
            {ports.data
              ? ports.data.length
                ? `Detected: ${ports.data.map((p) => p.port).join(', ')}`
                : 'No USB serial device detected on the API host — plug the ESP32 in and rescan.'
              : ports.isError
                ? 'Could not scan ports'
                : 'Scanning ports…'}
          </span>
        </div>
        {(error || status?.error) && <p className="mt-2 text-xs text-rose-300" role="alert">{error ?? status?.error}</p>}
        {status?.startedBy && running && <p className="mt-1 text-[11px] text-slate-500">Session opened by {status.startedBy} · shared with every admin viewing this page · closes 1 min after the last viewer leaves</p>}
      </section>

      {/* terminal */}
      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-2">
          <span className="flex items-center gap-2 text-xs font-medium text-slate-300"><TerminalSquare className="h-4 w-4 text-brand-300" /> REPL {status?.port ? <span className="font-mono text-slate-500">{status.port}</span> : null}</span>
          <div className="flex flex-wrap gap-1.5">
            <button className="btn-ghost px-2.5 py-1 text-xs" disabled={!running} onClick={() => emit('input', '\x03')} title="Ctrl-C: stop the running program and get a >>> prompt">
              <Zap className="h-3.5 w-3.5" /> Interrupt (Ctrl-C)
            </button>
            <button className="btn-ghost px-2.5 py-1 text-xs" disabled={!running} onClick={() => emit('input', '\x04')} title="Ctrl-D at the >>> prompt: soft reboot, re-runs boot.py / main.py">
              <RotateCcw className="h-3.5 w-3.5" /> Soft reset (Ctrl-D)
            </button>
            <button className="btn-ghost px-2.5 py-1 text-xs" onClick={() => term.current?.clear()}>Clear</button>
          </div>
        </div>
        <div className="bg-[#050a14] p-2">
          <div ref={termEl} className="h-[440px] w-full" aria-label="MicroPython REPL terminal" />
        </div>

        {/* instruction box */}
        <div className="border-t border-white/[0.06] p-3">
          <div className="flex gap-2">
            <label htmlFor="repl-instruction" className="sr-only">Instruction to send</label>
            <textarea
              id="repl-instruction"
              rows={instruction.includes('\n') ? Math.min(8, instruction.split('\n').length) : 1}
              className="input resize-none font-mono"
              placeholder={running ? 'Type a Python instruction, e.g. print("hello")  ·  Enter to send · Shift+Enter for a new line · ↑ history' : 'Connect the REPL to send instructions'}
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              onKeyDown={onInstructionKey}
              disabled={!running}
              spellCheck={false}
            />
            <button className="btn-primary shrink-0 self-start" onClick={() => send(instruction)} disabled={!running || !instruction.trim()}>
              <CornerDownLeft className="h-4 w-4" /> Send
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {SNIPPETS.map((s) => (
              <button
                key={s.label}
                className="rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 font-mono text-[11px] text-slate-300 hover:border-brand-400/40 hover:text-brand-200 disabled:opacity-40"
                disabled={!running}
                onClick={() => send(s.code)}
                title={s.code}
              >
                {s.label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-slate-500">
            The ESP32 must be plugged into the computer running the API, with MicroPython firmware. Close Thonny / Arduino serial monitor first — a serial port can only be open in one program.
            Typing directly in the terminal also works (tab completion, Ctrl-C, Ctrl-D).
          </p>
        </div>
      </section>
    </div>
  );
}
