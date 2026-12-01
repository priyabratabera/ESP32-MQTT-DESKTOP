'use client';

import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Loader2, Wand2 } from 'lucide-react';
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { api } from '@/lib/api';
import { mismatchedIds, useDeviceFeed, type LinkInfo } from '@/lib/device-feed';

/**
 * Warns when a connection receives payloads whose device_id differs from the registered Device ID,
 * and offers a one-click fix. Renders nothing when everything matches.
 */
export default function IdMismatch({ link, compact = false }: { link: LinkInfo | undefined; compact?: boolean }) {
  const ids = useDeviceFeed(useShallow((s) => mismatchedIds(s, link)));
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!link || !ids.length) return null;

  async function adopt(id: string) {
    setBusy(id);
    setError(null);
    try {
      await api(`mqtt/connections/${link!.connectionId}`, { method: 'PATCH', body: JSON.stringify({ deviceId: id }) });
      await qc.invalidateQueries({ queryKey: ['mqtt-connections'] });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div role="alert" className="flex flex-col gap-3 rounded-xl border border-amber-500/30 bg-amber-500/[0.08] px-4 py-3 sm:flex-row sm:items-center">
      <AlertTriangle className="h-5 w-5 shrink-0 text-amber-300" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium text-amber-100">
          Device ID mismatch on <span className="font-mono">{link.name}</span>
        </p>
        <p className={compact ? 'text-xs text-amber-200/80' : 'text-xs text-amber-200/80 sm:text-sm'}>
          Messages are arriving with <span className="font-mono text-amber-100">device_id: {ids.map((i) => `"${i}"`).join(', ')}</span>, but this device is
          registered as <span className="font-mono text-amber-100">{link.deviceId}</span>, so they aren&apos;t shown on its panels or stored.
        </p>
        {error && <p className="mt-1 text-xs text-rose-300">{error}</p>}
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        {ids.map((id) => (
          <button key={id} className="btn bg-amber-400 px-3 py-1.5 text-xs font-semibold text-ink-950 hover:bg-amber-300" onClick={() => adopt(id)} disabled={!!busy}>
            {busy === id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />} Use {id}
          </button>
        ))}
      </div>
    </div>
  );
}
