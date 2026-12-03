/**
 * Mission-locked local area intelligence entrypoint.
 * Implementation lives under `src/lib/axiom/`.
 */
export type {
  AreaCompetitorBrief,
  AreaHolidayBrief,
  AreaStatusBrief,
  AreaWeatherBrief,
  AreaWeatherDay,
  CollageWeekSlot,
} from "@/lib/axiom/area-intelligence";
export type { TenantAreaInput } from "@/lib/axiom/area-intelligence.server";
export {
  areaBriefToDemandSignals,
  buildCompetitorBrief,
  buildHolidayBrief,
  buildWeatherBrief,
  contractorSummaryLine,
  collageHooksFromBrief,
  lacksOnlineBooking,
  planCollageWeek,
} from "@/lib/axiom/area-intelligence";
export { buildAreaStatusBrief, buildAreaStatusBriefForShop } from "@/lib/axiom/area-intelligence.server";