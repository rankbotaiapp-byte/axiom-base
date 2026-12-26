"use client";

import { useCallback, useEffect, useState } from "react";
import type { Appointment, Employee, PortfolioItem, ShopNotice } from "@/lib/axiom/types";

type EmployeeDeskSnapshot = {
  shopId: string;
  shopName: string;
  slug: string;
  employee: Employee;
  portfolio: PortfolioItem[];
  myBookings: Appointment[];
  shopBookings: Appointment[];
  notices: ShopNotice[];
  unreadCount: number;
  isSample: boolean;
};

type TeamOption = { id: string; displayName: string; title: string };

async function compress(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.82);
}

function whenLabel(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function EmployeeDesk({ slug, routeBase }: { slug: string; routeBase: "t" | "root" }) {
  const [team, setTeam] = useState<TeamOption[]>([]);
  const [snapshot, setSnapshot] = useState<EmployeeDeskSnapshot | null>(null);
  const [tab, setTab] = useState<"mine" | "shop" | "album" | "profile">("mine");
  const [loginId, setLoginId] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const api = `/api/shops/${encodeURIComponent(slug)}`;
  const homeHref = routeBase === "t" ? `/t/${slug}` : `/${slug}`;

  const loadTeam = useCallback(async () => {
    const res = await fetch(`${api}/team`, { cache: "no-store" });
    if (!res.ok) return;
    const body = (await res.json()) as { employees?: Employee[] };
    setTeam(
      (body.employees ?? []).map((row) => ({
        id: row.id,
        displayName: row.displayName,
        title: row.title,
      })),
    );
  }, [api]);

  const loadDesk = useCallback(async () => {
    const res = await fetch(`${api}/employee/desk`, { cache: "no-store" });
    if (res.status === 401) {
      setSnapshot(null);
      return;
    }
    if (!res.ok) {
      setNote("Could not load your station.");
      return;
    }
    const body = (await res.json()) as { snapshot?: EmployeeDeskSnapshot };
    setSnapshot(body.snapshot ?? null);
    setNote("");
  }, [api]);

  useEffect(() => {
    void loadTeam();
    void loadDesk();
  }, [loadTeam, loadDesk]);

  useEffect(() => {
    const timer = window.setInterval(() => void loadDesk(), 12_000);
    return () => window.clearInterval(timer);
  }, [loadDesk]);

  async function signIn() {
    if (!loginId) return;
    setBusy(true);
    const res = await fetch(`${api}/employee/session`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ employeeId: loginId }),
    });
    setBusy(false);
    if (!res.ok) {
      setNote("Could not open station — check your invite or pick the right name.");
      return;
    }
    await loadDesk();
  }

  async function signOut() {
    await fetch(`${api}/employee/session`, { method: "DELETE" });
    setSnapshot(null);
  }

  async function saveProfile(patch: Record<string, unknown>) {
    setBusy(true);
    const res = await fetch(`${api}/employee/profile`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    });
    setBusy(false);
    if (!res.ok) {
      setNote("Save failed.");
      return;
    }
    await loadDesk();
    setNote("Saved.");
  }

  if (!snapshot) {
    return (
      <main className="mx-auto min-h-dvh max-w-lg bg-[#050507] px-4 py-8 text-white">
        <a href={homeHref} className="text-xs text-[#00ffcc]">
          ← Back to storefront
        </a>
        <h1 className="mt-4 text-2xl font-semibold">Employee station</h1>
        <p className="mt-2 text-sm text-white/55">Choose your name to see your bookings and update your profile.</p>
        <label className="mt-6 grid gap-2">
          <span className="text-xs text-white/45">You are</span>
          <select
            value={loginId}
            onChange={(e) => setLoginId(e.target.value)}
            className="rounded-xl border border-white/15 bg-black/50 px-3 py-3 text-sm"
          >
            <option value="">Select…</option>
            {team.map((row) => (
              <option key={row.id} value={row.id}>
                {row.displayName} · {row.title}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={busy || !loginId}
          onClick={() => void signIn()}
          className="mt-4 w-full rounded-full bg-[#00ffcc] py-3 text-sm font-bold text-[#050507] disabled:opacity-40"
        >
          Open my station
        </button>
        {note ? <p className="mt-3 text-xs text-white/50">{note}</p> : null}
      </main>
    );
  }

  const emp = snapshot.employee;
  const unread = snapshot.unreadCount;

  return (
    <main className="mx-auto min-h-dvh max-w-lg bg-[#050507] pb-16 text-white">
      <header className="sticky top-0 z-10 border-b border-white/10 bg-[#050507]/95 px-4 py-3 backdrop-blur-md">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{emp.displayName}</p>
            <p className="truncate text-xs text-white/45">{snapshot.shopName}</p>
          </div>
          {unread > 0 ? (
            <span className="rounded-full bg-[#ff2a3d] px-2 py-0.5 text-[10px] font-bold">{unread} new</span>
          ) : null}
          <button type="button" onClick={() => void signOut()} className="text-xs text-white/45">
            Switch
          </button>
        </div>
        <nav className="mt-3 flex gap-1 overflow-x-auto text-xs">
          {(
            [
              ["mine", "My bookings"],
              ["shop", "Full schedule"],
              ["album", "My work"],
              ["profile", "Profile"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`shrink-0 rounded-full px-3 py-1.5 ${
                tab === id ? "bg-[#00ffcc]/15 text-[#00ffcc]" : "text-white/50"
              }`}
            >
              {label}
            </button>
          ))}
        </nav>
      </header>

      {snapshot.isSample ? (
        <p className="mx-4 mt-4 rounded-xl border border-[#FFE500]/30 bg-[#FFE500]/10 px-3 py-2 text-xs text-[#FFE500]">
          Sample team — add real staff in owner admin to enable live bookings and alerts.
        </p>
      ) : null}

      {note ? <p className="mx-4 mt-3 text-xs text-white/50">{note}</p> : null}

      {tab === "mine" ? (
        <BookingList title="Assigned to you" rows={snapshot.myBookings} notices={snapshot.notices} />
      ) : null}
      {tab === "shop" ? <BookingList title="Whole shop schedule" rows={snapshot.shopBookings} notices={[]} /> : null}
      {tab === "album" ? (
        <AlbumTab
          slug={slug}
          portfolio={snapshot.portfolio}
          busy={busy}
          onRefresh={() => void loadDesk()}
          onNote={setNote}
          setBusy={setBusy}
        />
      ) : null}
      {tab === "profile" ? (
        <ProfileTab employee={emp} busy={busy} onSave={(patch) => void saveProfile(patch)} />
      ) : null}
    </main>
  );
}

function BookingList({
  title,
  rows,
  notices,
}: {
  title: string;
  rows: Appointment[];
  notices: ShopNotice[];
}) {
  return (
    <div className="px-4 py-4">
      <h2 className="text-sm font-semibold text-white/80">{title}</h2>
      <ul className="mt-3 space-y-2">
        {rows.length === 0 ? (
          <li className="text-sm text-white/40">No upcoming bookings on the board.</li>
        ) : (
          rows.map((row) => (
            <li key={row.id} className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-3 text-sm">
              <p className="font-medium">{row.customerName}</p>
              <p className="mt-1 text-white/55">
                {row.serviceName} · {whenLabel(row.startsAt)}
              </p>
              <p className="mt-1 text-xs text-white/40">
                {row.employeeName} · {row.status}
              </p>
            </li>
          ))
        )}
      </ul>
      {notices.length > 0 ? (
        <>
          <h3 className="mt-6 text-xs font-medium uppercase tracking-wide text-white/45">Alerts</h3>
          <ul className="mt-2 space-y-2">
            {notices.slice(0, 6).map((n) => (
              <li key={n.id} className="rounded-lg border border-[#00ffcc]/20 px-3 py-2 text-xs text-white/70">
                <strong className="text-white">{n.subject}</strong>
                <p className="mt-1">{n.body}</p>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

function ProfileTab({
  employee,
  busy,
  onSave,
}: {
  employee: Employee;
  busy: boolean;
  onSave: (patch: Record<string, unknown>) => void;
}) {
  const [name, setName] = useState(employee.displayName);
  const [title, setTitle] = useState(employee.title);
  const [bio, setBio] = useState(employee.bio);
  const [sms, setSms] = useState(true);
  const [available, setAvailable] = useState(
    Object.values(employee.availability ?? {}).some(Boolean),
  );

  useEffect(() => {
    setName(employee.displayName);
    setTitle(employee.title);
    setBio(employee.bio);
  }, [employee]);

  return (
    <div className="px-4 py-4">
      <div className="flex items-center gap-3">
        <img
          src={employee.avatarUrl || "/media/hero-poster.jpg"}
          alt=""
          className="size-16 rounded-2xl object-cover"
        />
        <label className="rounded-full border border-white/20 px-3 py-2 text-xs">
          Change photo
          <input
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              void compress(file).then((avatarUrl) => onSave({ avatarUrl }));
            }}
          />
        </label>
      </div>
      <label className="mt-4 grid gap-1 text-sm">
        <span className="text-white/45">Name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} className="rounded-lg border border-white/15 bg-black/40 px-3 py-2" />
      </label>
      <label className="mt-3 grid gap-1 text-sm">
        <span className="text-white/45">Role / specialty</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} className="rounded-lg border border-white/15 bg-black/40 px-3 py-2" />
      </label>
      <label className="mt-3 grid gap-1 text-sm">
        <span className="text-white/45">Short bio</span>
        <textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={3} className="rounded-lg border border-white/15 bg-black/40 px-3 py-2" />
      </label>
      <label className="mt-4 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={sms} onChange={(e) => setSms(e.target.checked)} />
        Text me when a new job is booked
      </label>
      <label className="mt-2 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={available} onChange={(e) => setAvailable(e.target.checked)} />
        Available for new bookings
      </label>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          onSave({
            displayName: name,
            title,
            bio,
            smsAlertsEnabled: sms,
            isActive: available,
          })
        }
        className="mt-6 w-full rounded-full bg-[#00ffcc] py-3 text-sm font-bold text-[#050507] disabled:opacity-40"
      >
        Save profile
      </button>
    </div>
  );
}

function AlbumTab({
  slug,
  portfolio,
  busy,
  onRefresh,
  onNote,
  setBusy,
}: {
  slug: string;
  portfolio: PortfolioItem[];
  busy: boolean;
  onRefresh: () => void;
  onNote: (value: string) => void;
  setBusy: (value: boolean) => void;
}) {
  const [caption, setCaption] = useState("");
  const api = `/api/shops/${encodeURIComponent(slug)}/employee/portfolio`;

  async function upload(file: File) {
    setBusy(true);
    try {
      const body = new FormData();
      body.set("image", file);
      body.set("caption", caption);
      body.set("scheduledFor", "today");
      const res = await fetch(api, {
        method: "POST",
        body,
      });
      if (!res.ok) throw new Error("Upload failed");
      setCaption("");
      onNote("Photo added to your album.");
      onRefresh();
    } catch {
      onNote("Upload failed.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true);
    await fetch(`${api}?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    setBusy(false);
    onRefresh();
  }

  return (
    <div className="px-4 py-4">
      <p className="text-sm text-white/55">Photos appear on the public storefront under your name.</p>
      <label className="mt-4 grid gap-2">
        <span className="text-xs text-white/45">Caption</span>
        <input value={caption} onChange={(e) => setCaption(e.target.value)} className="rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm" />
      </label>
      <label className="mt-2 inline-flex cursor-pointer rounded-full border border-[#00ffcc]/40 px-4 py-2 text-xs text-[#00ffcc]">
        {busy ? "Uploading…" : "Upload photo"}
        <input type="file" accept="image/*" capture="environment" className="hidden" disabled={busy} onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
      </label>
      <div className="mt-4 grid grid-cols-2 gap-2">
        {portfolio.map((item) => (
          <figure key={item.id} className="overflow-hidden rounded-xl border border-white/10">
            <img src={item.imageUrl} alt="" className="aspect-square w-full object-cover" />
            {item.caption ? <figcaption className="px-2 py-1 text-[10px] text-white/50">{item.caption}</figcaption> : null}
            <button type="button" className="w-full py-1 text-[10px] text-[#ff8a95]" onClick={() => void remove(item.id)}>
              Remove
            </button>
          </figure>
        ))}
      </div>
    </div>
  );
}