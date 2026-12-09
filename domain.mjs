export function normalizeIngredientName(name) {
  const normalized = String(name ?? "").trim().toLocaleLowerCase("ko-KR").replace(/\s+/g, "");
  if (["계란", "달걀", "계란류"].includes(normalized)) return "달걀";
  if (["대파", "파"].includes(normalized)) return "대파";
  return normalized;
}

export function isDuplicateIngredient(existingItems, candidate, editingId = null) {
  const candidateName = normalizeIngredientName(candidate.name);
  if (!candidateName) return null;
  return existingItems.find((item) => item.id !== editingId && normalizeIngredientName(item.name) === candidateName) ?? null;
}

export function daysUntilExpiry(expiryDate, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(expiryDate ?? ""))) return Number.POSITIVE_INFINITY;
  const expiry = new Date(`${expiryDate}T00:00:00`);
  const current = new Date(`${today}T00:00:00`);
  if (Number.isNaN(expiry.getTime()) || Number.isNaN(current.getTime()) || expiry.getFullYear() !== Number(expiryDate.slice(0, 4)) || expiry.getMonth() + 1 !== Number(expiryDate.slice(5, 7)) || expiry.getDate() !== Number(expiryDate.slice(8, 10)) || current.getFullYear() !== Number(today.slice(0, 4)) || current.getMonth() + 1 !== Number(today.slice(5, 7)) || current.getDate() !== Number(today.slice(8, 10))) return Number.POSITIVE_INFINITY;
  return Math.round((expiry - current) / 86400000);
}

export function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value ?? ""))) return false;
  const parsed = new Date(`${value}T00:00:00`);
  return !Number.isNaN(parsed.getTime())
    && parsed.getFullYear() === Number(value.slice(0, 4))
    && parsed.getMonth() + 1 === Number(value.slice(5, 7))
    && parsed.getDate() === Number(value.slice(8, 10));
}

export function getUsableInventory(ingredients, today) {
  const lotsByName = new Map();
  for (const item of ingredients) {
    const key = normalizeIngredientName(item.name);
    const days = daysUntilExpiry(item.expiryDate, today);
    if (!key || !Number.isFinite(days) || days < 0) continue;
    const lots = lotsByName.get(key) ?? [];
    lots.push({ ...item, daysUntilExpiry: days });
    lotsByName.set(key, lots);
  }
  return [...lotsByName.values()].map((lots) =>
    lots.sort((left, right) => left.daysUntilExpiry - right.daysUntilExpiry)[0],
  );
}

export function upcomingIngredients(ingredients, today) {
  return ingredients
    .map((item) => ({ ...item, daysUntilExpiry: daysUntilExpiry(item.expiryDate, today) }))
    .filter((item) => item.daysUntilExpiry >= 0 && item.daysUntilExpiry <= 7)
    .sort((left, right) => left.daysUntilExpiry - right.daysUntilExpiry);
}

export function calculateRecommendations(catalog, ingredients, settings, today) {
  const inventory = getUsableInventory(ingredients, today);
  const inventoryByName = new Map(inventory.map((item) => [normalizeIngredientName(item.name), item]));
  const results = catalog
    .filter((recipe) => settings.style === "자유식" || recipe.style === settings.style)
    .filter((recipe) => settings.time === "any" || recipe.minutes <= Number(settings.time))
    .filter((recipe) => recipe.diet === settings.diet || (recipe.additionalDiets ?? []).includes(settings.diet))
    .filter((recipe) => recipe.difficulty === settings.difficulty)
    .map((recipe) => {
      const matching = recipe.ingredients.filter((name) => inventoryByName.has(normalizeIngredientName(name)));
      const missing = recipe.ingredients.filter((name) => !inventoryByName.has(normalizeIngredientName(name)));
      const optionalMissing = (recipe.optional ?? []).filter((name) => !inventoryByName.has(normalizeIngredientName(name)));
      const matchingInventory = [...new Map(matching
        .map((name) => inventoryByName.get(normalizeIngredientName(name)))
        .map((item) => [normalizeIngredientName(item.name), item])).values()];
      const urgentItems = matchingInventory.filter((item) => item.daysUntilExpiry <= 7)
        .sort((left, right) => left.daysUntilExpiry - right.daysUntilExpiry);
      const score = urgentItems.length * 100 + matching.length * 10 - missing.length * 15;
      return {
        recipe,
        matching,
        matchingInventory,
        missing,
        optionalMissing,
        urgentItems,
        feasible: missing.length === 0,
        score,
      };
    })
    .filter((result) => result.matching.length > 0)
    .sort((left, right) => right.score - left.score || left.recipe.minutes - right.recipe.minutes)
    .slice(0, 3);
  return results;
}

