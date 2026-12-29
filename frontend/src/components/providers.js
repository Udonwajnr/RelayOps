'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useSession } from '@/lib/session';
import { Toaster } from './ui/toaster';

export const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // Client errors stay the same when repeated. The API client already handles 401.
        retry: (count, err) => count < 2 && (err.status === 0 || err.status >= 500),
      },
      mutations: { retry: false },
    },
  });

/** Someone else may sign in next on this device. */
function ClearOnSignOut({ client }) {
  const { status } = useSession();
  useEffect(() => {
    if (status === 'anonymous') client.clear();
  }, [status, client]);
  return null;
}

export function Providers({ children }) {
  const [client] = useState(createQueryClient);
  return (
    <QueryClientProvider client={client}>
      <ClearOnSignOut client={client} />
      {children}
      <Toaster />
    </QueryClientProvider>
  );
}
