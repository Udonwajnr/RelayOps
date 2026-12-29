import { FEATURES, PAGES, SITE_URL } from '@/features/marketing/site';

export default function sitemap() {
  return ['/', ...PAGES.map(({ href }) => href), ...FEATURES.map(({ href }) => href)].map((path) => ({ url: new URL(path, SITE_URL).href }));
}
