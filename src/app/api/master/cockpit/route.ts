import {
  findPhotoCandidates,
  loadCockpitBatch,
  previewCockpitEmail,
  readCockpit,
  removeCockpitLead,
  setCockpitApproval,
  setCockpitSource,
  upgradeCockpitHero,
} from "@/lib/axiom/daily-cockpit.server";
import { outreachRouteError } from "../outreach/_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Axiom Upgrade Hero waits on Replicate (up to ~2 minutes). */
export const maxDuration = 300;

/** Daily Cockpit snapshot: Executive Status Summary, today's batch, filter options. */
export async function GET(request: Request) {
  try {
    return Response.json({ ok: true, ...(await readCockpit(request)) });
  } catch (err) {
    return outreachRouteError(err, "Could not read the Daily Cockpit.");
  }
}

type Body = {
  action?: unknown;
  slug?: unknown;
  trade?: unknown;
  state?: unknown;
  city?: unknown;
  size?: unknown;
  url?: unknown;
  dataUrl?: unknown;
  approved?: unknown;
  twist?: unknown;
};

/** Every cockpit action. All of them are owner-only (assertAutopilotDesk) and none sends anything. */
export async function POST(request: Request) {
  try {
    const body = ((await request.json().catch(() => ({}))) ?? {}) as Body;
    const slug = typeof body.slug === "string" ? body.slug : "";
    switch (body.action) {
      case "load":
        return Response.json({
          ok: true,
          ...(await loadCockpitBatch(request, {
            trade: typeof body.trade === "string" ? body.trade : "",
            state: typeof body.state === "string" ? body.state : "",
            city: typeof body.city === "string" ? body.city : "",
            size: body.size,
          })),
        });
      case "photos":
        return Response.json({ ok: true, ...(await findPhotoCandidates(request, slug)) });
      case "source":
        return Response.json({ ok: true, lead: await setCockpitSource(request, slug, { url: body.url, dataUrl: body.dataUrl }) });
      case "upgrade":
        return Response.json({ ok: true, lead: await upgradeCockpitHero(request, slug, body.twist) });
      case "preview":
        return Response.json({ ok: true, email: await previewCockpitEmail(request, slug) });
      case "approve":
        return Response.json({ ok: true, lead: await setCockpitApproval(request, slug, body.approved === true) });
      case "remove":
        await removeCockpitLead(request, slug);
        return Response.json({ ok: true });
      default:
        return Response.json({ ok: false, error: "Unknown cockpit action." }, { status: 400 });
    }
  } catch (err) {
    return outreachRouteError(err, "Cockpit action failed.");
  }
}
