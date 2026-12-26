import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import type { Sql } from "../db";
import { decideContentPost, readContentQueue } from "./master-content-queue.server";

test("content checklist, status filters and atomic, tenant-bound decisions", async () => {
  const db = new PGlite();
  const query: Sql["query"] = async <T>(text: string, params?: unknown[]) => (await db.query<T>(text, params)).rows;
  const sql: Sql = Object.assign(
    <T>(strings: TemplateStringsArray, ...values: unknown[]) =>
      query<T>(strings.reduce((text, s, i) => text + "$" + i + s), values),
    { query },
  );
  try {
    await db.exec(`
      create table shops (id text, slug text, niche text, is_simulated boolean, test_run_id text);
      create table tenants (shop_id text, zernio_profile_ids jsonb);
      create table local_demand_signals (id text, headline text, expires_at timestamptz);
      create table shop_social_accounts (shop_id text, platform text, status text, token_expires_at timestamptz,
        access_token text, refresh_token text);
      create table shop_social_posts (
        id text primary key, shop_id text default 'a', status text, last_error text default '',
        delivered jsonb default '[]', created_at timestamptz default now(), published_at timestamptz,
        scheduled_for timestamptz default now() + interval '1 day', seasonal_theme text default 'winter',
        caption text default 'Book https://example.org/t/fixture', asset_id text default '/media/sheets/plumbing/plumbing2_r0_c2.webp',
        tile_id text default '', collage_sheet_id text default '', source_video_hash text default '',
        channels text default '["facebook"]', demand_signal_id text
      );
    `);
    await sql`insert into shops values ('a','fixture','plumbing',true,${randomUUID()})`;
    await db.exec(`
      insert into shop_social_accounts values ('a','facebook','active',null,'fixture','');
      insert into shop_social_posts (id,status,last_error) values
        ('review','pending_approval',''), ('reject','pending_review',''), ('later','queued',''),
        ('sent','published',''), ('fail','failed','HTTP 503'), ('legacy','approved','Bearer private'),
        ('simulation','approved','simulation_mode'), ('done','approved',''), ('partial','failed','HTTP 503');
      update shop_social_posts set delivered='[{"ok":true}]' where id='partial';
      update shop_social_posts set scheduled_for=now()-interval '2 days', caption='https://example.org/t/other',
        channels='["facebook","instagram"]', tile_id='wrong' where id='reject';
    `);
    const origin = "https://example.org";
    const { items } = await readContentQueue(sql, origin, null);
    const review = items.find((item) => item.postId === "review")!;
    assert.equal(review.status, "pending_review");
    assert.ok(Object.values(review.checklist).every(Boolean));
    assert.equal(new URL(review.ctaUrl!).pathname, "/t/fixture");
    assert.ok(Object.values(items.find((item) => item.postId === "reject")!.checklist).every((ok) => !ok));
    assert.equal(items.find((item) => item.postId === "later")?.status, "scheduled");
    assert.equal(items.find((item) => item.postId === "legacy")?.status, "failed");
    assert.doesNotMatch(JSON.stringify(items), /private/);
    assert.equal(items.some((item) => item.postId === "simulation"), false);
    assert.equal(await decideContentPost(sql, "approve", "review", "b"), undefined);
    assert.equal(await decideContentPost(sql, "retry", "review", "a"), undefined);
    assert.equal(await decideContentPost(sql, "approve", "review", "a"), "approved");
    assert.equal(await decideContentPost(sql, "reject", "review", "a"), undefined);
    assert.equal(await decideContentPost(sql, "reject", "reject", "a"), "rejected");
    for (const id of ["sent", "simulation", "partial", "done", "later", "reject"]) {
      assert.equal(await decideContentPost(sql, "retry", id, "a"), undefined);
    }
    for (const id of ["legacy", "fail"]) {
      assert.equal(await decideContentPost(sql, "retry", id, "a"), "approved");
      assert.equal(await decideContentPost(sql, "retry", id, "a"), undefined);
    }
    const approved = await readContentQueue(sql, origin, "approved");
    assert.equal(approved.items.length, 4);
    assert.ok(approved.items.every((item) => item.status === "approved" && item.last_error === ""));
  } finally {
    await db.close();
  }
});
