'use client';

import { useEffect, useState } from 'react';
import { haptic } from '@/lib/axiom/haptics';
import { field } from '@/lib/axiom/guided-hunting/useStudioPreview';
import type { GuidedHuntingConfig, HuntSelection } from '@/lib/axiom/guided-hunting/types';
import { formatPrice } from './primitives';

interface BookingWidgetProps {
  pricing: GuidedHuntingConfig['pricing'];
  selection: HuntSelection;
  onChange: (next: HuntSelection) => void;
  onReserve: () => void;
}

export default function BookingWidget({ pricing, selection, onChange, onReserve }: BookingWidgetProps) {
  const [minDate, setMinDate] = useState('');

  useEffect(() => {
    const now = new Date();
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
    setMinDate(local.toISOString().slice(0, 10));
  }, []);

  const selected = pricing.tiers.find((tier) => tier.id === selection.tierId) ?? pricing.tiers[0];

  const setParty = (count: number) => {
    haptic('select');
    onChange({ ...selection, party: Math.min(Math.max(count, 1), pricing.maxHunters) });
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1.35fr_1fr] lg:gap-8">
      <div role="radiogroup" aria-label="Choose a hunt" className="grid gap-4 sm:grid-cols-2">
        {pricing.tiers.map((tier, index) => {
          const active = tier.id === selected?.id;
          return (
            <button
              key={tier.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => {
                haptic('select');
                onChange({ ...selection, tierId: tier.id });
              }}
              className={`group relative w-full rounded-2xl border p-5 text-left transition duration-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFE500] sm:p-6 ${
                active
                  ? 'border-[#00ffcc]/60 bg-[#00ffcc]/[0.06] shadow-[0_0_0_1px_rgba(0,255,204,0.25)]'
                  : 'border-white/10 bg-white/[0.03] hover:border-white/25 hover:bg-white/[0.05]'
              }`}
            >
              <p {...field(`pricing.tiers.${index}.tag`)} className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#00ffcc]">
                {tier.tag}
              </p>
              <TierHeader tier={tier} index={index} active={active} />
              <p {...field(`pricing.tiers.${index}.blurb`)} className="mt-3 text-sm leading-relaxed text-stone-300">
                {tier.blurb}
              </p>
              <p className="mt-2 text-xs text-stone-400">
                {tier.duration} · {tier.season}
              </p>
              <p className="mt-3 text-[11px] uppercase tracking-wider text-stone-500">From</p>
              <p {...field(`pricing.tiers.${index}.price`)} className="font-[family-name:var(--font-display)] text-2xl text-[#FFE500]">
                {formatPrice(tier.price, tier.priceSuffix)}
              </p>
              <p {...field(`pricing.tiers.${index}.includes`)} className="mt-1 text-xs text-stone-500">
                {tier.includes}
              </p>
            </button>
          );
        })}
      </div>

      <BookingSidebar
        pricing={pricing}
        selection={selection}
        selected={selected}
        minDate={minDate}
        onChange={onChange}
        setParty={setParty}
        onReserve={onReserve}
      />
    </div>
  );
}

function TierHeader({
  tier,
  index,
  active,
}: {
  tier: GuidedHuntingConfig['pricing']['tiers'][0];
  index: number;
  active: boolean;
}) {
  return (
    <div className="mt-2 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h3 {...field(`pricing.tiers.${index}.name`)} className="font-[family-name:var(--font-display)] text-xl uppercase text-stone-50">
            {tier.name}
          </h3>
          {tier.featured ? (
            <span className="rounded-full bg-[#FFE500] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#050507]">
              Top pick
            </span>
          ) : null}
        </div>
      </div>
      {active ? <span className="shrink-0 text-[#00ffcc]" aria-hidden>●</span> : null}
    </div>
  );
}

