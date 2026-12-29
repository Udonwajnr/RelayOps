import { ChevronRight } from 'lucide-react';
import Link from 'next/link';

/** breadcrumbs: { label, href }, without the current page. */
export function PageHeader({ title, badge, description, breadcrumbs = [], actions }) {
  return (
    <div className="flex flex-col gap-2">
      {breadcrumbs.length > 0 && (
        <nav aria-label="Breadcrumb">
          <ol className="flex flex-wrap items-center gap-1 text-caption text-ink-subtle">
            {breadcrumbs.map(({ label, href }) => (
              <li key={href} className="flex items-center gap-1">
                <Link href={href} className="rounded-control hover:text-ink hover:underline">
                  {label}
                </Link>
                <ChevronRight aria-hidden size={12} />
              </li>
            ))}
            <li aria-current="page" className="max-w-60 truncate">
              {title}
            </li>
          </ol>
        </nav>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="min-w-0 text-title font-semibold tracking-tight break-words">{title}</h1>
            {badge}
          </div>
          {description && <div className="max-w-prose text-ink-muted">{description}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function Section({ title, description, action, children, className = '' }) {
  return (
    <section className={`flex min-w-0 flex-col gap-3 ${className}`}>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-heading font-semibold">{title}</h2>
          {description && <p className="max-w-prose text-ink-muted">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export const Card = ({ className = '', children }) => (
  <div className={`rounded-card border border-line bg-surface p-4 md:p-6 ${className}`}>{children}</div>
);

/** One figure. `href` leads to the rows behind it. */
export function StatCard({ label, value, note, href, tone = '' }) {
  const content = (
    <>
      <dt className="text-caption text-ink-muted">{label}</dt>
      <dd className={`text-title font-semibold tracking-tight tabular-nums ${tone}`}>{value}</dd>
      {note && <dd className="text-caption text-ink-subtle">{note}</dd>}
    </>
  );
  return (
    <div className="relative flex min-w-0 flex-col gap-1 bg-surface p-4 has-[a]:hover:bg-sunken/60">
      {content}
      {href && (
        <dd className="contents">
          <Link href={href} className="absolute inset-0 outline-offset-[-2px]" aria-label={`Show ${label.toLowerCase()}`} />
        </dd>
      )}
    </div>
  );
}
