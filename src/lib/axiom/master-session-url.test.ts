import assert from "node:assert/strict";
import test from "node:test";
import { stripMasterKeyFromHref } from "./master-session-url.ts";

test("strips key immediately while keeping other params and hash", () => {
  const { key, next } = stripMasterKeyFromHref(
    "https://axiom.local/master?tab=leads&key=preview-session-xx&ref=desk#pulse",
  );
  assert.equal(key, "preview-session-xx");
  assert.equal(next, "/master?tab=leads&ref=desk#pulse");
});

test("no-op when key is absent", () => {
  const { key, next } = stripMasterKeyFromHref("https://axiom.local/master?tab=leads#pulse");
  assert.equal(key, "");
  assert.equal(next, "/master?tab=leads#pulse");
});

test("strips a lone key query", () => {
  const { key, next } = stripMasterKeyFromHref("https://axiom.local/master?key=aaaaaaaaaaaaaaaa");
  assert.equal(key, "aaaaaaaaaaaaaaaa");
  assert.equal(next, "/master");
});

test("?unlock= bookmark is captured as an unlock and stripped", () => {
  const { key, next, source } = stripMasterKeyFromHref(
    "https://rankbotapp.com/master?unlock=aaaaaaaaaaaaaaaa&tab=leads#pulse",
  );
  assert.equal(key, "aaaaaaaaaaaaaaaa");
  assert.equal(source, "unlock");
  assert.equal(next, "/master?tab=leads#pulse");
});

test("#unlock= fragment is captured and stripped, other fragment params stay", () => {
  const { key, next, source } = stripMasterKeyFromHref("https://rankbotapp.com/master#unlock=bbbbbbbbbbbbbbbb");
  assert.equal(key, "bbbbbbbbbbbbbbbb");
  assert.equal(source, "unlock");
  assert.equal(next, "/master");
  const keep = stripMasterKeyFromHref("https://rankbotapp.com/master?x=1#unlock=bbbbbbbbbbbbbbbb&view=q");
  assert.equal(keep.next, "/master?x=1#view=q");
});

test("legacy ?key= still works and reports its source", () => {
  const { source } = stripMasterKeyFromHref("https://axiom.local/master?key=aaaaaaaaaaaaaaaa");
  assert.equal(source, "key");
});

test("plain #pulse fragments are untouched", () => {
  assert.equal(stripMasterKeyFromHref("https://axiom.local/master#pulse").next, "/master#pulse");
});
