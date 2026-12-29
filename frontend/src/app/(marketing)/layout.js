import { Archivo } from 'next/font/google';
import { SiteFooter } from '@/features/marketing/site-footer';
import { SiteHeader } from '@/features/marketing/site-header';
import './marketing.css';

const archivo = Archivo({ variable: '--font-archivo', subsets: ['latin'], axes: ['wdth'] });

export default function MarketingLayout({ children }) {
  return (
    <div className={`site ${archivo.variable} min-h-dvh overflow-x-clip bg-canvas text-prose text-ink`}>
      <a href="#content" className="sr-only z-50 rounded-control bg-accent-solid px-4 py-2 text-on-accent focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        Skip to content
      </a>
      <SiteHeader />
      <main id="content" tabIndex={-1} className="outline-none">
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}
