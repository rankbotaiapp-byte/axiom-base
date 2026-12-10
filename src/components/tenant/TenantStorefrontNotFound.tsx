import Link from "next/link";

export function TenantStorefrontNotFound() {
  return (
    <main className="grid min-h-dvh place-items-center bg-[#050507] px-6 text-center text-[#f4f7fb]">
      <div className="max-w-md rounded-2xl border border-white/10 bg-white/[0.03] px-6 py-10 backdrop-blur-md">
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#00f2fe]">Storefront</p>
        <h1 className="mt-3 text-2xl font-bold tracking-tight">Storefront not found</h1>
        <p className="mt-3 text-sm leading-relaxed text-[#b6bec7]">
          Create yours in about 60 seconds — $1 preview, then your trade storefront goes live with Autopilot.
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex min-h-11 items-center justify-center rounded-full border border-[#00f2fe]/40 bg-[#00f2fe]/10 px-5 font-mono text-[11px] uppercase tracking-[0.14em] text-[#00f2fe] transition hover:bg-[#00f2fe]/20"
        >
          Start on the home carousel
        </Link>
      </div>
    </main>
  );
}