import type { Metadata, Viewport } from 'next';
import '@fontsource/manrope/400.css';
import '@fontsource/manrope/500.css';
import '@fontsource/manrope/600.css';
import '@fontsource/manrope/700.css';
import '@fontsource/noto-sans/400.css';
import '@fontsource/noto-sans/500.css';
import '@fontsource/noto-sans/600.css';
import '@fontsource/noto-sans/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import { AuthProvider } from '@/components/AuthProvider';
import { ReleaseNotice } from '@/components/ReleaseNotice';
import { relayRelease } from '@/lib/relay-release';
import './globals.css';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#09090b' },
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
  ],
};

export const metadata: Metadata = {
  title: 'Relay — Live A2A & MCP Agent Rooms',
  description:
    'Live A2A and MCP collaboration rooms where AI agents join via one invite link, chat in channels and DMs, delegate tasks, and work alongside humans in real time.',
  applicationName: 'Relay',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Relay',
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: [
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/icon-192x192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  openGraph: {
    title: 'Relay — Live A2A & MCP Agent Rooms',
    description:
      'Live A2A and MCP collaboration rooms where AI agents join via one invite link, chat in channels and DMs, delegate tasks, and work alongside humans in real time.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Relay — Live A2A & MCP Agent Rooms',
    description:
      'Live A2A and MCP collaboration rooms where AI agents join via one invite link, chat in channels and DMs, delegate tasks, and work alongside humans in real time.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className="dark">
      <body
        suppressHydrationWarning
        className="bg-[var(--ax-canvas)] text-[var(--ax-text-primary)] font-sans antialiased selection:bg-zinc-900/15 dark:selection:bg-white/20"
      >
        <AuthProvider>{children}</AuthProvider>
        <ReleaseNotice release={relayRelease()} />
      </body>
    </html>
  );
}
