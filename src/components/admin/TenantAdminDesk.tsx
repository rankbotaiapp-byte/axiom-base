"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { AxiomRingProvider } from "@/components/axiom-ring";
import { getOperatorData } from "@/lib/axiom/server";
import { AdminShell, type OpData } from "@/components/admin/AdminShell";
import { TenantAdminPasswordSetup } from "@/components/admin/TenantAdminPasswordSetup";
import { TenantStorefrontNotFound } from "@/components/tenant/TenantStorefrontNotFound";

export function TenantAdminDesk({ slug }: { slug: string }) {
  const reduce = useReducedMotion();
  const searchParams = useSearchParams();
  const welcome = searchParams.get("welcome") === "1";
  const [desk, setDesk] = useState<OpData | null>(null);
  const [readonly, setReadonly] = useState(true);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/tenant/admin/session?slug=${encodeURIComponent(slug)}`)
      .then(async (res) => (res.ok ? ((await res.json()) as { needsPasswordSetup?: boolean }) : null))
      .then((json) => {
        if (!cancelled && json?.needsPasswordSetup) setNeedsPassword(true);
      })
      .catch(() => undefined);
    void fetch(`/api/storefront/draft?slug=${encodeURIComponent(slug)}`)
      .then(async (response) => (response.ok ? ((await response.json()) as { phase?: string }) : null))
      .then((json) => {
        if (cancelled || !json?.phase) return;
        setReadonly(json.phase === "locked");
      })
      .catch(() => undefined);
    void getOperatorData({ data: slug })
      .then((next) => {
        if (cancelled) return;
        setDesk(next);
      })
      .catch(() => {
        if (!cancelled) setMissing(true);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  if (missing) {
    return <TenantStorefrontNotFound />;
  }

  if (!desk) {
    return (
      <main className="grid min-h-dvh place-items-center bg-obsidian">
        <div className="h-10 w-48 animate-pulse rounded-full bg-fg/10" />
      </main>
    );
  }

  return (
    <AxiomRingProvider shopId={desk.shop.id} slug={desk.shop.slug} ringColor={desk.shop.ringColor} mode={desk.mode}>
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: reduce ? 0 : 0.4 }}>
        {(welcome || needsPassword) && needsPassword ? (
          <div className="mx-auto max-w-[1400px] px-3 pt-6 sm:px-4 lg:px-6">
            <TenantAdminPasswordSetup slug={slug} />
          </div>
        ) : null}
        <AdminShell
          data={desk}
          readonly={readonly}
          routePrefix="t"
          onReload={() => {
            void getOperatorData({ data: slug }).then((next) => setDesk(next)).catch(() => undefined);
          }}
        />
      </motion.div>
    </AxiomRingProvider>
  );
}