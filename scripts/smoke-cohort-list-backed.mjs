import { config as loadDotenv } from "dotenv";
import pg from "pg";

loadDotenv({ path: ".env.local" });
loadDotenv({ path: ".env" });

const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
const a = await c.query(
  `select s.slug, s.name, s.niche, pl.lead_slug is not null as has_lead
   from shops s
   left join preloaded_leads pl on pl.lead_slug = s.slug
   where lower(coalesce(s.niche,'')) ~ 'plumb|electr' and coalesce(s.is_showcase,false)=false
   order by s.slug limit 30`,
);
const b = await c.query(
  `select lead_slug, business_name, trade_type from preloaded_leads
   where exists(select 1 from shops s where s.slug = lead_slug) limit 30`,
);
console.log("shops plumb/electr:", JSON.stringify(a.rows, null, 2));
console.log("preloaded w/ shop:", JSON.stringify(b.rows, null, 2));
await c.end();