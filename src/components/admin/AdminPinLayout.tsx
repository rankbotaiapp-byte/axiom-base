"use client";

import { useEffect, useState, type ReactNode } from "react";
import { TenantAdminGate } from "@/components/admin/TenantAdminGate";
import { TenantAdminSetupGate } from "@/components/admin/TenantAdminSetupGate";

export function AdminPinLayout({ children }: { children: ReactNode }) {
  const [slug, setSlug] = useState("");
  const [hasPassword, setHasPassword] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let stop = false;
    void fetch("/api/tenant/admin/session?fromAdmin=1", { credentials: "include" })
      .then(async (res) => {
        const json = (await res.json().catch(() => ({}))) as { slug?: string; hasPassword?: boolean };
        if (stop) return;
        setSlug(String(json.slug || ""));
        setHasPassword(Boolean(json.hasPassword));
        setReady(true);
      })
      .catch(() => {
        if (!stop) setReady(true);
      });
    return () => {
      stop = true;
    };
  }, []);

  if (!ready) {
    return <main className="grid min-h-dvh place-items-center bg-[#050507]" aria-busy="true" />;
  }
  if (hasPassword && slug) {
    return <TenantAdminGate slug={slug}>{children}</TenantAdminGate>;
  }
  if (slug) {
    return <TenantAdminSetupGate slug={slug} />;
  }
  return children;
}
