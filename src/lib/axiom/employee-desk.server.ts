import "server-only";

import { cookies } from "next/headers";
import { getSql } from "@/lib/db";
import { newId } from "@/lib/utils";
import { cleanShopSlug } from "@/lib/axiom/hydrate-storefront";
import { sampleEmployeesForShop } from "@/lib/axiom/employee-sample";
import { parseAvailabilityJson } from "@/lib/axiom/slot-windows";
import { parseDashboardConfig } from "@/lib/axiom/dashboard.ts";
import type { Appointment, Employee, PortfolioItem, ShopNotice } from "@/lib/axiom/types";
import { isReserved555Number } from "@/lib/axiom/demand-radar";

const COOKIE = "axiom_employee_desk";

export type EmployeeDeskSnapshot = {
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

type EmployeeRow = {
  id: string;
  shop_id: string;
  display_name: string;
  title: string;
  bio: string;
  phone: string;
  avatar_url: string;
  invite_status: string;
  availability_json: string | null;
  dashboard_config: string | null;
  sms_alerts_enabled: boolean | null;
  is_active: boolean | null;
};

function mapEmployee(row: EmployeeRow, serviceIds: string[]): Employee {
  return {
    id: row.id,
    shopId: row.shop_id,
    displayName: row.display_name,
    title: row.title || "Specialist",
    bio: row.bio || "",
    phone: row.phone || "",
    avatarUrl: row.avatar_url || "",
    inviteStatus: row.invite_status === "claimed" ? "claimed" : "pending",
    serviceIds,
    dashboardConfig: parseDashboardConfig(row.dashboard_config),
    availability: parseAvailabilityJson(row.availability_json) as Employee["availability"],
  };
}

function missingColumn(err: unknown): boolean {
  const message = err instanceof Error ? err.message : "";
  return /sms_alerts_enabled|is_active|undefined_column/i.test(message);
}

export async function readEmployeeRows(shopId: string): Promise<EmployeeRow[]> {
  const sql = await getSql();
  try {
    return await sql<EmployeeRow>`
      select id, shop_id, display_name, title, bio, phone, avatar_url, invite_status,
             availability_json, dashboard_config,
             coalesce(sms_alerts_enabled, true) as sms_alerts_enabled,
             coalesce(is_active, true) as is_active
      from employees
      where shop_id = ${shopId}
      order by created_at asc
    `;
  } catch (err) {
    if (!missingColumn(err)) throw err;
    const rows = await sql<Omit<EmployeeRow, "sms_alerts_enabled" | "is_active"> & { sms_alerts_enabled?: null; is_active?: null }>`
      select id, shop_id, display_name, title, bio, phone, avatar_url, invite_status,
             availability_json, dashboard_config
      from employees
      where shop_id = ${shopId}
      order by created_at asc
    `;
    return rows.map((row) => ({
      ...row,
      sms_alerts_enabled: true,
      is_active: true,
    }));
  }
}

export async function loadShopEmployeesForPublic(slug: string): Promise<{
  shopId: string;
  shopName: string;
  employees: Employee[];
  portfolio: PortfolioItem[];
  isSample: boolean;
}> {
  const key = cleanShopSlug(slug);
  const sql = await getSql();
  const shops = await sql<{ id: string; name: string | null; niche: string | null }>`
    select id, name, niche from shops where slug = ${key} limit 1
  `;
  const shop = shops[0];
  if (!shop) {
    const sample = sampleEmployeesForShop(`shop_${key}`, key, "contractor");
    return { shopId: `shop_${key}`, shopName: key, employees: sample, portfolio: [], isSample: true };
  }
  const rows = (await readEmployeeRows(shop.id)).filter((row) => row.is_active !== false);
  if (!rows.length) {
    return {
      shopId: shop.id,
      shopName: shop.name || key,
      employees: sampleEmployeesForShop(shop.id, shop.name || key, shop.niche || "contractor"),
      portfolio: [],
      isSample: true,
    };
  }
  const serviceMap = await sql<{ employee_id: string; service_id: string }>`
    select es.employee_id, es.service_id
    from employee_services es
    join employees e on e.id = es.employee_id
    where e.shop_id = ${shop.id}
  `.catch(() => [] as { employee_id: string; service_id: string }[]);
  const byEmp = new Map<string, string[]>();
  for (const link of serviceMap) {
    const list = byEmp.get(link.employee_id) ?? [];
    list.push(link.service_id);
    byEmp.set(link.employee_id, list);
  }
  const employees = rows.map((row) => mapEmployee(row, byEmp.get(row.id) ?? []));
  const portfolio = await listApprovedPortfolio(shop.id);
  return { shopId: shop.id, shopName: shop.name || key, employees, portfolio, isSample: false };
}

async function listApprovedPortfolio(shopId: string): Promise<PortfolioItem[]> {
  const sql = await getSql();
  const rows = await sql<{
    id: string;
    employee_id: string;
    image_url: string;
    caption: string;
    status: string | null;
    display_name: string;
  }>`
    select p.id, p.employee_id, p.image_url, p.caption, p.status, e.display_name
    from portfolio_items p
    join employees e on e.id = p.employee_id
    where p.shop_id = ${shopId}
      and coalesce(p.status, 'approved') = 'approved'
    order by p.created_at desc
    limit 48
  `.catch(() => []);
  return rows.map((row) => ({
    id: row.id,
    employeeId: row.employee_id,
    imageUrl: row.image_url,
    caption: row.caption,
    status: "approved" as const,
    employeeName: row.display_name,
  }));
}

export async function readEmployeeSession(slug: string): Promise<{ employeeId: string } | null> {
  const key = cleanShopSlug(slug);
  const jar = await cookies();
  const raw = jar.get(COOKIE)?.value;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as {
      slug?: string;
      employeeId?: string;
    };
    if (parsed.slug !== key || !parsed.employeeId) return null;
    return { employeeId: parsed.employeeId };
  } catch {
    return null;
  }
}

