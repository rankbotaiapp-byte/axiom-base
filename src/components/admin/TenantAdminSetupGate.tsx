"use client";

import { useEffect, useState } from "react";
import { TenantAdminPasswordSetup } from "@/components/admin/TenantAdminPasswordSetup";

export function TenantAdminSetupGate({ slug }: { slug: string }) {
  const [sessionOk, setSessionOk] = useState<boolean | null>(null);

  useEffect(() => {
    let stop = false;
    void fetch(`/api/tenant/admin/session?slug=${encodeURIComponent(slug)}`, { credentials: "include" })
      .then(async (res) => (res.ok ? ((await res.json()) as { sessionOk?: boolean }) : null))
      .then((json) => {
        if (!stop) setSessionOk(Boolean(json?.sessionOk));
      })
      .catch(() => {
        if (!stop) setSessionOk(false);
      });
    return () => {
      stop = true;
    };
  }, [slug]);

  return (
    <main className="axiom-tenant-admin-gate grid min-h-dvh place-items-center bg-[#050507] px-4 text-white">
      <div className="w-full max-w-md">
        {sessionOk === false ? (
          <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-6">
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#00f2fe]">Axiom shop desk</p>
            <h1 className="mt-2 text-xl font-semibold">Create your 4-digit PIN</h1>
            <p className="mt-2 text-sm text-white/60">
              Open the admin link from your checkout text to create this PIN. Reloading this page asks again.
            </p>
          </section>
        ) : sessionOk ? (
          <TenantAdminPasswordSetup slug={slug} onSaved={() => window.location.reload()} />
        ) : (
          <div className="h-10 w-48 animate-pulse rounded-full bg-white/10" />
        )}
      </div>
    </main>
  );
}
