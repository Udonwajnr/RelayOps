import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { Container, FactList, FinalCall, PageHero, Section, SectionHeading, StartButton } from './section';
import { FEATURES } from './site';

/**
 * One capability: what it does, a demo, the details, and where it ends.
 * `details` and `limits` are lists of [name, text].
 */
export function FeaturePage({ href, title, intro, art, demo, detailsTitle, details, limitsTitle, limits }) {
  const next = FEATURES[(FEATURES.findIndex((feature) => feature.href === href) + 1) % FEATURES.length];
  return (
    <>
      <PageHero title={title} art={art} action={<StartButton />}>
        {intro}
      </PageHero>
      <Container className="pb-20 md:pb-32">{demo}</Container>
      <Section id="details" className="grid gap-12 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-20">
        <SectionHeading id="details" title={detailsTitle} className="lg:sticky lg:top-28 lg:self-start" />
        <FactList items={details} />
      </Section>
      <Section id="limits" className="grid gap-12 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-20">
        <SectionHeading id="limits" title={limitsTitle} className="lg:sticky lg:top-28 lg:self-start" />
        <FactList items={limits} />
      </Section>
      <nav aria-label="Next feature" className="border-t border-line/60">
        <Container>
          <Link href={next.href} className="group flex items-center justify-between gap-6 py-12 md:py-16">
            <span className="flex flex-col gap-2">
              <span className="text-ink-muted">Next: {next.summary}</span>
              <span className="display text-section">{next.name}</span>
            </span>
            <ArrowRight aria-hidden size={36} strokeWidth={1.25} className="shrink-0 text-accent transition-transform duration-200 group-hover:translate-x-2" />
          </Link>
        </Container>
      </nav>
      <FinalCall />
    </>
  );
}
