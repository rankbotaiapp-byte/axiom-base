import { EmployeeDesk } from "@/components/employee/EmployeeDesk";

export default async function TenantEmployeePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <EmployeeDesk slug={slug} routeBase="t" />;
}