import { cx } from '@/lib/format';

const TOKENS = /("(?:[^"\\]|\\.)*")(\s*:)?|(\{\{[^}]*\}\})|(#.*$)|(?<=: )(?:-?\d+|true|false)/gm;

/** Keys stay quiet and values stand out. Works for JSON and for shell commands. */
function paint(line) {
  const parts = [];
  let end = 0;
  for (const match of line.matchAll(TOKENS)) {
    const [whole, text, colon, , comment] = match;
    parts.push(line.slice(end, match.index));
    const tone = comment ? 'text-ink-subtle' : colon ? 'text-ink-muted' : text?.includes('{{') ? 'text-accent' : 'text-ink';
    parts.push(
      <span key={match.index} className={tone}>
        {whole}
      </span>,
    );
    end = match.index + whole.length;
  }
  parts.push(line.slice(end));
  return parts;
}

/** `marked` lines (from 0) are the ones to look at. */
export function Code({ text, label, marked = [], className }) {
  return (
    <pre tabIndex={0} role="region" aria-label={label} className={cx('overflow-x-auto font-mono text-code leading-6 text-ink-muted', className)}>
      <code className="block w-max min-w-full">
        {text.split('\n').map((line, index) => (
          <span key={index} className={cx('block px-4', marked.includes(index) && 'bg-accent-soft shadow-[inset_2px_0_var(--accent)]')}>
            {paint(line)}
            {'\n'}
          </span>
        ))}
      </code>
    </pre>
  );
}

export const toJson = (value) => JSON.stringify(value, null, 2);
