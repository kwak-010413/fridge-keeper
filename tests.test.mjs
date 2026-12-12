import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { bindRecipeModeActions } from "./recipe-actions.mjs";
import { calculateRecommendations, expenseRatioLabel, getUsableInventory, isDuplicateIngredient, isValidDate, migrateState, normalizeIngredientName, rankCatalogRecipes, scoreRecipe, sumPurchasesByMonth, sumWasteByMonth, upcomingIngredients } from "./domain.mjs";

const html = await readFile(new URL("./index.html", import.meta.url), "utf8");
const css = await readFile(new URL("./styles.css", import.meta.url), "utf8");
const js = await readFile(new URL("./app.js", import.meta.url), "utf8");
const server = await readFile(new URL("./server.mjs", import.meta.url), "utf8");
const pythonServer = await readFile(new URL("./server.py", import.meta.url), "utf8");
const renderConfig = await readFile(new URL("./render.yaml", import.meta.url), "utf8");
const recipeActions = await readFile(new URL("./recipe-actions.mjs", import.meta.url), "utf8");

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
  for (const id of ["ingredient-name", "ingredient-purchase", "ingredient-expiry", "ingredient-duplicate-modal", "reset-sample-data", "clear-all-data"]) assert.ok(declared.has(id), `Missing required control #${id}`);
});

test("AI key is only read by the server", () => {
  assert.ok(pythonServer.includes('os.getenv("OPENAI_API_KEY")'));
  assert.ok(!js.includes("OPENAI_API_KEY"));
  assert.ok(js.includes('fetch("/api/recommend"'));
  assert.match(pythonServer, /AsyncOpenAI/);
});

test("recipe recommendations account for expiry, availability, and real inventory", () => {
  for (const token of ["inventorySnapshot", "feasible", "daysUntilExpiry", "calculateRecommendations", "isValidDate"]) {
    assert.ok(js.includes(token), `Missing inventory-aware recommendation rule: ${token}`);
  }
  assert.match(js, /활용 재료/);
  assert.match(js, /추가로 필요한 재료/);
  assert.match(js, /만드는 순서/);
  assert.match(server, /actuallyFeasible/);
});

test("recipe images have a local illustration fallback", () => {
  assert.match(js, /recipe\.imageUrl/);
  assert.match(js, /recipe-illustration/);
});

