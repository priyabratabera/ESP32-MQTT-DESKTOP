'use client';

import clsx from 'clsx';
import { AlertTriangle, CheckCircle2, Loader2, RotateCcw, XCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '@/lib/api';
import type { DeviceState } from '@/lib/device-feed';

/** Heartbeats arrive every ~2 s, so this much silence after the command means the board went down. */
const QUIET_MS = 6_000;
/** No confirmation and no silence by then: the firmware most likely does not handle RESTART. */
const NO_SIGN_MS = 30_000;
/** Down for longer than this: something is wrong (power, Wi-Fi, boot loop). */
const NOT_BACK_MS = 120_000;

type Phase =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'sent'; at: number }
  | { kind: 'down'; at: number; downAt: number }
  | { kind: 'back'; at: number; backAt: number }
  | { kind: 'no-sign'; at: number }
  | { kind: 'not-back'; at: number; downAt: number }
  | { kind: 'error'; message: string };

const hms = (t: number) => new Date(t).toLocaleTimeString([], { hour12: false });
const lastHeard = (d?: DeviceState) => Math.max(d?.telemetryAt ?? 0, d?.statusAt ?? 0);

/**
 * Remote restart: sends RESTART to the device (admin only, confirmed first), then follows the
 * reboot from the live feed — confirmation, the board going quiet, and its first message back.
 */
export default function RestartControl({
  device, hardwareId, online, isAdmin, compact = false,
}: {
  device?: DeviceState;
  hardwareId?: string;
  /** Device is reporting right now (a restart command to an offline board would go nowhere). */
  online: boolean;
  isAdmin: boolean;
  compact?: boolean;
}) {
  const [confirm, setConfirm] = useState(false);
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [now, setNow] = useState(() => Date.now());
  const deviceRef = useRef(device);
  deviceRef.current = device;

  const tracking = phase.kind === 'sent' || phase.kind === 'down';
  useEffect(() => {
    if (!tracking) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [tracking]);

  // follow the reboot from what the live feed hears
  useEffect(() => {
    const heard = lastHeard(device);
    if (phase.kind === 'sent') {
      const acked = (device?.restartAckAt ?? 0) >= phase.at;
      const quietFor = now - Math.max(heard, phase.at);
      if (quietFor >= QUIET_MS) setPhase({ kind: 'down', at: phase.at, downAt: Math.max(heard, phase.at) });
      else if (!acked && now - phase.at >= NO_SIGN_MS) setPhase({ kind: 'no-sign', at: phase.at });
    } else if (phase.kind === 'down') {
      if (heard > phase.downAt + 1000) setPhase({ kind: 'back', at: phase.at, backAt: heard });
      else if (now - phase.downAt >= NOT_BACK_MS) setPhase({ kind: 'not-back', at: phase.at, downAt: phase.downAt });
    }
  }, [now, device, phase]);

  // a device that comes back after we gave up still counts as back
  useEffect(() => {
    if (phase.kind === 'not-back' && lastHeard(device) > phase.downAt + 1000) setPhase({ kind: 'back', at: phase.at, backAt: lastHeard(device) });
  }, [device, phase]);

  const send = async () => {
    if (!hardwareId) return;
    setConfirm(false);
    setPhase({ kind: 'sending' });
    try {
      await api(`devices/${encodeURIComponent(hardwareId)}/restart`, { method: 'POST' });
      const at = Date.now();
      setNow(at);
      setPhase({ kind: 'sent', at });
    } catch (e) {
      setPhase({ kind: 'error', message: (e as Error).message });
    }
  };

  const busy = phase.kind === 'sending' || tracking;
  const disabledReason = !isAdmin ? 'Only administrators can restart devices' : !hardwareId ? 'No device selected' : !online ? 'The device is offline — it cannot receive a restart' : null;
  const acked = (device?.restartAckAt ?? 0) >= ('at' in phase ? phase.at : Infinity);

  const status = (() => {
    switch (phase.kind) {
      case 'sending':
        return { tone: 'busy', text: 'Sending restart…' };
      case 'sent':
        return { tone: 'busy', text: acked ? `Device confirmed · rebooting…` : `Sent ${hms(phase.at)} · waiting for the device…` };
      case 'down':
        return { tone: 'busy', text: `Rebooting · offline ${Math.max(0, Math.round((now - phase.downAt) / 1000))} s…` };
      case 'back':
        return { tone: 'good', text: `Back online at ${hms(phase.backAt)} · took ${Math.round((phase.backAt - phase.at) / 1000)} s` };
      case 'no-sign':
        return { tone: 'warn', text: 'No sign of a restart after 30 s. Check that the firmware is running and subscribed to its …/commands topic.' };
      case 'not-back':
        return { tone: 'bad', text: `Not back after ${Math.round(NOT_BACK_MS / 60000)} min — check the board's power and Wi-Fi.` };
      case 'error':
        return { tone: 'bad', text: phase.message };
      default:
        return null;
    }
  })();

  const button = (
    <button
      type="button"
      onClick={() => setConfirm(true)}
      disabled={!!disabledReason || busy}
      title={disabledReason ?? 'Restart the ESP32'}
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-lg border font-medium transition disabled:cursor-not-allowed disabled:opacity-45',
        'border-amber-400/30 bg-amber-400/[0.06] text-amber-200 hover:border-amber-300/60 hover:bg-amber-400/[0.12]',
        compact ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-[13px]',
      )}
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
      {busy ? 'Restarting…' : 'Restart device'}
    </button>
  );

  return (
    <div className={clsx('flex', compact ? 'items-center gap-2' : 'flex-col items-center gap-1.5')}>
      {button}
      {status && (
        <span
          role="status"
          aria-live="polite"
          className={clsx(
            'flex items-start gap-1 text-[11px] leading-snug',
            compact ? 'max-w-[320px]' : 'max-w-[190px] text-center',
            status.tone === 'good' && 'text-emerald-300',
            status.tone === 'warn' && 'text-amber-300',
            status.tone === 'bad' && 'text-rose-300',
            status.tone === 'busy' && 'text-slate-300',
          )}
        >
          {status.tone === 'good' && <CheckCircle2 className="mt-px h-3.5 w-3.5 shrink-0" />}
          {status.tone === 'bad' && <XCircle className="mt-px h-3.5 w-3.5 shrink-0" />}
          {status.text}
        </span>
      )}

      {confirm &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="alertdialog" aria-modal="true" aria-labelledby="restart-title" aria-describedby="restart-desc">
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setConfirm(false)} />
            <div className="relative w-full max-w-md animate-fade-up rounded-xl border border-white/10 bg-ink-900 p-6 shadow-2xl">
              <h2 id="restart-title" className="flex items-center gap-2 text-base font-semibold text-white">
                <AlertTriangle className="h-5 w-5 text-amber-400" /> Restart {hardwareId}?
              </h2>
              <div id="restart-desc" className="mt-2 space-y-2 text-sm text-slate-400">
                <p>The board reboots immediately. It stops sending readings for a few seconds while it starts up and reconnects to Wi-Fi and the broker.</p>
                <p>Any variables set from the device console are lost.</p>
              </div>
              <div className="mt-6 flex justify-end gap-2">
                <button className="btn-ghost" onClick={() => setConfirm(false)} autoFocus>
                  Cancel
                </button>
                <button className="btn bg-amber-500 text-ink-950 hover:bg-amber-400" onClick={send}>
                  <RotateCcw className="h-4 w-4" /> Restart now
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
