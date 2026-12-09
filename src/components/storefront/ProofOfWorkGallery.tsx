"use client";

import { useMemo, useState } from "react";
import type { BeforeAfterProject } from "@/lib/schemas/tenant";
import { defaultProof, nextProofFallback, type ProofFrame } from "@/lib/axiom/gallery";
import { proofCatalogNiche, resolveProofGalleryNiche } from "@/lib/axiom/proof-gallery-niche";
import { sheetTileUrl, tilesForNiche } from "@/config/niche-sheets";
import type { ShopProofSlots } from "@/lib/axiom/shop-proof-slots";
import { StorefrontProofSlots } from "./StorefrontProofSlots";
import { CinematicMediaFrame } from "./CinematicMediaFrame";
import { DefaultAssetPlaceholder } from "@/components/default-asset-placeholder";
import { resolveCinemaGrade } from "@/lib/axiom/cinematic-media";
import type { ImgHTMLAttributes } from "react";

const HUD = "#00f2fe";

export type ProofOfWorkGalleryProps = {
  nicheKey?: string | null;
  proofSlots?: ShopProofSlots | null;
  projects?: readonly BeforeAfterProject[];
  bookHref?: string;
  cityLabel?: string;
  cinemaGrade?: boolean;
  className?: string;
};

function curatedFrames(nicheKey: string): ProofFrame[] {
  const sheetNiche = resolveProofGalleryNiche(nicheKey);
  const tiles = tilesForNiche(sheetNiche).slice(0, 6);
  if (tiles.length >= 3) {
    return tiles.map((tile) => ({
      src: sheetTileUrl(tile, sheetNiche),
      caption: tile.defaultHeadline,
      kind: "image" as const,
      placeholder: true,
    }));
  }
  return defaultProof(proofCatalogNiche(nicheKey)).slice(0, 6);
}

function ProofTile({ frame }: { frame: ProofFrame }) {
  const [src, setSrc] = useState(frame.src);
  return (
    <li className="group overflow-hidden rounded-2xl border-2 border-[#00f2fe]/35 bg-[#030712] shadow-[0_0_24px_rgba(0,242,254,0.08)]">
      <ProofGalleryImg
        src={src}
        alt=""
        className="aspect-[4/5] w-full object-cover transition duration-300 group-hover:scale-[1.02] sm:aspect-square"
        onError={() => {
          const next = nextProofFallback(src, frame.fallbacks);
          if (next && next !== src) setSrc(next);
        }}
      />
      <p className="border-t border-[#00f2fe]/20 px-4 py-3 text-sm font-medium text-[#eef6f8]">{frame.caption}</p>
    </li>
  );
}

function ProofGalleryImg(props: ImgHTMLAttributes<HTMLImageElement>) {
  return <img {...props} />;
}

function ProjectCompare({
  project,
  cinemaGrade,
}: {
  project: BeforeAfterProject;
  cinemaGrade?: boolean;
}) {
  const [split, setSplit] = useState(52);
  const [beforeFailed, setBeforeFailed] = useState(false);
  const [afterFailed, setAfterFailed] = useState(false);
  const grade = resolveCinemaGrade(cinemaGrade, project.cinemaGrade);
  return (
    <figure className="overflow-hidden rounded-2xl border-2 border-[#00f2fe]/30 bg-[#030712]">
      <CinematicMediaFrame cinemaGrade={grade} className="relative aspect-[4/5] sm:aspect-[5/4]">
        {beforeFailed || !project.beforeUrl ? (
          <DefaultAssetPlaceholder compact label="Before still" />
        ) : (
          <img
            src={project.beforeUrl}
            alt=""
            className="absolute inset-0 h-full w-full object-cover"
            onError={() => setBeforeFailed(true)}
          />
        )}
        {afterFailed || !project.afterUrl ? null : (
          <img
            src={project.afterUrl}
            alt=""
            className="absolute inset-0 h-full w-full object-cover"
            style={{ clipPath: `inset(0 0 0 ${split}%)` }}
            onError={() => setAfterFailed(true)}
          />
        )}
        <span className="absolute left-3 top-3 z-[3] rounded-full bg-[#050507]/85 px-2 py-1 text-[10px] uppercase tracking-[0.14em] text-[#00ffcc]">
          Before
        </span>
        <span className="absolute right-3 top-3 z-[3] rounded-full bg-[#050507]/85 px-2 py-1 text-[10px] uppercase tracking-[0.14em] text-[#FFE500]">
          After
        </span>
        <label className="absolute inset-x-3 bottom-3 z-[3]">
          <span className="sr-only">Compare before and after for {project.title}</span>
          <input
            type="range"
            min={8}
            max={92}
            value={split}
            onChange={(event) => setSplit(Number(event.target.value))}
            className="w-full accent-[#00f2fe]"
            aria-label={`Compare before and after for ${project.title}`}
          />
        </label>
      </CinematicMediaFrame>
      <figcaption className="p-4">
        <p className="font-semibold text-white">{project.title}</p>
        {project.summary ? <p className="mt-1 text-sm text-white/65">{project.summary}</p> : null}
      </figcaption>
    </figure>
  );
}