test("responsive layout and mobile navigation keep all cards visible", () => {
  assert.match(css, /@media\s*\(max-width:\s*760px\)/);
  assert.match(html, /class="mobile-nav"/);
  assert.doesNotMatch(css, /recipe-card:last-child:nth-child\(odd\)\s*\{\s*display:\s*none/);
});

test("v1 state migrates without losing purchases and does not duplicate migration", () => {
  const v1 = { version: 1, ingredients: [{ id: "a", name: "두부", category: "가공식품", quantity: "1모", purchaseDate: "2026-12-01", price: 1800 }], shopping: [], waste: [], settings: { time: "30" } };
  const migrated = migrateState(v1, { style: "자유식", time: "any", diet: "일반식", difficulty: "간단" });
  assert.equal(migrated.version, 2);
  assert.equal(migrated.purchases.length, 1);
  assert.equal(migrated.settings.time, "any");
  assert.equal(migrateState(migrated, {}).purchases.length, 1);
});

test("v1 legacy default cooking time migrates to unrestricted time", () => {
  const v1 = { version: 1, ingredients: [], shopping: [], waste: [], settings: { style: "자유식", time: "30", diet: "일반식", difficulty: "간단" } };
  assert.equal(migrateState(v1, { style: "자유식", time: "any", diet: "일반식", difficulty: "간단" }).settings.time, "any");
});

test("v1 disposed item history reconstructs its purchase event", () => {
  const v1 = { version: 1, ingredients: [], shopping: [], waste: [{ id: "w", ingredientId: "gone", name: "우유", category: "유제품", date: "2026-12-04", price: 3000, reason: "소비기한 경과" }] };
  const migrated = migrateState(v1, {});
  assert.equal(migrated.purchases.length, 1);
  assert.equal(migrated.purchases[0].purchaseDate, "2026-12-04");
});

test("ingredient aliases and usable lots choose the earliest unexpired lot", () => {
  assert.equal(normalizeIngredientName(" 계란 "), normalizeIngredientName("달걀"));
  const lots = getUsableInventory([
    { id: "old", name: "계란", expiryDate: "2026-12-01" },
    { id: "fresh", name: "달걀", expiryDate: "2026-12-10" },
  ], "2026-12-05");
  assert.equal(lots.length, 1);
  assert.equal(lots[0].id, "fresh");
  assert.equal(upcomingIngredients([{ id: "expired", expiryDate: "2026-12-01" }, { id: "near", expiryDate: "2026-12-06" }], "2026-12-05")[0].id, "near");
});

test("duplicate detection compares aliases but excludes the edited lot", () => {
  const existing = [{ id: "a", name: "계란" }];
  assert.equal(isDuplicateIngredient(existing, { name: "달걀" })?.id, "a");
  assert.equal(isDuplicateIngredient(existing, { name: "달걀" }, "a"), null);
});

test("date validation rejects impossible calendar days", () => {
  assert.equal(isValidDate("2026-02-29"), false);
  assert.equal(isValidDate("2028-02-29"), true);
});

test("recipe settings are strict filters while matches and missing items stay explicit", () => {
  const catalog = [
    { id: "fit", name: "조건 일치", style: "한식", minutes: 12, difficulty: "간단", diet: "고단백식", ingredients: ["계란", "두부"], optional: [] },
    { id: "wrong-style", name: "종류 불일치", style: "양식", minutes: 12, difficulty: "간단", diet: "고단백식", ingredients: ["계란"], optional: [] },
    { id: "too-long", name: "시간 초과", style: "한식", minutes: 25, difficulty: "간단", diet: "고단백식", ingredients: ["계란"], optional: [] },
  ];
  const results = calculateRecommendations(catalog, [{ name: "달걀", expiryDate: "2026-12-06" }], { style: "한식", time: "20", diet: "고단백식", difficulty: "간단" }, "2026-12-05");
  assert.deepEqual(results.map((item) => item.recipe.id), ["fit"]);
  assert.deepEqual(results[0].matching, ["계란"]);
  assert.deepEqual(results[0].missing, ["두부"]);
  assert.equal(results[0].urgentItems[0].name, "달걀");
});

test("purchase history remains separate from waste totals", () => {
  const purchases = [{ purchaseDate: "2026-12-01", price: 1800 }];
  const waste = [{ date: "2026-12-04", price: 1800 }];
  assert.equal(sumPurchasesByMonth(purchases, "2026-12"), 1800);
  assert.equal(sumWasteByMonth(waste, "2026-12"), 1800);
  assert.match(expenseRatioLabel(10000, 1800), /18%/);
});

test("sample reset, clear action, quick entry, and ledger summary targets exist", () => {
  for (const id of ["reset-sample-data", "clear-all-data", "ingredient-duplicate-modal"]) assert.ok(html.includes(id));
  assert.ok(js.includes("ledger-summary"));
  for (const id of ["quick-ingredient-row", "purchase-shortcut-row", "expiry-shortcut-row"]) assert.ok(js.includes(id));
  for (const ingredient of ["두부", "계란", "양파", "대파", "우유"]) assert.ok(js.includes(`name: "${ingredient}"`) || html.includes(`data-quick-ingredient="${ingredient}"`));
});

test("single recipe scoring preserves a visible non-matching candidate", () => {
  const recipe = { id: "candidate", ingredients: ["버섯"], optional: [], style: "한식", minutes: 10, diet: "일반식", difficulty: "간단" };
  const result = scoreRecipe(recipe, { style: "한식", time: "any", diet: "일반식", difficulty: "간단" }, [], "2026-12-05");
  assert.equal(result.recipe.id, "candidate");
  assert.deepEqual(result.missing, ["버섯"]);
});

test("server validates recommendation settings and candidate inventory", () => {
  assert.match(pythonServer, /@app\.post\("\/api\/recommend"/);
  assert.match(pythonServer, /RateLimitError/);
  assert.match(pythonServer, /APIConnectionError/);
  assert.match(pythonServer, /text_format=Recommendation/);
});

test("Python API returns structured recipe data and handles missing key", () => {
  assert.match(pythonServer, /"api_key_missing"/);
  for (const field of ["name:", "reason:", "availableIngredients:", "missingIngredients:", "minutes:", "steps:"]) {
    assert.ok(pythonServer.includes(field), `Missing structured AI response field ${field}`);
  }
  assert.match(pythonServer, /"openai_rate_limit"/);
  assert.match(pythonServer, /"openai_connection_failed"/);
});

test("photo ingredient analysis uses a real server vision API and manual expiry confirmation", () => {
  assert.match(pythonServer, /@app\.post\("\/api\/analyze-ingredients"/);
  assert.match(pythonServer, /OPENAI_VISION_MODEL/);
  assert.match(pythonServer, /input_image/);
  assert.match(pythonServer, /image_too_large_or_empty/);
  assert.match(pythonServer, /uncertain: bool/);
  assert.match(js, /fetch\("\/api\/analyze-ingredients"/);
  assert.match(js, /data-photo-field="expiryDate" type="date" value=""/);
  assert.match(js, /function registerAnalyzedIngredients/);
  assert.match(html, /id="photo-ingredient-button"/);
  assert.match(html, /capture="environment"/);
});

test("Python server serves the existing frontend files", () => {
  assert.match(pythonServer, /FileResponse\(ROOT \/ "index\.html"\)/);
  assert.match(pythonServer, /@app\.get\("\//);
  assert.match(renderConfig, /runtime: python/);
});

test("internal catalog ranking puts fully available and expiring recipes first without AI", () => {
  const catalog = [
    { id: "match", ingredients: ["두부", "달걀"], optional: [], minutes: 10 },
    { id: "partial", ingredients: ["두부", "양파", "대파"], optional: [], minutes: 10 },
    { id: "expired", ingredients: ["우유"], optional: [], minutes: 5 },
  ];
  const ranked = rankCatalogRecipes(catalog, [
    { name: "두부", expiryDate: "2026-12-06" },
    { name: "달걀", expiryDate: "2026-12-25" },
    { name: "우유", expiryDate: "2026-12-04" },
  ], "2026-12-05");
  assert.deepEqual(ranked.map(({ recipe }) => recipe.id), ["match", "partial"]);
  assert.equal(ranked[0].feasible, true);
  assert.equal(ranked[0].matchRatio, 1);
  assert.deepEqual(ranked[1].missing, ["양파", "대파"]);
  assert.equal(ranked[0].urgentItems[0].name, "두부");
});

test("internal catalog ranking applies the selected recipe settings including 30 minutes", () => {
  const catalog = [
    { id: "korean-quick", style: "한식", minutes: 25, difficulty: "간단", diet: "일반식", ingredients: ["두부"], optional: [] },
    { id: "western-quick", style: "양식", minutes: 15, difficulty: "간단", diet: "일반식", ingredients: ["두부"], optional: [] },
    { id: "korean-long", style: "한식", minutes: 35, difficulty: "간단", diet: "일반식", ingredients: ["두부"], optional: [] },
    { id: "korean-hard", style: "한식", minutes: 20, difficulty: "일반", diet: "일반식", ingredients: ["두부"], optional: [] },
  ];
  const settings = { style: "한식", time: "30", diet: "일반식", difficulty: "간단" };
  const ranked = rankCatalogRecipes(catalog, [{ name: "두부", expiryDate: "2026-12-10" }], "2026-12-05", 20, settings);
  assert.deepEqual(ranked.map(({ recipe }) => recipe.id), ["korean-quick"]);
});

test("recipe modes make API invocation opt-in and expose distinct controls", () => {
  assert.match(html, /data-recipe-mode="ai"/);
  assert.match(html, /data-recipe-mode="local"/);
  assert.match(js, /onAi: requestAiRecipes/);
  assert.match(js, /rankCatalogRecipes\(catalog, state\.ingredients, localDate\(today\), 20\)/);
  assert.match(js, /API 호출 없음/);
  assert.match(html, /우리 집 냉장고 레시피/);
  assert.match(js, /bindRecipeModeActions\(document/);
  assert.match(recipeActions, /document\.addEventListener\("click"/);
});

test("a user click invokes only its selected recipe mode and ignores disabled buttons", () => {
  const listeners = [];
  const calls = [];
  bindRecipeModeActions({ addEventListener: (name, callback) => listeners.push(callback) }, {
    onAi: () => calls.push("ai"),
    onLocal: () => calls.push("local"),
  });
  assert.equal(listeners.length, 1);
  const click = (recipeMode, disabled = false) => listeners[0]({
    target: { closest: () => ({ dataset: { recipeMode }, disabled }) },
  });
  click("ai");
  click("local");
  click("ai", true);
  assert.deepEqual(calls, ["ai", "local"]);
});

test("AI and local recommendations share a stable card contract and respect stale requests", () => {
  assert.match(js, /function mapAiRecipe\(item, index\)/);
  assert.match(js, /matchRatio: recipe\.ingredients\.length \? matching\.length \/ recipe\.ingredients\.length : 0/);
  assert.match(js, /urgentItems: matchingIngredients\.filter/);
  assert.match(js, /requestId !== recipeRequestId \|\| recipeMode !== "ai"/);
  assert.match(js, /recipeRequestId \+= 1/);
  assert.match(js, /setRecipeMode\("ai"\)/);
  assert.match(js, /AI 레시피 추천에 실패했어요/);
  assert.doesNotMatch(js, /renderRecipes\(\);\s*showToast\(error instanceof Error/);
});

test("catalog ranking excludes inventory with missing expiry and deduplicates ingredient aliases", () => {
  const catalog = [
    { id: "egg-aliases", ingredients: ["계란", "달걀"], optional: [], minutes: 5 },
    { id: "expired-or-unknown", ingredients: ["우유"], optional: [], minutes: 5 },
  ];
  const ranked = rankCatalogRecipes(catalog, [
    { name: "달걀", expiryDate: "2026-12-10" },
    { name: "우유" },
  ], "2026-12-05");
  assert.equal(ranked.length, 1);
  assert.deepEqual(ranked[0].matching, ["계란"]);
  assert.equal(ranked[0].matchRatio, 1);
});

test("all catalog entries have unique IDs and required ingredients are not described as optional", () => {
  const catalog = js.match(/const catalog = \[([\s\S]*?)\n  \];/)?.[1] ?? "";
  const ids = [...catalog.matchAll(/\{ id: "([^"]+)"/g)].map((match) => match[1]);
  assert.ok(ids.length >= 20);
  assert.equal(new Set(ids).size, ids.length);
  const pasta = catalog.match(/\{ id: "spinach-mushroom",[^\n]+/)[0];
  assert.match(pasta, /ingredients: \[[^\]]*"파스타면"/);
  assert.doesNotMatch(pasta, /optional: \[[^\]]*"파스타면"/);
  const yogurt = catalog.match(/\{ id: "banana-yogurt-bowl",[^\n]+/)[0];
  assert.match(yogurt, /ingredients: \[[^\]]*"플레인 요거트"/);
  assert.doesNotMatch(yogurt, /optional: \[[^\]]*"플레인 요거트"/);
});

test("AI API preserves a selected 30-minute limit", () => {
  assert.match(pythonServer, /Literal\["any", "10", "20", "30"\]/);
  assert.match(pythonServer, /recipe\.minutes > int\(settings\["time"\]\)/);
  assert.doesNotMatch(pythonServer, /normalize_unrestricted_time/);
  assert.match(pythonServer, /recipe\.diet != settings\["diet"\]/);
  assert.match(pythonServer, /def normalize_ingredient_name/);
});

test("internal recipe catalog contains at least 20 entries", () => {
  const catalog = js.match(/const catalog = \[([\s\S]*?)\n  \];/)?.[1] ?? "";
  assert.ok([...catalog.matchAll(/\{ id: /g)].length >= 20);
});
