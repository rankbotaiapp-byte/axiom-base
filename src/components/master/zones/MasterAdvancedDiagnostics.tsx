"use client";

import type { ReactNode } from "react";

export function MasterAdvancedDiagnostics({ children }: { children: ReactNode }) {
  return (
    <details className="mt-10 rounded-2xl border border-white/10 bg-black/30 p-4 open:bg-black/45">
      <summary className="cursor-pointer list-none text-sm font-semibold text-white/70 marker:content-none">
        <span className="inline-flex items-center gap-2">
          <span className="text-[#00ffcc]">▸</span>
          Advanced diagnostics
          <span className="text-xs font-normal text-white/40">Raw checks, queues, and operator controls</span>
        </span>
      </summary>
      <div className="mt-6 space-y-4 border-t border-white/10 pt-6">{children}</div>
    </details>
  );
}