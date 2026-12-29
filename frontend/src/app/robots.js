import { SITE_URL } from '@/features/marketing/site';

export default function robots() {
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/o$', '/o/', '/organizations', '/invitations'] },
    sitemap: new URL('/sitemap.xml', SITE_URL).href,
  };
}