export function rankCatalogRecipes(catalog, ingredients, today, limit = 20, settings = null) {
  const inventory = getUsableInventory(ingredients, today);
  const inventoryByName = new Map(inventory.map((item) => [normalizeIngredientName(item.name), item]));
  return catalog
    .filter((recipe) => !settings || settings.style === "자유식" || recipe.style === settings.style)
    .filter((recipe) => !settings || settings.time === "any" || recipe.minutes <= Number(settings.time))
    .filter((recipe) => !settings || recipe.diet === settings.diet || (recipe.additionalDiets ?? []).includes(settings.diet))
    .filter((recipe) => !settings || recipe.difficulty === settings.difficulty)
    .map((recipe) => {
      const required = [...new Set(recipe.ingredients.map(normalizeIngredientName))];
      const matching = recipe.ingredients
        .filter((name, index, values) => values.findIndex((value) => normalizeIngredientName(value) === normalizeIngredientName(name)) === index)
        .filter((name) => inventoryByName.has(normalizeIngredientName(name)))
        .map((name) => inventoryByName.get(normalizeIngredientName(name)).name);
      const missing = required
        .filter((name) => !inventoryByName.has(name))
        .map((name) => recipe.ingredients.find((ingredient) => normalizeIngredientName(ingredient) === name));
      const optionalMissing = (recipe.optional ?? [])
        .filter((name, index, values) => values.findIndex((value) => normalizeIngredientName(value) === normalizeIngredientName(name)) === index)
        .filter((name) => !inventoryByName.has(normalizeIngredientName(name)));
      const matchingInventory = [...new Map(matching
        .map((name) => inventoryByName.get(normalizeIngredientName(name)))
        .map((item) => [normalizeIngredientName(item.name), item])).values()];
      const urgentItems = matchingInventory.filter((item) => item.daysUntilExpiry <= 7)
        .sort((left, right) => left.daysUntilExpiry - right.daysUntilExpiry);
      const matchRatio = required.length ? matching.length / required.length : 0;
      return {
        recipe,
        matching,
        missing,
        optionalMissing,
        urgentItems,
        feasible: missing.length === 0,
        matchRatio,
        score: (missing.length === 0 ? 10000 : 0) + matchRatio * 1000 + urgentItems.length * 50 + matching.length * 10 - missing.length,
      };
    })
    .filter((result) => result.matching.length > 0)
    .sort((left, right) => right.score - left.score || right.matchRatio - left.matchRatio || left.recipe.minutes - right.recipe.minutes)
    .slice(0, limit);
}

export function sumPurchasesByMonth(purchases, month) {
  return purchases
    .filter((item) => Number.isFinite(Date.parse(`${item.purchaseDate}T00:00:00`)))
    .filter((item) => item.purchaseDate?.startsWith(month))
    .reduce((sum, item) => sum + (Number(item.price) || 0), 0);
}

export function sumWasteByMonth(waste, month) {
  return waste
    .filter((item) => Number.isFinite(Date.parse(`${item.date}T00:00:00`)))
    .filter((item) => item.date?.startsWith(month))
    .reduce((sum, item) => sum + (Number(item.price) || 0), 0);
}

export function expenseRatioLabel(spending, waste) {
  if (!waste) return "기록된 폐기가 없어요.";
  if (!spending) return `이번 달 폐기 금액은 ${Math.round(waste).toLocaleString("ko-KR")}원입니다. 구매 기록도 입력하면 비교할 수 있어요.`;
  return `이번 달 폐기 금액은 구매 기록의 ${Math.round(waste / spending * 100)}%예요. 다음 장보기에서 수량을 조절할 때 참고해 보세요.`;
}

export function scoreRecipe(recipe, settings, inventory, today) {
  return calculateRecommendations([recipe], inventory, settings, today)[0]
    ?? { recipe, matching: [], missing: recipe.ingredients, optionalMissing: recipe.optional ?? [], urgentItems: [], feasible: false, score: Number.NEGATIVE_INFINITY };
}

export function migrateState(saved, defaultSettings) {
  if (!saved || !Array.isArray(saved.ingredients) || !Array.isArray(saved.shopping) || !Array.isArray(saved.waste)) return null;
  const sourceVersion = Number(saved.version) || 1;
  let purchases = Array.isArray(saved.purchases) ? [...saved.purchases] : [];
  const knownIds = new Set(purchases.map((item) => item.ingredientId));
  const ingredientIds = new Set(saved.ingredients.map((item) => item.id));
  for (const ingredient of saved.ingredients) {
    if (!knownIds.has(ingredient.id)) {
      purchases.push({
        id: `purchase-${ingredient.id}`,
        ingredientId: ingredient.id,
        name: ingredient.name,
        category: ingredient.category,
        quantity: ingredient.quantity,
        purchaseDate: ingredient.purchaseDate,
        price: Number(ingredient.price) || 0,
      });
      knownIds.add(ingredient.id);
    }
  }
  const waste = saved.waste.map((item) => ({
    ...item,
    purchaseDate: item.purchaseDate ?? saved.ingredients.find((ingredient) => ingredient.id === item.ingredientId)?.purchaseDate ?? item.date,
  }));
  for (const item of waste) {
    if (item.ingredientId && !knownIds.has(item.ingredientId) && !ingredientIds.has(item.ingredientId)) {
      purchases.push({
        id: `purchase-${item.ingredientId}`,
        ingredientId: item.ingredientId,
        name: item.name,
        category: item.category,
        purchaseDate: item.purchaseDate,
        price: Number(item.price) || 0,
      });
      knownIds.add(item.ingredientId);
    }
  }
  if (!Array.isArray(saved.purchases)) {
    for (const item of waste) {
      if (!item.ingredientId) continue;
      purchases = purchases.filter((purchase) => purchase.ingredientId !== item.ingredientId);
      if (item.purchaseDate) purchases.push({
        id: `purchase-${item.ingredientId}`,
        ingredientId: item.ingredientId,
        name: item.name,
        category: item.category,
        purchaseDate: item.purchaseDate,
        price: Number(item.price) || 0,
      });
    }
  }
  const settings = { ...defaultSettings, ...saved.settings };
  if (settings.time === "30" && (!saved.settings?.time || (sourceVersion < 2 && saved.settings?.time === "30"))) settings.time = "any";
  return {
    ...saved,
    version: Math.max(2, sourceVersion),
    purchases,
    waste,
    settings,
  };
}
