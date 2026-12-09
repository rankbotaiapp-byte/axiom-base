"use client";

import { useMemo, useState } from "react";
import { UnlockCheckoutButton } from "@/components/storefront/UnlockCheckoutButton";
import {
  BEAUTY_SALON_UNLOCK_CTA,
  beautySalonHeroDefaults,
  mergeBeautySalonHero,
  type OutreachTenant,
} from "@/lib/axiom/beauty-salon-outreach";
import { beautySalonDefaultHeroMedia } from "@/lib/axiom/niche-default-heroes";
import { BeautySalonHero } from "./BeautySalonHero";
import { OutreachProofOfWorkGallery } from "@/components/storefront/ProofOfWorkGallery";
import "./beauty-salon-default-hero.css";
import "./beauty-salon-outreach.css";

type BeautySalonOutreachLiveProps = {
  tenant: OutreachTenant;
  slug: string;
};

const SERVICES = [
  { title: "Cut & Blowout", summary: "Wash, precision cut, and a radiant finish.", price: "from $65" },
  { title: "Balayage / Color", summary: "Hand-painted dimension and tone corrections.", price: "from $180" },
  { title: "Express Styling", summary: "Event blowouts and quick chair refreshes.", price: "from $55" },
] as const;

export function BeautySalonOutreachLive({ tenant, slug }: BeautySalonOutreachLiveProps) {
  const media = beautySalonDefaultHeroMedia();
  const business = tenant.business?.trim() || beautySalonHeroDefaults.businessName;
  const phone = tenant.phone?.trim() || "";
  const [step, setStep] = useState(1);
  const [service, setService] = useState<string>(SERVICES[0].title);

  const hero = useMemo(
    () =>
      mergeBeautySalonHero(undefined, {
        ...beautySalonHeroDefaults,
        videoSrc: media.videoUrl,
        poster: media.posterUrl,
        businessName: business,
        phone,
        tagline: "CHAIR OPEN · COLOR & BLOWOUTS",
      }),
    [business, phone, media.posterUrl, media.videoUrl],
  );

  return (
    <div className="bs-page relative min-h-dvh">
      <div className="pointer-events-none absolute right-4 top-3 z-50 sm:right-6">
        <div className="pointer-events-auto max-w-[min(100vw-2rem,280px)]">
          <UnlockCheckoutButton
            slug={slug}
            businessName={business}
            niche="beauty_salon"
            phone={phone}
            city={tenant.city}
            unlockLabel={BEAUTY_SALON_UNLOCK_CTA}
            className="rounded-full bg-[#ff3d9a] px-3 py-2 text-left text-xs font-semibold leading-snug text-[#050507] disabled:opacity-60 sm:text-sm"
          />
        </div>
      </div>
      <BeautySalonHero {...hero} onBook={() => document.getElementById("book")?.scrollIntoView({ behavior: "smooth" })} />
      <main className="bs-main">
        <section className="bs-section" aria-labelledby="bs-services">
          <h2 id="bs-services">Services</h2>
          {SERVICES.map((row) => (
            <div key={row.title} className="bs-card">
              <b>{row.title}</b>
              <span>{row.summary}</span>
              <em>{row.price}</em>
            </div>
          ))}
        </section>
        <OutreachProofOfWorkGallery niche="beauty_salon" city={tenant.city} bookHref="#book" />
        <section className="bs-section" aria-labelledby="bs-sms">
          <h2 id="bs-sms">Missed-call text-back</h2>
          <div className="bs-card bs-sms">
            <small>MISSED CALL → AUTO TEXT</small>
            <p>
              Hi — it&apos;s {business}. We had an opening for <strong>Today 2:30 PM</strong>. Reply YES to hold the
              chair and we&apos;ll text your deposit link.
            </p>
          </div>
        </section>
        <section className="bs-section" id="book" aria-labelledby="bs-book">
          <h2 id="bs-book">Book in 2 steps</h2>
          <ol className="bs-steps">
            <li>Pick your service and an open chair time.</li>
            <li>We text to confirm — deposit link sent automatically.</li>
          </ol>
          <form
            className="bs-book"
            onSubmit={(e) => {
              e.preventDefault();
              if (step < 2) {
                setStep(2);
                return;
              }
              const form = e.currentTarget;
              const data = new FormData(form);
              const body = `New ${service} request\nName: ${String(data.get("name") || "")}\nTime: ${String(data.get("time") || "")}`;
              const digits = phone.replace(/\D/g, "");
              if (digits.length >= 10) {
                window.location.href = `sms:${digits}?&body=${encodeURIComponent(body)}`;
              }
            }}
          >
            {step === 1 ? (
              <>
                <label>
                  Service
                  <select value={service} onChange={(e) => setService(e.target.value)}>
                    {SERVICES.map((s) => (
                      <option key={s.title} value={s.title}>
                        {s.title}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit">Next: pick a time</button>
              </>
            ) : (
              <>
                <label>
                  Your name
                  <input name="name" required autoComplete="name" />
                </label>
                <label>
                  Preferred time
                  <select name="time" defaultValue="Today 2:30 PM">
                    <option>Today 2:30 PM</option>
                    <option>Today 5:00 PM</option>
                    <option>Tomorrow 10:00 AM</option>
                  </select>
                </label>
                <button type="submit">BOOK AN APPOINTMENT</button>
              </>
            )}
          </form>
        </section>
      </main>
    </div>
  );
}