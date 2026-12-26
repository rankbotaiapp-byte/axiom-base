import type { ReactNode } from "react";
import { AdminPinLayout } from "@/components/admin/AdminPinLayout";

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <AdminPinLayout>{children}</AdminPinLayout>;
}
