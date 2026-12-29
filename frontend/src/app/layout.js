import { Geist, Geist_Mono } from 'next/font/google';
import { SITE_URL } from '@/features/marketing/site';
import { THEME_SCRIPT } from '@/lib/preferences';
import './globals.css';

const geistSans = Geist({ variable: '--font-geist-sans', subsets: ['latin'] });
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'] });

export const metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: 'RelayOps', template: '%s · RelayOps' },
  description: 'Automate workflows and connect APIs, with a clear record of every execution.',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
