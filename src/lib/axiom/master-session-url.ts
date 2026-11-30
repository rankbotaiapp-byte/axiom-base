/**
 * Capture the owner key from the master desk URL and scrub it from the address
 * bar before POST /api/master/session. Other query params and the hash stay.
 *
 * Accepted forms:
 *  - `/master?unlock=<key>` — one-click bookmark, claims a 30-day pass
 *  - `/master#unlock=<key>` — same, but the fragment never reaches server logs
 *  - `/master?key=<key>`    — legacy one-off claim
 *
 * Module-level capture survives React Strict Mode remounts after the URL is
 * already stripped, so the key is not lost and the claim is not posted twice.
 */

export type MasterUrlKeySource = "unlock" | "key" | "";

let capturedKey: string | undefined;
let capturedSource: MasterUrlKeySource = "";
let claimStarted = false;

/** Pure: drop `unlock`/`key` from an href, keep every other param and the hash. */
export function stripMasterKeyFromHref(href: string): { key: string; next: string; source: MasterUrlKeySource } {
  const url = new URL(href, "https://axiom.local");
  let key = "";
  let source: MasterUrlKeySource = "";

  const hash = new URLSearchParams(url.hash.replace(/^#/, ""));
  const hashUnlock = url.hash.includes("unlock=") ? hash.get("unlock")?.trim() ?? "" : "";
  if (hashUnlock) {
    key = hashUnlock;
    source = "unlock";
  }
  if (url.hash.includes("unlock=")) {
    hash.delete("unlock");
    const rest = hash.toString();
    url.hash = rest ? `#${rest}` : "";
  }

  const queryUnlock = url.searchParams.get("unlock")?.trim() ?? "";
  const queryKey = url.searchParams.get("key")?.trim() ?? "";
  if (!key && queryUnlock) {
    key = queryUnlock;
    source = "unlock";
  } else if (!key && queryKey) {
    key = queryKey;
    source = "key";
  }
  url.searchParams.delete("unlock");
  url.searchParams.delete("key");
  return { key, source, next: `${url.pathname}${url.search}${url.hash}` };
}

export function applyMasterKeyStripToWindow(): { key: string; source: MasterUrlKeySource } {
  if (typeof window === "undefined") return { key: "", source: "" };
  const { key, source, next } = stripMasterKeyFromHref(window.location.href);
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (current !== next) {
    window.history.replaceState(window.history.state, "", next);
  }
  return { key, source };
}

/** First call reads + strips. Later calls return the same in-memory key. */
export function captureMasterUrlKeyOnce(): string {
  if (capturedKey !== undefined) return capturedKey;
  const { key, source } = applyMasterKeyStripToWindow();
  capturedKey = key;
  capturedSource = source;
  return capturedKey;
}

/** How the captured key arrived. `unlock` claims the 30-day bookmark pass. */
export function capturedMasterUrlKeySource(): MasterUrlKeySource {
  return capturedSource;
}

/** True only for the first caller — Strict Mode's second mount gets false. */
export function beginMasterSessionClaimOnce(): boolean {
  if (claimStarted) return false;
  claimStarted = true;
  return true;
}

export function resetMasterUrlKeyCaptureForTests(): void {
  capturedKey = undefined;
  capturedSource = "";
  claimStarted = false;
}
