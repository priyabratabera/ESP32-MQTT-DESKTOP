import type { Metadata, Viewport } from 'next';
import { Inter, JetBrains_Mono, Orbitron } from 'next/font/google';
import './globals.css';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-mono', display: 'swap' });
/** Robotic display face for HUD read-outs (globe scanner). */
const robot = Orbitron({ subsets: ['latin'], weight: ['500', '700'], variable: '--font-robot', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'SensorOps · ESP32 Fleet Intelligence', template: '%s · SensorOps' },
  description: 'Enterprise monitoring console for ESP32 sensor networks.',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: '#050a14' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${mono.variable} ${robot.variable}`}>
      <body className="min-h-screen font-sans">{children}</body>
    </html>
  );
}
