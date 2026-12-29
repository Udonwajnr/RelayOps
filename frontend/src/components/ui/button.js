import { LoaderCircle } from 'lucide-react';
import Link from 'next/link';
import { cx } from '@/lib/format';

const VARIANTS = {
  primary: 'bg-accent-solid text-on-accent hover:brightness-110',
  secondary: 'border border-line-strong bg-surface text-ink hover:bg-sunken',
  ghost: 'text-ink-muted hover:bg-sunken hover:text-ink',
  danger: 'bg-danger-solid text-on-danger hover:brightness-110',
};
const SIZES = { sm: 'h-8 px-3', md: 'h-9 px-4', lg: 'h-11 px-4', xl: 'h-12 px-6 text-base' };

const classOf = ({ variant, size, isIcon, className }) =>
  cx(
    'inline-flex shrink-0 items-center justify-center gap-2 rounded-control font-medium whitespace-nowrap transition-[background-color,filter] duration-150 disabled:cursor-not-allowed disabled:opacity-50',
    VARIANTS[variant],
    isIcon ? (size === 'sm' ? 'size-8' : 'size-9') : SIZES[size],
    className,
  );

/** `isPending` shows a spinner and blocks repeated clicks without moving focus. */
export function Button({
  variant = 'secondary',
  size = 'md',
  icon: Icon,
  isPending = false,
  className,
  children,
  onClick,
  type = 'button',
  ...props
}) {
  const Shown = isPending ? LoaderCircle : Icon;
  return (
    <button
      type={type}
      aria-busy={isPending || undefined}
      aria-disabled={isPending || undefined}
      onClick={isPending ? (event) => event.preventDefault() : onClick}
      className={classOf({ variant, size, className })}
      {...props}
    >
      {Shown && <Shown aria-hidden size={16} strokeWidth={1.75} className={isPending ? 'animate-spin' : undefined} />}
      {children}
    </button>
  );
}

/** Icon only. `label` is both the accessible name and the tooltip. */
export function IconButton({ label, icon: Icon, variant = 'ghost', size = 'md', className, ...props }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={classOf({ variant, size, isIcon: true, className })}
      {...props}
    >
      <Icon aria-hidden size={16} strokeWidth={1.75} />
    </button>
  );
}

/** Looks like a button, navigates like a link. */
export function ButtonLink({ variant = 'secondary', size = 'md', icon: Icon, className, children, ...props }) {
  return (
    <Link className={classOf({ variant, size, className })} {...props}>
      {Icon && <Icon aria-hidden size={16} strokeWidth={1.75} />}
      {children}
    </Link>
  );
}
