import "server-only";
import { assertHostedDatabaseLive } from "@/lib/db";
import { AutopilotError, assertAutopilotDesk } from "./autopilot.server";
import {
  CarouselCountsNotReadyError,
  loadCarouselNicheCountsCached,
} from "./carousel-niche-counts.server";
import type { CarouselNicheCountRow } from "./carousel-niche-desk.server";

/** Thin handler so carousel-counts does not import the full lead-verification graph. */
export async function countCarouselNicheInventory(request: Request): Promise<{
  counts: CarouselNicheCountRow;
  genericGuideFallback: number;
  cachedAt: string;
  fromCache: boolean;
}> {
  await assertAutopilotDesk(request);
  await assertHostedDatabaseLive();
  try {
    return await loadCarouselNicheCountsCached({});
  } catch (err) {
    if (err instanceof CarouselCountsNotReadyError) {
      throw new AutopilotError(503, err.message, err.code);
    }
    throw err;
  }
}