export async function setEmployeeSession(slug: string, employeeId: string): Promise<void> {
  const key = cleanShopSlug(slug);
  const payload = Buffer.from(JSON.stringify({ slug: key, employeeId }), "utf8").toString("base64url");
  const jar = await cookies();
  jar.set(COOKIE, payload, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 90,
  });
}

export async function clearEmployeeSession(): Promise<void> {
  const jar = await cookies();
  jar.delete(COOKIE);
}

export async function resolveEmployeeForDesk(slug: string, employeeId: string): Promise<Employee | null> {
  const team = await loadShopEmployeesForPublic(slug);
  if (team.isSample) {
    return team.employees.find((row) => row.id === employeeId) ?? team.employees[0] ?? null;
  }
  const sql = await getSql();
  const rows = await readEmployeeRows(team.shopId);
  const row = rows.find((r) => r.id === employeeId);
  if (!row || row.is_active === false) return null;
  const links = await sql<{ service_id: string }>`
    select service_id from employee_services where employee_id = ${row.id}
  `.catch(() => []);
  return mapEmployee(
    row,
    links.map((l) => l.service_id),
  );
}

async function loadAppointments(shopId: string, employeeId?: string): Promise<Appointment[]> {
  const sql = await getSql();
  const rows = await sql<{
    id: string;
    shop_id: string;
    employee_id: string;
    service_id: string;
    customer_name: string;
    customer_phone: string;
    starts_at: string;
    status: string;
    payment_status: string;
    payment_cents: number;
    payment_ref: string | null;
    display_name: string;
    service_name: string;
  }>`
    select a.id, a.shop_id, a.employee_id, a.service_id, a.customer_name, a.customer_phone,
           a.starts_at::text as starts_at, a.status, a.payment_status, a.payment_cents, a.payment_ref,
           e.display_name, s.name as service_name
    from appointments a
    join employees e on e.id = a.employee_id
    left join services s on s.id = a.service_id
  where a.shop_id = ${shopId}
      and a.starts_at >= now() - interval '1 day'
      and a.status in ('pending', 'confirmed', 'completed')
      and (${employeeId ?? null}::text is null or a.employee_id = ${employeeId ?? null})
    order by a.starts_at asc
    limit 80
  `.catch(() => []);
  return rows.map((row) => ({
    id: row.id,
    shopId: row.shop_id,
    employeeId: row.employee_id,
    employeeName: row.display_name,
    serviceId: row.service_id,
    serviceName: row.service_name || "Visit",
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    startsAt: row.starts_at,
    status: row.status as Appointment["status"],
    paymentStatus: row.payment_status,
    paymentCents: Number(row.payment_cents) || 0,
    paymentRef: row.payment_ref,
  }));
}

