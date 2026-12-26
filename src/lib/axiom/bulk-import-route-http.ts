import { publicJsonError } from "./public-api-error";

/** Maps bulk-import failures to intentional HTTP statuses (never mask 422 staging errors as 503). */
export function bulkImportRouteError(err: unknown): Response {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  if (raw === "Forbidden") {
    return Response.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }
  if (raw === "Master admin is not configured") {
    return Response.json({ ok: false, error: raw }, { status: 403 });
  }
  if (/Lead staging is not ready/i.test(raw)) {
    return Response.json({ ok: false, error: raw }, { status: 422 });
  }
  return publicJsonError(err, "Could not import that list");
}

export async function bulkImportRouteErrorMetaAsync(
  err: unknown,
): Promise<{ status: number; error: string }> {
  const res = bulkImportRouteError(err);
  const body = (await res.json()) as { error?: string };
  return { status: res.status, error: body.error ?? "" };
}