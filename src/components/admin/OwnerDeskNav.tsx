"use client";

import { OWNER_DESK_MODES, type OwnerDeskMode } from "@/lib/axiom/owner-desk-pulse";

const LABELS: Record<OwnerDeskMode, string> = {
  overview: "Overview",
  hero: "Hero & Animations",
  services: "Services & Pricing",
  accounts: "Connected Accounts",
  proof: "Proof & Queue",
};

export function OwnerDeskNav({
  mode,
  onChange,
}: {
  mode: OwnerDeskMode;
  onChange: (next: OwnerDeskMode) => void;
}) {
  return (
    <nav
      className="flex max-w-full flex-wrap gap-2"
      aria-label="Shop desk topics"
      data-owner-desk-nav=""
    >
      {OWNER_DESK_MODES.map((id) => {
        const active = id === mode;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(id)}
            className={`min-h-11 rounded-full border px-3 font-mono text-[10px] uppercase tracking-[0.12em] ${
              active
                ? "border-[#00f2fe] bg-[#00f2fe]/15 text-[#00f2fe]"
                : "border-white/15 text-white/70 hover:border-[#00f2fe]/40"
            }`}
          >
            {LABELS[id]}
          </button>
        );
      })}
    </nav>
  );
}