async function loadEmployeeNotices(shopId: string, employeeId: string): Promise<ShopNotice[]> {
  const sql = await getSql();
  const rows = await sql<{
    id: string;
    channel: ShopNotice["channel"];
    kind: ShopNotice["kind"];
    employee_id: string | null;
    destination: string;
    subject: string;
    body: string;
    status: ShopNotice["status"];
    detail: string;
    created_at: string;
  }>`
    select id, channel, kind, employee_id, destination, subject, body, status, detail, created_at::text
    from shop_notifications
    where shop_id = ${shopId}
      and (employee_id = ${employeeId} or employee_id is null)
      and kind in ('booking_request', 'booking_confirmed', 'booking_paid')
    order by created_at desc
    limit 30
  `.catch(() => []);
  return rows.map((row) => ({
    id: row.id,
    channel: row.channel,
    kind: row.kind,
    employeeId: row.employee_id,
    destination: row.destination,
    subject: row.subject,
    body: row.body,
    status: row.status,
    detail: row.detail,
    createdAt: row.created_at,
  }));
}

export async function readEmployeeDeskSnapshot(slug: string, employeeId: string): Promise<EmployeeDeskSnapshot | null> {
  const team = await loadShopEmployeesForPublic(slug);
  const employee = team.isSample
    ? team.employees.find((e) => e.id === employeeId) ?? team.employees[0]
    : await resolveEmployeeForDesk(slug, employeeId);
  if (!employee) return null;
  const myBookings = team.isSample ? [] : await loadAppointments(team.shopId, employee.id);
  const shopBookings = team.isSample ? [] : await loadAppointments(team.shopId);
  const notices = team.isSample ? [] : await loadEmployeeNotices(team.shopId, employee.id);
  const unreadCount = notices.filter((n) => n.status === "queued").length;
  const portfolio = team.isSample
    ? []
    : await listStaffPortfolioItems(team.shopId, employee.id, false);
  return {
    shopId: team.shopId,
    shopName: team.shopName,
    slug: cleanShopSlug(slug),
    employee,
    portfolio,
    myBookings,
    shopBookings,
    notices,
    unreadCount,
    isSample: team.isSample,
  };
}

export async function listStaffPortfolioItems(
  shopId: string,
  employeeId: string,
  approvedOnly: boolean,
): Promise<PortfolioItem[]> {
  const sql = await getSql();
  const rows = await sql<{
    id: string;
    employee_id: string;
    image_url: string;
    caption: string;
    status: string | null;
  }>`
    select id, employee_id, image_url, caption, status
    from portfolio_items
    where shop_id = ${shopId} and employee_id = ${employeeId}
      and (${approvedOnly} = false or coalesce(status, 'approved') = 'approved')
    order by created_at desc
    limit 60
  `.catch(() => []);
  return rows.map((row) => ({
    id: row.id,
    employeeId: row.employee_id,
    imageUrl: row.image_url,
    caption: row.caption,
    status: (row.status as PortfolioItem["status"]) || "approved",
  }));
}

export async function updateEmployeeProfile(input: {
  shopId: string;
  employeeId: string;
  displayName?: string;
  title?: string;
  bio?: string;
  phone?: string;
  smsAlertsEnabled?: boolean;
  isActive?: boolean;
  availability?: Partial<Employee["availability"]>;
}): Promise<void> {
  const sql = await getSql();
  const existing = await sql<{ availability_json: string | null }>`
    select availability_json from employees where id = ${input.employeeId} and shop_id = ${input.shopId} limit 1
  `;
  const row = existing[0];
  if (!row) throw new Error("Employee not found");
  let availabilityJson = row.availability_json ?? "";
  if (input.availability) {
    const parsed = parseAvailabilityJson(row.availability_json);
    const merged = { ...parsed, ...input.availability };
    availabilityJson = JSON.stringify(merged);
  }
  try {
    await sql`
      update employees set
        display_name = coalesce(${input.displayName ?? null}, display_name),
        title = coalesce(${input.title ?? null}, title),
        bio = coalesce(${input.bio ?? null}, bio),
        phone = coalesce(${input.phone ?? null}, phone),
        sms_alerts_enabled = coalesce(${input.smsAlertsEnabled ?? null}, sms_alerts_enabled),
        is_active = coalesce(${input.isActive ?? null}, is_active),
        availability_json = ${availabilityJson}
      where id = ${input.employeeId} and shop_id = ${input.shopId}
    `;
  } catch (err) {
    if (!missingColumn(err)) throw err;
    await sql`
      update employees set
        display_name = coalesce(${input.displayName ?? null}, display_name),
        title = coalesce(${input.title ?? null}, title),
        bio = coalesce(${input.bio ?? null}, bio),
        phone = coalesce(${input.phone ?? null}, phone),
        availability_json = ${availabilityJson}
      where id = ${input.employeeId} and shop_id = ${input.shopId}
    `;
  }
}

