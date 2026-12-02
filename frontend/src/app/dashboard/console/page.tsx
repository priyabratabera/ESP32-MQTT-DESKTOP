'use client';

import { useEffect, useState } from 'react';
import RemoteRepl from '@/components/console/RemoteRepl';
import UsbConsole from '@/components/console/UsbConsole';
import { useCurrentUser } from '@/components/dashboard/Shell';
import { PageHeader, Segmented } from '@/components/ui/primitives';

type Mode = 'wifi' | 'usb';
const MODE_KEY = 'so.consoleMode';

export default function DeviceConsolePage() {
  const user = useCurrentUser();
  const [mode, setMode] = useState<Mode>('wifi');

  useEffect(() => {
    try {
      const m = localStorage.getItem(MODE_KEY);
      if (m === 'wifi' || m === 'usb') setMode(m);
    } catch {
      /* ignore */
    }
  }, []);
  const choose = (m: Mode) => {
    setMode(m);
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Device console"
        subtitle="Run MicroPython instructions on the ESP32 and see the result."
        actions={
          <Segmented
            label="Connection"
            value={mode}
            onChange={choose}
            options={[
              { value: 'wifi', label: 'Over Wi-Fi (MQTT)' },
              { value: 'usb', label: 'USB cable (mpremote)' },
            ]}
          />
        }
      />
      {user && user.role !== 'admin' ? (
        <p className="card p-6 text-sm text-slate-400">Only administrators can run code on devices.</p>
      ) : mode === 'wifi' ? (
        <RemoteRepl />
      ) : (
        <UsbConsole />
      )}
    </div>
  );
}
