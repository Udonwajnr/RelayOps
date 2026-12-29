import { useSyncExternalStore } from 'react';

/** Replaces next/navigation: the address is jsdom's, and `navigation.params` are the route's. */
export const navigation = { params: {} };
const subscribers = new Set();
const notify = () => subscribers.forEach((callback) => callback());
// Next.js also notices changes that are made directly.
for (const method of ['pushState', 'replaceState']) {
  const original = window.history[method].bind(window.history);
  window.history[method] = (...args) => {
    original(...args);
    notify();
  };
}
const go = (method) => (href) => window.history[method](null, '', href);
export function visit(href, params = {}) {
  navigation.params = params;
  go('replaceState')(href);
}
const router = { push: go('pushState'), replace: go('replaceState'), refresh: () => {}, back: () => {}, prefetch: () => {} };

const useAddress = () =>
  useSyncExternalStore(
    (callback) => {
      subscribers.add(callback);
      return () => subscribers.delete(callback);
    },
    () => window.location.href,
  );
export const useRouter = () => router;
export const usePathname = () => new URL(useAddress()).pathname;
export const useSearchParams = () => new URLSearchParams(new URL(useAddress()).search);
export const useParams = () => navigation.params;
export const redirect = router.replace;
export const notFound = () => {
  throw new Error('NOT_FOUND');
};
export const useSelectedLayoutSegment = () => null;
export const useSelectedLayoutSegments = () => [];
