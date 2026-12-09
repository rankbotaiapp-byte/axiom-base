import { EmployeeDesk } from "@/components/employee/EmployeeDesk";

export default async function ShopEmployeePage({ params }: { params: Promise<{ shopSlug: string }> }) {
  const { shopSlug } = await params;
  return <EmployeeDesk slug={shopSlug} routeBase="root" />;
}