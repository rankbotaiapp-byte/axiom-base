import { publicJsonError } from "@/lib/axiom/public-api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  try {
    const { readMasterWatchdog } = await import("@/lib/axiom/master-watchdog.server");
    return Response.json(await readMasterWatchdog(request));
  } catch (err) {
    return publicJsonError(err, "Internal server error");
  }
}

export async function POST(request: Request) {
  try {
    const { runMasterWatchdog } = await import("@/lib/axiom/master-watchdog.server");
    return Response.json(await runMasterWatchdog(request));
  } catch (err) {
    return publicJsonError(err, "Internal server error");
  }
}
