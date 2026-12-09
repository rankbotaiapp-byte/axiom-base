"use client";

import type { Employee, PortfolioItem } from "@/lib/axiom/types";

type Props = {
  slug: string;
  employees: Employee[];
  portfolio: PortfolioItem[];
  selectedEmployeeId: string | null;
  onSelect: (employeeId: string | null) => void;
  onBook: (employeeId: string) => void;
};

export function StorefrontTeamSection({ slug, employees, portfolio, selectedEmployeeId, onSelect, onBook }: Props) {
  const active = employees.filter((e) => e.inviteStatus === "claimed" || e.id.includes("sample"));
  if (!active.length) return null;

  const filteredId = selectedEmployeeId;
  const shots = portfolio.filter((p) => !filteredId || p.employeeId === filteredId);

  return (
    <section id="team" data-axiom-section="team" className="mx-auto max-w-6xl px-4 py-12">
      <h2 className="text-2xl font-semibold tracking-tight">Meet the team</h2>
      <p className="mt-2 max-w-xl text-sm text-white/55">Pick who you want — their recent work shows below.</p>
      <div className="mt-5 flex gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => onSelect(null)}
          className={`shrink-0 rounded-full border px-3 py-1.5 text-xs ${
            !filteredId ? "border-[#00ffcc] text-[#00ffcc]" : "border-white/15 text-white/50"
          }`}
        >
          Anyone
        </button>
        {active.map((emp) => (
          <button
            key={emp.id}
            type="button"
            onClick={() => onSelect(emp.id)}
            className={`shrink-0 rounded-full border px-3 py-1.5 text-xs ${
              filteredId === emp.id ? "border-[#00ffcc] text-[#00ffcc]" : "border-white/15 text-white/50"
            }`}
          >
            {emp.displayName}
          </button>
        ))}
      </div>
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {active
          .filter((emp) => !filteredId || emp.id === filteredId)
          .map((emp) => (
            <article key={emp.id} className="rounded-2xl border border-white/10 bg-[var(--surfaceBg)] p-4">
              <div className="flex gap-3">
                <img
                  src={emp.avatarUrl || "/media/hero-poster.jpg"}
                  alt=""
                  className="size-14 rounded-xl object-cover"
                />
                <div className="min-w-0">
                  <h3 className="font-semibold">{emp.displayName}</h3>
                  <p className="text-xs text-[#00ffcc]">{emp.title}</p>
                  <p className="mt-2 text-sm text-white/60 line-clamp-3">{emp.bio}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onBook(emp.id)}
                className="mt-4 w-full rounded-full border border-[var(--primaryAccent)] py-2 text-sm font-semibold text-[var(--primaryAccent)]"
              >
                Book with {emp.displayName.split(" ")[0]}
              </button>
            </article>
          ))}
      </div>
      {shots.length > 0 ? (
        <div className="mt-8">
          <h3 className="text-sm font-medium text-white/70">Recent work</h3>
          <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
            {shots.slice(0, 8).map((item) => (
              <figure key={item.id} className="overflow-hidden rounded-xl border border-white/10">
                <img src={item.imageUrl} alt="" className="aspect-square w-full object-cover" />
                {item.caption ? (
                  <figcaption className="px-2 py-1 text-[10px] text-white/45">{item.caption}</figcaption>
                ) : null}
              </figure>
            ))}
          </div>
        </div>
      ) : null}
      <p className="mt-4 text-[11px] text-white/35">
        Staff station:{" "}
        <a className="text-[#00ffcc] underline" href={`/t/${slug}/employee`}>
          /t/{slug}/employee
        </a>
      </p>
    </section>
  );
}