export async function setEmployeeAvatar(shopId: string, employeeId: string, imageUrl: string): Promise<void> {
  const sql = await getSql();
  await sql`
    update employees set avatar_url = ${imageUrl.slice(0, 400_000)}
    where id = ${employeeId} and shop_id = ${shopId}
  `;
}

export async function addEmployeePortfolioItem(input: {
  shopId: string;
  employeeId: string;
  imageUrl: string;
  caption: string;
}): Promise<PortfolioItem> {
  const sql = await getSql();
  const id = newId("pf");
  const caption = input.caption.trim().slice(0, 200);
  try {
    await sql`
      insert into portfolio_items (id, shop_id, employee_id, image_url, caption, status)
      values (${id}, ${input.shopId}, ${input.employeeId}, ${input.imageUrl.slice(0, 400_000)}, ${caption}, ${"approved"})
    `;
  } catch {
    await sql`
      insert into portfolio_items (id, shop_id, employee_id, image_url, caption)
      values (${id}, ${input.shopId}, ${input.employeeId}, ${input.imageUrl.slice(0, 400_000)}, ${caption})
    `;
  }
  return { id, employeeId: input.employeeId, imageUrl: input.imageUrl, caption, status: "approved" };
}

export async function removeEmployeePortfolioItem(shopId: string, employeeId: string, itemId: string): Promise<void> {
  const sql = await getSql();
  await sql`
    delete from portfolio_items
    where id = ${itemId} and shop_id = ${shopId} and employee_id = ${employeeId}
  `;
}

export async function resolveShopBookingEmployee(
  shopId: string,
  preferredEmployeeId?: string | null,
): Promise<{ employeeId: string; employeeName: string; serviceId: string; serviceName: string } | null> {
  const sql = await getSql();
  const pickEmp = async (employeeId: string) => {
    const rows = await sql<{ id: string; display_name: string }>`
      select id, display_name from employees where shop_id = ${shopId} and id = ${employeeId} limit 1
    `.catch(() => [] as { id: string; display_name: string }[]);
    return rows[0] ?? null;
  };
  let emp =
    preferredEmployeeId && !preferredEmployeeId.startsWith("sample_")
      ? await pickEmp(preferredEmployeeId)
      : null;
  if (!emp) {
    const rows = await sql<{ id: string; display_name: string }>`
      select id, display_name from employees where shop_id = ${shopId} order by created_at asc limit 1
    `.catch(() => [] as { id: string; display_name: string }[]);
    emp = rows[0] ?? null;
  }
  if (!emp) return null;
  const svcRows = await sql<{ id: string; name: string }>`
    select id, name from services where shop_id = ${shopId} order by sort_order asc, created_at asc limit 1
  `.catch(() => [] as { id: string; name: string }[]);
  const svc = svcRows[0];
  if (!svc) return null;
  return {
    employeeId: emp.id,
    employeeName: emp.display_name,
    serviceId: svc.id,
    serviceName: svc.name || "Visit",
  };
}

export async function employeeSmsAllowed(shopId: string, employeeId: string, phone: string): Promise<boolean> {
  if (!phone || isReserved555Number(phone)) return false;
  const sql = await getSql();
  try {
    const rows = await sql<{ sms_alerts_enabled: boolean }>`
      select coalesce(sms_alerts_enabled, true) as sms_alerts_enabled
      from employees where id = ${employeeId} and shop_id = ${shopId} limit 1
    `;
    return rows[0]?.sms_alerts_enabled !== false;
  } catch (err) {
    if (missingColumn(err)) return true;
    throw err;
  }
}

export async function pingEmployeeInbox(input: {
  shopId: string;
  employeeId: string;
  kind: ShopNotice["kind"];
  subject: string;
  body: string;
}): Promise<void> {
  const sql = await getSql();
  await sql`
    insert into shop_notifications (
      id, shop_id, channel, kind, employee_id, destination, subject, body, status, detail
    ) values (
      ${newId("ntf")}, ${input.shopId}, ${"inbox"}, ${input.kind}, ${input.employeeId},
      ${"employee_station"}, ${input.subject.slice(0, 160)}, ${input.body.slice(0, 800)},
      ${"queued"}, ${""}
    )
  `.catch(() => undefined);
}