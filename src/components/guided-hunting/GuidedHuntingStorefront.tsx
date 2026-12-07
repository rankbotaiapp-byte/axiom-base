'use client';

import { useState, type ReactNode } from 'react';
import { haptic } from '@/lib/axiom/haptics';
import { field, useStudioPreview } from '@/lib/axiom/guided-hunting/useStudioPreview';
import type { GuidedHuntingConfig, HuntSelection } from '@/lib/axiom/guided-hunting/types';
import { BuildYoursSectionCta } from '@/components/showcase/ShowcaseDemoChrome';
import AutumnAtmosphereBackdrop from './AutumnAtmosphereBackdrop';
import BookingWidget from './BookingWidget';
import HuntingHeroPlayer from './HuntingHeroPlayer';
import LeadCaptureForm from './LeadCaptureForm';
import { Eyebrow, Reveal, telHref } from './primitives';

const primaryButton =
  'inline-flex items-center justify-center rounded-full bg-[#FFE500] px-7 py-4 text-sm font-bold uppercase tracking-[0.14em] text-[#050507] transition hover:bg-[#ffe94d] active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00ffcc]';
const ghostButton =
  'inline-flex items-center justify-center rounded-full border border-white/20 bg-white/5 px-7 py-4 text-sm font-bold uppercase tracking-[0.14em] text-stone-50 backdrop-blur-md transition hover:bg-white/15 active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00ffcc]';

function scrollToId(id: string) {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.getElementById(id)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
}

export default function GuidedHuntingStorefront({
  initialConfig,
  carouselEmbed = false,
}: {
  initialConfig: GuidedHuntingConfig;
  carouselEmbed?: boolean;
}) {
  const { config, isPreview } = useStudioPreview(initialConfig);
  const { business, hero, stats, pricing, outfitter, faq, lead } = config;

  const [selection, setSelection] = useState<HuntSelection>(() => ({
    tierId: (pricing.tiers.find((t) => t.featured) ?? pricing.tiers[0])?.id ?? '',
    startDate: '',
    endDate: '',
    party: 1,
    flexible: false,
  }));

  const go = (id: string) => () => {
    haptic('tap');
    scrollToId(id);
  };

  return (
    <main
      className={`relative min-h-screen bg-[#050507] pb-24 font-sans text-[#f3f0e8] antialiased selection:bg-[#00ffcc] selection:text-[#050507] md:pb-0 ${
        isPreview
          ? '[&_[data-axiom-field]]:cursor-pointer [&_[data-axiom-field]:hover]:outline-dashed [&_[data-axiom-field]:hover]:outline-1 [&_[data-axiom-field]:hover]:outline-offset-4 [&_[data-axiom-field]:hover]:outline-[#00ffcc]'
          : ''
      }`}
    >
      <AutumnAtmosphereBackdrop />

      <HuntingHeroPlayer
        videoSrc={hero.videoSrc}
        posterSrc={hero.posterSrc}
        plaqueName={business.name}
        plaqueField={field('business.name')}
        alwaysVisible={carouselEmbed}
      >
        <div className="mx-auto max-w-6xl px-5 pb-14 pt-6 sm:px-8 sm:pb-20">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#00ffcc]">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#00ffcc]" aria-hidden />
            <span {...field('business.tagline')}>{business.tagline}</span>
          </div>

          <HeroCopy hero={hero} go={go} business={business} primaryButton={primaryButton} ghostButton={ghostButton} />
        </div>
      </HuntingHeroPlayer>

      <section className="relative border-y border-white/5 bg-[#050507]/80 backdrop-blur-[2px]">
        <dl className="mx-auto grid max-w-6xl grid-cols-2 gap-px px-5 sm:px-8 md:grid-cols-4">
          {stats.map((stat, index) => (
            <Reveal key={stat.label} delay={index * 80} className="py-8 md:py-10">
              <dd {...field(`stats.${index}.value`)} className="font-[family-name:var(--font-display)] text-3xl text-[#FFE500] sm:text-4xl">
                {stat.value}
              </dd>
              <dt {...field(`stats.${index}.label`)} className="mt-1 text-xs uppercase tracking-[0.18em] text-stone-400">
                {stat.label}
              </dt>
            </Reveal>
          ))}
        </dl>
      </section>

      <section id="hunts" className="relative scroll-mt-6 bg-gradient-to-b from-[#050507]/95 via-[#0b1014]/90 to-[#050507]/95">
        <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 md:py-24">
          <Reveal className="max-w-2xl">
            <Eyebrow {...field('pricing.eyebrow')}>{pricing.eyebrow}</Eyebrow>
            <h2 {...field('pricing.heading')} className="mt-3 font-[family-name:var(--font-display)] text-3xl uppercase text-stone-50 sm:text-5xl">
              {pricing.heading}
            </h2>
            <p {...field('pricing.subhead')} className="mt-4 text-base leading-relaxed text-stone-300">
              {pricing.subhead}
            </p>
            <BuildYoursSectionCta slug="rogue-hunting-guides" className="mt-6" />
          </Reveal>
          <Reveal delay={120} className="mt-10">
            <div id="book" className="scroll-mt-6">
            <BookingWidget
              pricing={pricing}
              selection={selection}
              onChange={setSelection}
              onReserve={() => scrollToId('contact')}
            />
            <BuildYoursSectionCta slug="rogue-hunting-guides" label="Build Yours Today — Use This Booking Flow" className="mt-6" />
            </div>
          </Reveal>
        </div>
      </section>

      <section id="guides" className="relative scroll-mt-6">
        <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 md:py-20">
          <Reveal className="max-w-2xl">
            <Eyebrow {...field('outfitter.eyebrow')}>{outfitter.eyebrow}</Eyebrow>
            <h2 {...field('outfitter.heading')} className="mt-3 font-[family-name:var(--font-display)] text-3xl uppercase text-stone-50 sm:text-4xl">
              {outfitter.heading}
            </h2>
          </Reveal>
          <OutfitterCards outfitter={outfitter} />
        </div>
      </section>

      <section id="seasons" className="relative scroll-mt-6 border-t border-white/5">
        <FaqSection faq={faq} />
      </section>

      <section id="contact" className="scroll-mt-6 bg-gradient-to-b from-[#05070a] to-[#0b1014]">
        <LeadSection business={business} lead={lead} config={config} selection={selection} isPreview={isPreview} />
      </section>

      <footer className="relative border-t border-white/5 bg-[#05070a]">
        <StoreFooter business={business} />
      </footer>

      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#05070a]/85 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-xl md:hidden">
        <MobileBar business={business} go={go} hero={hero} primaryButton={primaryButton} ghostButton={ghostButton} />
      </div>
    </main>
  );
}

