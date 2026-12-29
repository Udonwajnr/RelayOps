'use client';

import { ChevronDown, Menu, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Logo } from '@/components/logo';
import { ButtonLink } from '@/components/ui/button';
import { cx } from '@/lib/format';
import { FEATURES, PAGES } from './site';

const linkClass = 'rounded-control px-3 py-2 text-ink-muted transition-colors duration-150 hover:text-ink aria-[current=page]:text-ink';

/** Closes on Escape and on a click outside, and returns focus to the button. */
function useDisclosure() {
  const [isOpen, setIsOpen] = useState(false);
  const container = useRef(null);
  const button = useRef(null);
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (event) => {
      if (event.key !== 'Escape') return;
      setIsOpen(false);
      button.current?.focus();
    };
    const onPointer = (event) => {
      if (!container.current?.contains(event.target)) setIsOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [isOpen]);
  return { isOpen, setIsOpen, container, button };
}

function FeatureLinks({ pathname, onNavigate }) {
  return FEATURES.map(({ href, name, summary }) => (
    <li key={href}>
      <Link
        href={href}
        onClick={onNavigate}
        aria-current={pathname === href ? 'page' : undefined}
        className="flex flex-col gap-0.5 rounded-control px-3 py-2.5 hover:bg-sunken aria-[current=page]:bg-sunken"
      >
        <span className="font-medium">{name}</span>
        <span className="text-body text-ink-muted">{summary}</span>
      </Link>
    </li>
  ));
}

function ProductMenu({ pathname }) {
  const { isOpen, setIsOpen, container, button } = useDisclosure();
  return (
    <li
      ref={container}
      className="relative"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setIsOpen(false);
      }}
    >
      <button
        ref={button}
        type="button"
        aria-expanded={isOpen}
        aria-controls="product-menu"
        onClick={() => setIsOpen(!isOpen)}
        className={cx(linkClass, 'inline-flex items-center gap-1 aria-expanded:text-ink')}
      >
        Product
        <ChevronDown aria-hidden size={16} strokeWidth={1.75} className={cx('transition-transform duration-150', isOpen && 'rotate-180')} />
      </button>
      <ul
        id="product-menu"
        hidden={!isOpen}
        className="swap absolute top-full left-0 mt-2 w-[380px] rounded-overlay border border-line bg-surface p-2 shadow-overlay"
      >
        <FeatureLinks pathname={pathname} onNavigate={() => setIsOpen(false)} />
      </ul>
    </li>
  );
}

function MobileMenu({ pathname }) {
  const { isOpen, setIsOpen, container, button } = useDisclosure();
  const close = () => setIsOpen(false);
  return (
    <div ref={container} className="lg:hidden">
      <button
        ref={button}
        type="button"
        aria-expanded={isOpen}
        aria-controls="mobile-menu"
        aria-label={isOpen ? 'Close menu' : 'Open menu'}
        onClick={() => setIsOpen(!isOpen)}
        className="flex size-11 items-center justify-center rounded-control hover:bg-sunken"
      >
        {isOpen ? <X aria-hidden size={20} /> : <Menu aria-hidden size={20} />}
      </button>
      <div
        id="mobile-menu"
        hidden={!isOpen}
        className="swap absolute inset-x-0 top-full max-h-[calc(100dvh-4rem)] overflow-y-auto border-b border-line bg-canvas px-4 pt-2 pb-6"
      >
        <ul className="flex flex-col">
          <FeatureLinks pathname={pathname} onNavigate={close} />
        </ul>
        <ul className="mt-3 flex flex-col border-t border-line pt-3">
          {PAGES.map(({ href, name }) => (
            <li key={href}>
              <Link href={href} onClick={close} aria-current={pathname === href ? 'page' : undefined} className="block rounded-control px-3 py-3 font-medium hover:bg-sunken aria-[current=page]:bg-sunken">
                {name}
              </Link>
            </li>
          ))}
        </ul>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <ButtonLink href="/login" size="lg" prefetch={false}>
            Sign in
          </ButtonLink>
          <ButtonLink href="/register" size="lg" variant="primary" prefetch={false}>
            Get started
          </ButtonLink>
        </div>
      </div>
    </div>
  );
}

export function SiteHeader() {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-20 border-b border-line/70 bg-canvas">
      <div className="mx-auto flex h-16 max-w-[1360px] items-center gap-6 px-4 md:px-8">
        <Link href="/" aria-label="RelayOps, home" className="rounded-control text-ink">
          <Logo className="text-lg" />
        </Link>
        <nav aria-label="Main" className="hidden flex-1 lg:block">
          <ul className="flex items-center gap-1 text-[0.9375rem]">
            <ProductMenu pathname={pathname} />
            {PAGES.map(({ href, name }) => (
              <li key={href}>
                <Link href={href} aria-current={pathname === href ? 'page' : undefined} className={cx(linkClass, 'block')}>
                  {name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <Link href="/login" prefetch={false} className={cx(linkClass, 'hidden text-[0.9375rem] sm:block')}>
            Sign in
          </Link>
          <ButtonLink href="/register" variant="primary" prefetch={false} className="hidden sm:inline-flex">
            Get started
          </ButtonLink>
          <MobileMenu pathname={pathname} />
        </div>
      </div>
    </header>
  );
}
