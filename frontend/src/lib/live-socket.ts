'use client';

import { useEffect } from 'react';
import { io, type Socket } from 'socket.io-client';
import { api } from './api';
import { deviceFeed, type LinkInfo } from './device-feed';

interface LiveMessage {
  connectionId: string;
  topic: string;
  payload: unknown;
  valid: boolean;
  receivedAt: string;
}

const LIVE_URL = process.env.NEXT_PUBLIC_LIVE_URL ?? 'http://localhost:4000';

export async function fetchTicket(): Promise<string> {
  const res = await fetch('/api/auth/socket-ticket', { method: 'POST', cache: 'no-store' });
  if (res.status === 401) {
    window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}&expired=1`;
    throw new Error('Session expired');
  }
  if (!res.ok) throw new Error('Could not obtain realtime ticket');
  return (await res.json()).ticket;
}

function apply(m: LiveMessage) {
  const at = Date.parse(m.receivedAt) || Date.now();
  if (m.valid) deviceFeed.ingest(m.topic, m.payload, at, m.connectionId);
  else deviceFeed.rejectRaw(m.topic, m.payload, at);
}

/**
 * Keeps one Socket.IO connection to the NestJS /live gateway for the dashboard session and
 * feeds the device store. A fresh 60 s ticket is fetched for every (re)connection attempt.
 */
export function useLiveConnection() {
  useEffect(() => {
    let socket: Socket | null = null;
    deviceFeed.setSocket('connecting');

    socket = io(`${LIVE_URL}/live`, {
      transports: ['websocket'],
      withCredentials: true,
      auth: (cb) => {
        fetchTicket()
          .then((token) => cb({ token }))
          .catch(() => cb({ token: '' }));
      },
      reconnectionDelay: 1500,
      reconnectionDelayMax: 10000,
    });

    socket.on('connect', () => deviceFeed.setSocket('connected'));
    socket.on('disconnect', () => deviceFeed.setSocket('connecting'));
    socket.on('connect_error', (e) => deviceFeed.setSocket('error', e.message));
    socket.on('auth_error', () => deviceFeed.setSocket('error', 'Realtime authentication failed'));
    socket.on('snapshot', (s: { links: LinkInfo[]; messages: LiveMessage[] }) => {
      deviceFeed.setLinks(s.links);
      [...s.messages].sort((a, b) => a.receivedAt.localeCompare(b.receivedAt)).forEach(apply);
    });
    socket.on('mqtt:state', (l: LinkInfo) => deviceFeed.setLink(l));
    socket.on('mqtt:removed', (r: { connectionId: string }) => deviceFeed.removeLink(r.connectionId));
    socket.on('mqtt:message', apply);

    // Commands go over REST so they are authenticated, validated and auditable server-side.
    deviceFeed.setCommandTransport({
      publish: async (deviceId, command) => {
        if (command.command === 'power') {
          await api(`devices/${encodeURIComponent(deviceId)}/${command.state === 'ON' ? 'on' : 'off'}`, { method: 'POST' });
          return;
        }
        const dev = encodeURIComponent(deviceId);
        if (command.command === 'led') {
          await api(`devices/${dev}/leds/${command.led}/${command.state === 'ON' ? 'on' : 'off'}`, { method: 'POST' });
          return;
        }
        await api(`devices/${dev}/led-mode/${command.mode.toLowerCase()}`, { method: 'POST' });
      },
    });

    return () => {
      deviceFeed.setCommandTransport(null);
      socket?.close();
      deviceFeed.setSocket('idle');
    };
  }, []);
}
