'use client';

import { useSyncExternalStore } from 'react';
import { forgetToken, onSessionChange, refreshSession, request, requestSession } from './api-client';

/**
 * Who is signed in. Lives outside React, because the API client changes it too.
 * status: "loading", "authenticated", "anonymous" or "unreachable".
 */
const LOADING = { status: 'loading', user: null, hasExpired: false };
let state = LOADING;
let restoring = null;
const subscribers = new Set();

function set(next) {
  state = { hasExpired: false, user: null, ...next };
  for (const notify of subscribers) notify();
}

onSessionChange({
  session: (user) => set({ status: 'authenticated', user }),
  expired: () => set({ status: 'anonymous', hasExpired: true }),
});

/** Uses the refresh cookie, if there is one, to continue an earlier session. */
export function restoreSession() {
  restoring ??= refreshSession()
    .catch((err) => set({ status: err.status === 401 ? 'anonymous' : 'unreachable' }))
    .finally(() => {
      restoring = null;
    });
  return restoring;
}

export const login = (input) => requestSession('/auth/login', input);
export const register = (input) => requestSession('/auth/register', input);

/** Signs out here even if the API cannot be reached, but says so by throwing. */
export async function logout() {
  try {
    await request('/auth/logout', { method: 'POST', isPublic: true });
  } finally {
    forgetToken();
    set({ status: 'anonymous' });
  }
}

const subscribe = (notify) => {
  subscribers.add(notify);
  return () => subscribers.delete(notify);
};
export const useSession = () =>
  useSyncExternalStore(
    subscribe,
    () => state,
    () => LOADING,
  );

/** For tests. */
export const resetSession = () => {
  forgetToken();
  state = LOADING;
};