function BookingSidebar({
  pricing,
  selection,
  selected,
  minDate,
  onChange,
  setParty,
  onReserve,
}: {
  pricing: GuidedHuntingConfig['pricing'];
  selection: HuntSelection;
  selected: GuidedHuntingConfig['pricing']['tiers'][0] | undefined;
  minDate: string;
  onChange: (next: HuntSelection) => void;
  setParty: (count: number) => void;
  onReserve: () => void;
}) {
  return (
    <div className="h-fit rounded-3xl border border-white/10 bg-white/[0.04] p-6 backdrop-blur-xl lg:sticky lg:top-6 sm:p-7">
      <p className="text-xs font-semibold uppercase tracking-[0.24em] text-stone-400">Your hunt</p>
      <p className="mt-2 font-[family-name:var(--font-display)] text-2xl uppercase text-stone-50">{selected?.name}</p>

      <label className="mt-6 block text-xs font-medium uppercase tracking-wider text-stone-400" htmlFor="hunt-start">
        Preferred start
      </label>
      <input
        id="hunt-start"
        type="date"
        min={minDate || undefined}
        value={selection.startDate}
        onChange={(event) => onChange({ ...selection, startDate: event.target.value })}
        className="mt-2 w-full rounded-xl border border-white/10 bg-black/40 px-4 py-3 text-base text-stone-100 [color-scheme:dark] focus:border-[#00ffcc]/70 focus:outline-none focus:ring-2 focus:ring-[#00ffcc]/30"
      />

      <label className="mt-4 block text-xs font-medium uppercase tracking-wider text-stone-400" htmlFor="hunt-end">
        Preferred end
      </label>
      <input
        id="hunt-end"
        type="date"
        min={selection.startDate || minDate || undefined}
        value={selection.endDate}
        onChange={(event) => onChange({ ...selection, endDate: event.target.value })}
        className="mt-2 w-full rounded-xl border border-white/10 bg-black/40 px-4 py-3 text-base text-stone-100 [color-scheme:dark] focus:border-[#00ffcc]/70 focus:outline-none focus:ring-2 focus:ring-[#00ffcc]/30"
      />

      <label className="mt-4 flex cursor-pointer items-center gap-3 text-sm text-stone-300">
        <input
          type="checkbox"
          checked={selection.flexible}
          onChange={(event) => onChange({ ...selection, flexible: event.target.checked })}
          className="h-5 w-5 rounded border-white/20 bg-black/40 accent-[#00ffcc]"
        />
        Dates can move inside the season
      </label>

      <p className="mt-5 text-xs font-medium uppercase tracking-wider text-stone-400" id="party-label">
        Party size
      </p>
      <div className="mt-2 flex items-center gap-3" role="group" aria-labelledby="party-label">
        <button
          type="button"
          onClick={() => setParty(selection.party - 1)}
          disabled={selection.party <= 1}
          aria-label="Fewer hunters"
          className="grid h-11 w-11 place-items-center rounded-xl border border-white/10 text-lg text-stone-200 transition hover:bg-white/10 disabled:opacity-30"
        >
          −
        </button>
        <span aria-live="polite" className="min-w-[2ch] text-center font-[family-name:var(--font-display)] text-2xl text-stone-50">
          {selection.party}
        </span>
        <button
          type="button"
          onClick={() => setParty(selection.party + 1)}
          disabled={selection.party >= pricing.maxHunters}
          aria-label="More hunters"
          className="grid h-11 w-11 place-items-center rounded-xl border border-white/10 text-lg text-stone-200 transition hover:bg-white/10 disabled:opacity-30"
        >
          +
        </button>
        <span className="text-xs text-stone-500">up to {pricing.maxHunters}</span>
      </div>

      <ReserveBlock pricing={pricing} selected={selected} onReserve={onReserve} />
    </div>
  );
}

function ReserveBlock({
  pricing,
  selected,
  onReserve,
}: {
  pricing: GuidedHuntingConfig['pricing'];
  selected: GuidedHuntingConfig['pricing']['tiers'][0] | undefined;
  onReserve: () => void;
}) {
  return (
    <>
      <div className="mt-6 flex items-baseline justify-between border-t border-white/10 pt-5">
        <span className="text-sm text-stone-400">Guide rate</span>
        <span className="font-[family-name:var(--font-display)] text-3xl text-[#FFE500]">
          {selected ? formatPrice(selected.price, selected.priceSuffix) : ''}
        </span>
      </div>

      <button
        type="button"
        onClick={() => {
          haptic('tap');
          onReserve();
        }}
        {...field('pricing.reserveCta')}
        className="mt-5 w-full rounded-full bg-[#FFE500] px-6 py-4 text-sm font-bold uppercase tracking-[0.14em] text-[#050507] transition hover:bg-[#ffe94d] active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00ffcc]"
      >
        {pricing.reserveCta}
      </button>
      <p {...field('pricing.finePrint')} className="mt-4 text-[11px] leading-relaxed text-stone-500">
        {pricing.finePrint}
      </p>
    </>
  );
}