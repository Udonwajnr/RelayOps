/** Two connected points: something is passed on. */
export function Logo({ className = '' }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold tracking-tight ${className}`}>
      <svg aria-hidden width="20" height="20" viewBox="0 0 20 20" fill="none">
        <path d="M5 14.5V10a4 4 0 0 1 4-4h2.5" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" />
        <circle cx="5" cy="15" r="2.5" fill="var(--accent)" />
        <circle cx="14.5" cy="6" r="2.5" stroke="var(--ink)" strokeWidth="2" />
      </svg>
      RelayOps
    </span>
  );
}
