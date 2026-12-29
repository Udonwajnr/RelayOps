'use client';

import { useEffect } from 'react';
import { ErrorState } from '@/components/ui/states';

export default function PageError({ error, retry }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <ErrorState
      title="This page stopped working"
      error={{ message: 'Something unexpected happened while showing it. Your data is not affected.' }}
      onRetry={() => retry()}
    />
  );
}
