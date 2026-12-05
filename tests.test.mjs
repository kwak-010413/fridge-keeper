import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const html = await readFile(new URL("./index.html", import.meta.url), "utf8");
const css = await readFile(new URL("./styles.css", import.meta.url), "utf8");
const js = await readFile(new URL("./app.js", import.meta.url), "utf8");
const server = await readFile(new URL("./server.mjs", import.meta.url), "utf8");

test("dashboard and core app views have matching targets", () => {
  for (const page of ["home", "fridge", "recipes", "ledger"]) {
    assert.match(html, new RegExp(`id="page-${page}"`));
    assert.match(html, new RegExp(`data-page="${page}"`));
  }
});

test("ingredient management, shopping, expiry and waste handlers are present", () => {
  for (const token of ["expiryInfo", "openIngredientModal", "data-edit", "data-waste", "shopping-check", "monthSpend", "monthWaste"]) {
    assert.ok(js.includes(token), `Missing core functionality: ${token}`);
  }
});

test("DOM IDs are unique and statically referenced IDs exist", () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length, "HTML should not contain duplicate IDs");
  const declared = new Set(ids);
  for (const match of js.matchAll(/\$\("#([a-zA-Z][\w-]*)"\)/g)) {
    assert.ok(declared.has(match[1]), `Missing DOM target: #${match[1]}`);
  }
});

test("AI key is only read by the server", () => {
  assert.ok(server.includes("process.env.OPENAI_API_KEY"));
  assert.ok(server.includes('app.post("/api/recommend"'));
  assert.ok(!js.includes("OPENAI_API_KEY"));
  assert.ok(js.includes('fetch("/api/recommend"'));
});

test("recipe recommendations account for expiry, availability, and real inventory", () => {
  for (const token of ["inventorySnapshot", "urgentCoverage", "expiredMatches", "feasible", "daysUntilExpiry", "expiringIngredients"]) {
    assert.ok(js.includes(token), `Missing inventory-aware recommendation rule: ${token}`);
  }
  assert.match(js, /활용 재료/);
  assert.match(js, /추가로 필요한 재료/);
  assert.match(js, /만드는 순서/);
  assert.match(server, /candidate\.feasible === true/);
});

test("recipe images have a local illustration fallback", () => {
  assert.match(js, /recipe\.imageUrl/);
  assert.match(js, /recipe-illustration/);
});

test("responsive layout and mobile navigation exist", () => {
  assert.match(css, /@media\s*\(max-width:\s*760px\)/);
  assert.match(html, /class="mobile-nav"/);
});