/**
 * Universal proof-of-work block: owner MMS/upload slots, config compare cards, and niche sheet fallbacks.
 */
export function ProofOfWorkGallery({
  nicheKey,
  proofSlots = null,
  projects = [],
  bookHref = "#book",
  cityLabel,
  cinemaGrade,
  className = "",
}: ProofOfWorkGalleryProps) {
  const resolvedNiche = resolveProofGalleryNiche(nicheKey);
  const frames = useMemo(() => curatedFrames(resolvedNiche), [resolvedNiche]);
  const hasUploads =
    Boolean(proofSlots?.recentJobs.length) || Boolean(proofSlots?.beforeAfter.length);
  const showConfigProjects = !proofSlots?.beforeAfter.length && projects.length > 0;
  const area = cityLabel || proofSlots?.city || "your area";

  return (
    <section
      data-axiom-section="proof-gallery"
      className={`border-y border-[#00f2fe]/25 bg-[#030712] ${className}`}
      aria-labelledby="proof-of-work-heading"
    >
      <div className="mx-auto max-w-6xl px-4 py-12">
        <p className="font-mono text-[10px] uppercase tracking-[0.22em]" style={{ color: HUD }}>
          Proof of work
        </p>
        <h2 id="proof-of-work-heading" className="mt-2 text-2xl font-semibold tracking-tight text-[#f4f7fb]">
          Recent work near {area}
        </h2>
        <p className="mt-2 max-w-2xl text-sm text-white/60">
          Owner-shot jobs from the field and curated {resolvedNiche.replace(/_/g, " ")} wins. Book the same crew without
          leaving this page.
        </p>

        {hasUploads ? (
          <div className="mt-8 [&_section]:px-0 [&>div]:max-w-none [&>div]:px-0">
            <StorefrontProofSlots slots={proofSlots!} bookHref={bookHref} />
          </div>
        ) : null}

        {showConfigProjects ? (
          <div className="mt-8 grid gap-4 md:grid-cols-2">
            {projects.map((project) => (
              <ProjectCompare key={project.id} project={project} cinemaGrade={cinemaGrade} />
            ))}
          </div>
        ) : null}

        <CuratedProofGrid frames={frames} showHeading={hasUploads || showConfigProjects} bookHref={bookHref} />
      </div>
    </section>
  );
}

function CuratedProofGrid({
  frames,
  showHeading,
  bookHref,
}: {
  frames: ProofFrame[];
  showHeading: boolean;
  bookHref: string;
}) {
  return (
    <div className={showHeading ? "mt-10" : "mt-6"}>
      {showHeading ? (
        <h3 className="text-lg font-semibold text-white/90">Featured jobs &amp; finishes</h3>
      ) : null}
      <ul className={`grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 ${showHeading ? "mt-5" : ""}`}>
        {frames.map((frame, index) => (
          <ProofTile key={`${frame.src}-${index}`} frame={frame} />
        ))}
      </ul>
      <a
        href={bookHref}
        className="mt-5 inline-flex min-h-11 items-center justify-center rounded-full px-5 text-sm font-semibold text-[#030712]"
        style={{ background: HUD }}
      >
        Book a similar job
      </a>
    </div>
  );
}

/** Outreach storefronts without tenant config — niche-only fallbacks. */
export function OutreachProofOfWorkGallery({
  niche,
  bookHref = "#book",
  city,
}: {
  niche: string;
  bookHref?: string;
  city?: string;
}) {
  return <ProofOfWorkGallery nicheKey={niche} bookHref={bookHref} cityLabel={city} />;
}