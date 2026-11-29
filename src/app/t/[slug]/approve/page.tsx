import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { WeeklyApprovalDesk } from "@/components/storefront/WeeklyApprovalDesk";
import { loadApprovalPack } from "@/lib/axiom/demand-radar.server";

type PageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  return { title: `Approve weekly posts · ${slug}` };
}

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value ?? "").trim();
}

export default async function WeeklyApprovePage({ params, searchParams }: PageProps) {
  const { slug } = await params;
  const query = await searchParams;
  const token = first(query.token);
  const pack = await loadApprovalPack(slug, token);
  if (!pack) notFound();
  return <WeeklyApprovalDesk pack={pack} />;
}
