/**
 * Minimal shops rows for smoke-batch preloaded_leads missing tenants.
 */
import { config as loadDotenv } from "dotenv";
import pg from "pg";
import { randomBytes } from "node:crypto";

loadDotenv({ path: ".env.local" });
loadDotenv({ path: ".env" });

const SLUGS = ["accurate-plumbing", "accurate-plumbing-solutions"];

const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();

const out = [];
for (const slug of SLUGS) {
  const exists = await c.query(`select id from shops where slug = $1 limit 1`, [slug]);
  if (exists.rows[0]?.id) {
    out.push({ slug, action: "exists", shopId: exists.rows[0].id });
    continue;
  }
  const lead = await c.query(
    `select business_name, coalesce(trade_type,'plumbing') as trade_type from preloaded_leads where lead_slug = $1 limit 1`,
    [slug],
  );
  const name = (lead.rows[0]?.business_name || slug).slice(0, 80);
  const nicheRaw = String(lead.rows[0]?.trade_type || "plumbing").toLowerCase();
  const niche = /electr/.test(nicheRaw) ? "electrical" : "plumbing";
  const shopId = `shop_smoke_${randomBytes(6).toString("hex")}`;
  try {
    await c.query(
      `insert into shops (id, slug, name, niche, is_showcase, onboarding_step)
       values ($1, $2, $3, $4, false, 'generated')`,
      [shopId, slug, name, niche],
    );
    out.push({ slug, action: "inserted", shopId, niche });
  } catch (err) {
    const { provisionTenant } = await import("../src/lib/axiom/provision.ts");
    const prov = await provisionTenant({ slug, shopName: name, niche, status: "trialing" });
    out.push({ slug, action: "provisionTenant", shopId: prov.shopId });
  }
}

console.log(JSON.stringify(out, null, 2));
await c.end();