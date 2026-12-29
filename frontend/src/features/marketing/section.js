import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { ButtonLink } from '@/components/ui/button';
import { cx } from '@/lib/format';
import { TracesArt } from './art/scenes';

export const Container = ({ className, children }) => (
  <div className={cx('mx-auto w-full max-w-[1360px] px-4 md:px-8', className)}>{children}</div>
);

/** A section on the line that runs down the page. */
export function Section({ id, className, children }) {
  return (
    <section id={id} aria-labelledby={id && `${id}-title`} className="scroll-mt-16 border-t border-line/60">
      <Container>
        <div className={cx('signal relative py-20 pl-5 md:py-32 md:pl-12 lg:pl-20', className)}>{children}</div>
      </Container>
    </section>
  );
}

/** The dot marks where the line meets the section. */
export function SectionHeading({ id, title, children, className, isOnLine = true }) {
  return (
    <header className={cx('relative flex max-w-3xl flex-col gap-5', className)}>
      {isOnLine && <span aria-hidden className="absolute top-[0.45em] -left-5 size-[9px] -translate-x-1/2 rounded-full border-2 border-accent bg-canvas text-section md:-left-12 lg:-left-20" />}
      <h2 id={id && `${id}-title`} className="display text-section">
        {title}
      </h2>
      {children && <p className="max-w-[60ch] text-lead text-ink-muted">{children}</p>}
    </header>
  );
}

export const MoreLink = ({ href, children }) => (
  <Link href={href} className="group inline-flex w-fit items-center gap-2 rounded-control py-2 font-medium text-accent">
    {children}
    <ArrowRight aria-hidden size={18} strokeWidth={1.75} className="transition-transform duration-150 group-hover:translate-x-1" />
  </Link>
);

/** items: [name, text]. Rows with lines, not cards. */
export function FactList({ items, className }) {
  return (
    <dl className={cx('flex flex-col border-t border-line', className)}>
      {items.map(([name, text]) => (
        <div key={name} className="grid gap-1 border-b border-line py-5 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:gap-8">
          <dt className="font-medium">{name}</dt>
          <dd className="max-w-[62ch] text-ink-muted">{text}</dd>
        </div>
      ))}
    </dl>
  );
}

export function PageHero({ title, children, action, art: Drawing }) {
  return (
    <Container className="grid items-center gap-12 pt-16 pb-14 md:pt-20 md:pb-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)] lg:gap-8">
      <div>
        <h1 className="display rise max-w-[17ch] text-hero">{title}</h1>
        <p className="rise mt-7 max-w-[52ch] text-lead text-ink-muted" style={{ '--order': 1 }}>
          {children}
        </p>
        {action && (
          <div className="rise mt-9 flex flex-wrap gap-3" style={{ '--order': 2 }}>
            {action}
          </div>
        )}
      </div>
      {Drawing && (
        <div className="rise mx-auto w-full max-w-sm lg:max-w-none" style={{ '--order': 2 }}>
          <Drawing isHero />
        </div>
      )}
    </Container>
  );
}

export const StartButton = ({ children = 'Get started' }) => (
  <ButtonLink href="/register" size="xl" variant="primary" prefetch={false}>
    {children}
  </ButtonLink>
);

export function FinalCall() {
  return (
    <section aria-labelledby="start-title" className="relative overflow-hidden border-t border-line/60 bg-surface">
      <TracesArt />
      <Container className="relative flex flex-col gap-10 py-24 md:py-36 lg:flex-row lg:items-end lg:justify-between">
        <h2 id="start-title" className="display max-w-[14ch] text-hero">
          Send your first event.
        </h2>
        <div className="flex max-w-sm flex-col gap-6">
          <p className="text-lead text-ink-muted">Create an organization, connect an API and publish a workflow. No card is needed.</p>
          <div className="flex flex-wrap gap-3">
            <StartButton />
            <ButtonLink href="/features" size="xl">
              See all features
            </ButtonLink>
          </div>
        </div>
      </Container>
    </section>
  );
}