function HeroCopy({
  hero,
  go,
  business,
  primaryButton,
  ghostButton,
}: {
  hero: GuidedHuntingConfig['hero'];
  go: (id: string) => () => void;
  business: GuidedHuntingConfig['business'];
  primaryButton: string;
  ghostButton: string;
}) {
  return (
    <>
      <div className="mt-6 max-w-3xl">
        <Eyebrow {...field('hero.eyebrow')}>{hero.eyebrow}</Eyebrow>
        <h1 {...field('hero.headline')} className="mt-4 font-[family-name:var(--font-display)] text-4xl uppercase leading-[1.08] text-stone-50 sm:text-5xl lg:text-6xl">
          {hero.headline}
        </h1>
        <p {...field('hero.subhead')} className="mt-5 max-w-xl text-base leading-relaxed text-stone-200/90 sm:text-lg">
          {hero.subhead}
        </p>
      </div>

      <ul className="mt-6 flex flex-wrap gap-2">
        {hero.pills.map((pill, index) => (
          <li key={pill} {...field(`hero.pills.${index}`)} className="rounded-full border border-white/10 px-3 py-2 text-sm text-stone-200">
            {pill}
          </li>
        ))}
      </ul>

      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <button type="button" onClick={go('book')} {...field('hero.primaryCta')} className={primaryButton}>
          {hero.primaryCta}
        </button>
        <button type="button" onClick={go('hunts')} {...field('hero.secondaryCta')} className={ghostButton}>
          {hero.secondaryCta}
        </button>
      </div>

      <div className="mt-10 flex flex-col gap-4 rounded-2xl border border-white/10 bg-white/[0.06] p-4 backdrop-blur-xl sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <ul className="flex flex-wrap gap-2">
          {business.locationTags.map((tag, index) => (
            <li key={tag} {...field(`business.locationTags.${index}`)} className="rounded-full border border-white/15 bg-black/30 px-3 py-1 text-xs font-medium text-stone-200">
              {tag}
            </li>
          ))}
        </ul>
        <p className="text-sm text-stone-300">
          <a href={telHref(business.phone)} {...field('business.phone')} className="whitespace-nowrap font-semibold text-[#00ffcc] underline-offset-4 hover:underline">
            {business.phone}
          </a>
        </p>
      </div>
    </>
  );
}

function OutfitterCards({ outfitter }: { outfitter: GuidedHuntingConfig['outfitter'] }) {
  return (
    <div className="mt-10 grid gap-4 md:grid-cols-3">
      {outfitter.cards.map((card, index) => (
        <Reveal key={card.title} delay={index * 80} className="rounded-2xl border border-white/10 bg-white/[0.04] p-5 backdrop-blur-md">
          <Eyebrow {...field(`outfitter.cards.${index}.eyebrow`)}>{card.eyebrow}</Eyebrow>
          <h3 {...field(`outfitter.cards.${index}.heading`)} className="mt-3 font-[family-name:var(--font-display)] text-xl uppercase text-stone-50">
            {card.heading}
          </h3>
          <p {...field(`outfitter.cards.${index}.body`)} className="mt-3 text-sm leading-relaxed text-stone-300">
            {card.body}
          </p>
          {card.lines?.map((line, lineIndex) => (
            <p key={line} {...field(`outfitter.cards.${index}.lines.${lineIndex}`)} className="mt-2 text-sm text-stone-200">
              {line}
            </p>
          ))}
        </Reveal>
      ))}
    </div>
  );
}

