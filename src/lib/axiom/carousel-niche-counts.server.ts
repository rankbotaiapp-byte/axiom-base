import "server-only";
import { getSql, withTransaction } from "@/lib/db";
import { carouselDeskCountSelectColumns, rowToCarouselCounts, type CarouselNicheCountRow } from "./carousel-niche-desk.server";

const SUMMARY_TTL_MS = 60_000;

type CountsPayload = {
  counts: CarouselNicheCountRow;
  genericGuideFallback: number;
  cachedAt: string;
  fromCache: boolean;
};

type SummaryRow = CarouselNicheCountRow & { genericGuideFallback: number; refreshedAt: string };

let memoryCounts: { at: number; payload: CountsPayload } | null = null;

function toPayload(row: SummaryRow, fromCache: boolean): CountsPayload {
  const { genericGuideFallback, refreshedAt, ...counts } = row;
  return { counts, genericGuideFallback, cachedAt: refreshedAt, fromCache };
}

function missingSummaryTable(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /axiom_carousel_niche_counts/i.test(message) && /does not exist|undefined table/i.test(message);
}

async function readSummaryRow(): Promise<SummaryRow | null> {
  const sql = await getSql();
  try {
    const rows = await sql<{
      refreshed_at: string | Date;
      hvac: number;
      barber: number;
      auto_repair: number;
      tattoo: number;
      plumbing: number;
      electrical: number;
      fishing_guide: number;
      hunting_guide: number;
      generic_guide_fallback: number;
    }>`select refreshed_at, hvac, barber, auto_repair, tattoo, plumbing, electrical,
      fishing_guide, hunting_guide, generic_guide_fallback
    from axiom_carousel_niche_counts where id = 1`;
    const row = rows[0];
    if (!row) return null;
    const full = rowToCarouselCounts(row as unknown as Record<string, unknown>);
    const { genericGuideFallback, ...counts } = full;
    return {
      ...counts,
      genericGuideFallback,
      refreshedAt: row.refreshed_at instanceof Date ? row.refreshed_at.toISOString() : String(row.refreshed_at),
    };
  } catch (err) {
    if (missingSummaryTable(err)) return null;
    throw err;
  }
}

async function refreshSummaryLiveScan(): Promise<SummaryRow> {
  return withTransaction(async (sql) => {
    const columns = carouselDeskCountSelectColumns();
    const rows = await sql.query<Record<string, unknown>>(`select now() as refreshed_at, ${columns}`);
    const raw = rows[0] ?? {};
    const full = rowToCarouselCounts(raw);
    const { genericGuideFallback, ...counts } = full;
    try {
      await sql.query(
        `insert into axiom_carousel_niche_counts (
          id, refreshed_at, hvac, barber, auto_repair, tattoo, plumbing, electrical,
          fishing_guide, hunting_guide, generic_guide_fallback
        ) values (1, now(), $1,$2,$3,$4,$5,$6,$7,$8,$9)
        on conflict (id) do update set
          refreshed_at = excluded.refreshed_at,
          hvac = excluded.hvac,
          barber = excluded.barber,
          auto_repair = excluded.auto_repair,
          tattoo = excluded.tattoo,
          plumbing = excluded.plumbing,
          electrical = excluded.electrical,
          fishing_guide = excluded.fishing_guide,
          hunting_guide = excluded.hunting_guide,
          generic_guide_fallback = excluded.generic_guide_fallback`,
        [
          counts.hvac,
          counts.barber,
          counts.auto_repair,
          counts.tattoo,
          counts.plumbing,
          counts.electrical,
          counts.fishing_guide,
          counts.hunting_guide,
          genericGuideFallback,
        ],
      );
    } catch (err) {
      if (!missingSummaryTable(err)) throw err;
    }
    const refreshedAt = raw.refreshed_at instanceof Date ? raw.refreshed_at.toISOString() : new Date().toISOString();
    return { ...counts, genericGuideFallback, refreshedAt };
  });
}

export class CarouselCountsNotReadyError extends Error {
  readonly code = "CAROUSEL_COUNTS_WARMING";
  constructor() {
    super(
      "Carousel niche counts are not warmed yet. Run `node scripts/refresh-carousel-counts.mjs` once (or apply migration 0134 and refresh), then Retry.",
    );
    this.name = "CarouselCountsNotReadyError";
  }
}

export async function loadCarouselNicheCountsCached(input: {
  forceRefresh?: boolean;
}): Promise<CountsPayload> {
  if (memoryCounts && !input.forceRefresh && Date.now() - memoryCounts.at < SUMMARY_TTL_MS) {
    return memoryCounts.payload;
  }

  const existing = await readSummaryRow();
  if (existing) {
    const payload = toPayload(existing, true);
    memoryCounts = { at: Date.now(), payload };
    const ageMs = Date.now() - new Date(existing.refreshedAt).getTime();
    if (input.forceRefresh || ageMs >= SUMMARY_TTL_MS) {
      void refreshSummaryLiveScan()
        .then((fresh) => {
          const next = toPayload(fresh, false);
          memoryCounts = { at: Date.now(), payload: next };
        })
        .catch(() => undefined);
    }
    return payload;
  }

  if (input.forceRefresh) {
    const fresh = await refreshSummaryLiveScan();
    const payload = toPayload(fresh, false);
    memoryCounts = { at: Date.now(), payload };
    return payload;
  }

  throw new CarouselCountsNotReadyError();
}