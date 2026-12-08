"use client";

export function HudStatSkeleton() {
  return (
    <div className="animate-pulse rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2">
      <div className="h-2 w-2/3 rounded bg-white/10" />
      <div className="mt-3 h-6 w-1/2 rounded bg-white/15" />
    </div>
  );
}

export function HudCardSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      {Array.from({ length: count }, (_, index) => (
        <HudStatSkeleton key={index} />
      ))}
    </div>
  );
}

export function VendorCardSkeleton({ count = 7 }: { count?: number }) {
  return (
    <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4 2xl:grid-cols-7">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="animate-pulse rounded-xl border border-white/10 bg-black/40 p-3">
          <div className="h-2 w-1/2 rounded bg-white/10" />
          <div className="mt-3 h-5 w-2/3 rounded bg-[#00ffcc]/20" />
          <div className="mt-2 h-2 w-1/3 rounded bg-white/10" />
        </div>
      ))}
    </div>
  );
}