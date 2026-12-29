import { SearchX } from 'lucide-react';
import { ButtonLink } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/states';

export const metadata = { title: 'Not found' };

export default function NotFound() {
  return (
    <main className="flex min-h-dvh items-center justify-center">
      <h1 className="sr-only">Not found</h1>
      <EmptyState icon={SearchX} title="This page does not exist" action={<ButtonLink href="/">Go to RelayOps</ButtonLink>}>
        Check the address, or start from the overview.
      </EmptyState>
    </main>
  );
}