function FaqSection({ faq }: { faq: GuidedHuntingConfig['faq'] }) {
  return (
    <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 md:py-20">
      <Reveal className="max-w-2xl">
        <Eyebrow {...field('faq.eyebrow')}>{faq.eyebrow}</Eyebrow>
        <h2 {...field('faq.heading')} className="mt-3 font-[family-name:var(--font-display)] text-3xl uppercase text-stone-50">
          {faq.heading}
        </h2>
      </Reveal>
      <FaqList items={faq.items} />
    </div>
  );
}

function FaqList({ items }: { items: GuidedHuntingConfig['faq']['items'] }) {
  return (
    <FaqShell>
      {items.map((item, index) => (
        <details key={item.question} className="group border-b border-white/10" {...field(`faq.items.${index}.question`)}>
          <summary className="flex min-h-11 cursor-pointer list-none items-center py-3 font-semibold text-stone-100 marker:content-none">
            {item.question}
          </summary>
          <p {...field(`faq.items.${index}.answer`)} className="pb-4 text-sm leading-relaxed text-stone-400">
            {item.answer}
          </p>
        </details>
      ))}
    </FaqShell>
  );
}

function FaqShell({ children }: { children: ReactNode }) {
  return <div className="mt-8 max-w-2xl">{children}</div>;
}

function LeadSection({
  business,
  lead,
  config,
  selection,
  isPreview,
}: {
  business: GuidedHuntingConfig['business'];
  lead: GuidedHuntingConfig['lead'];
  config: GuidedHuntingConfig;
  selection: HuntSelection;
  isPreview: boolean;
}) {
  return (
    <div className="mx-auto grid max-w-6xl gap-10 px-5 py-16 sm:px-8 md:grid-cols-[1fr_1.1fr] md:gap-14 md:py-24">
      <Reveal>
        <Eyebrow {...field('lead.eyebrow')}>{lead.eyebrow}</Eyebrow>
        <h2 {...field('lead.heading')} className="mt-3 font-[family-name:var(--font-display)] text-3xl uppercase leading-tight text-stone-50 sm:text-4xl">
          {lead.heading}
        </h2>
        <p {...field('lead.subhead')} className="mt-4 text-base leading-relaxed text-stone-300">
          {lead.subhead}
        </p>
        <a href={telHref(business.phone)} onClick={() => haptic('tap')} className="mt-8 inline-flex flex-col">
          <span className="text-xs uppercase tracking-[0.2em] text-stone-500">Rather talk? Call or text</span>
          <span className="font-[family-name:var(--font-display)] text-3xl text-[#00ffcc]">{business.phone}</span>
        </a>
        <p {...field('business.serviceArea')} className="mt-6 text-sm text-stone-400">
          {business.serviceArea}
        </p>
      </Reveal>
      <Reveal delay={120}>
        <LeadCaptureForm config={config} selection={selection} disabled={isPreview} />
      </Reveal>
    </div>
  );
}

function StoreFooter({ business }: { business: GuidedHuntingConfig['business'] }) {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-3 px-5 py-10 text-xs text-stone-500 sm:px-8 md:flex-row md:items-center md:justify-between">
      <div>
        <p className="font-[family-name:var(--font-display)] text-base uppercase text-stone-200">{business.name}</p>
        <p {...field('business.licenseLine')} className="mt-1 max-w-xl leading-relaxed">
          {business.licenseLine}
        </p>
        <p className="mt-3">
          <strong className="font-[family-name:var(--font-display)] tracking-[0.06em] text-[#00ffcc]">AXIOM</strong>{' '}
          <span className="text-stone-500">24/7 AI booking</span>
        </p>
      </div>
      <div className="md:text-right">
        <a href={`mailto:${business.email}`} {...field('business.email')} className="mt-1 inline-block hover:text-stone-300">
          {business.email}
        </a>
      </div>
    </div>
  );
}

function MobileBar({
  business,
  go,
  hero,
  primaryButton,
  ghostButton,
}: {
  business: GuidedHuntingConfig['business'];
  go: (id: string) => () => void;
  hero: GuidedHuntingConfig['hero'];
  primaryButton: string;
  ghostButton: string;
}) {
  return (
    <div className="flex gap-3">
      <a href={telHref(business.phone)} onClick={() => haptic('tap')} className={`${ghostButton} flex-1 !px-4 !py-3.5`}>
        Call
      </a>
      <button type="button" onClick={go('book')} className={`${primaryButton} flex-[2] !px-4 !py-3.5`}>
        {hero.primaryCta}
      </button>
    </div>
  );
}