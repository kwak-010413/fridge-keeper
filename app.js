(() => {
  "use strict";

  const STORAGE_KEY = "fridge-keeper.v1";
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const localDate = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  const isoDate = (days) => {
    const value = new Date(today);
    value.setDate(value.getDate() + days);
    return localDate(value);
  };
  const makeId = () => globalThis.crypto?.randomUUID?.() ?? `item-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const won = (value) => `₩${Math.round(Number(value) || 0).toLocaleString("ko-KR")}`;
  const safeDate = (value) => {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const parsed = new Date(`${value}T00:00:00`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  };
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
  const dateLabel = (value) => {
    const date = safeDate(value);
    return date ? `${date.getMonth() + 1}월 ${date.getDate()}일` : "날짜 없음";
  };
  const categoryEmoji = { 채소: "🥬", 과일: "🍓", 육류: "🥩", 해산물: "🦐", 유제품: "🥛", 가공식품: "🥫", 기타: "🛒" };

  function sampleIngredients() {
    return [
      { id: "sample-1", name: "시금치", category: "채소", quantity: "1단", purchaseDate: isoDate(-2), expiryDate: isoDate(1), storage: "냉장", price: 2800, sample: true },
      { id: "sample-2", name: "달걀", category: "유제품", quantity: "6개", purchaseDate: isoDate(-5), expiryDate: isoDate(3), storage: "냉장", price: 4200, sample: true },
      { id: "sample-3", name: "양송이버섯", category: "채소", quantity: "1팩", purchaseDate: isoDate(-3), expiryDate: isoDate(2), storage: "냉장", price: 3500, sample: true },
      { id: "sample-4", name: "두부", category: "가공식품", quantity: "1모", purchaseDate: isoDate(-1), expiryDate: isoDate(5), storage: "냉장", price: 1800, sample: true },
      { id: "sample-5", name: "방울토마토", category: "채소", quantity: "1팩", purchaseDate: isoDate(-3), expiryDate: isoDate(4), storage: "냉장", price: 4900, sample: true },
      { id: "sample-6", name: "우유", category: "유제품", quantity: "900ml", purchaseDate: isoDate(-2), expiryDate: isoDate(6), storage: "냉장", price: 3100, sample: true },
      { id: "sample-7", name: "닭가슴살", category: "육류", quantity: "2팩", purchaseDate: isoDate(-6), expiryDate: isoDate(9), storage: "냉동", price: 7900, sample: true },
      { id: "sample-8", name: "바나나", category: "과일", quantity: "3개", purchaseDate: isoDate(-4), expiryDate: isoDate(-1), storage: "실온", price: 2500, sample: true },
      { id: "sample-9", name: "김치", category: "가공식품", quantity: "1통", purchaseDate: isoDate(-14), expiryDate: isoDate(28), storage: "냉장", price: 8500, sample: true },
    ];
  }

  const defaultState = () => ({ version: 1, ingredients: sampleIngredients(), shopping: [], waste: [], settings: { style: "자유식", time: "30", diet: "일반식", difficulty: "간단" } });

  const localRepository = {
    load() {
      try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
        if (saved?.version === 1 && Array.isArray(saved.ingredients) && Array.isArray(saved.shopping) && Array.isArray(saved.waste)) {
          return { ...defaultState(), ...saved, settings: { ...defaultState().settings, ...saved.settings } };
        }
      } catch (error) {
        console.warn("Fridge Keeper local data could not be read.", error);
      }
      const fresh = defaultState();
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh)); } catch (error) { console.warn("Fridge Keeper local storage is unavailable.", error); }
      return fresh;
    },
    save(value) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    },
  };

  // Swap this repository for an authenticated API-backed adapter when a database is added.

  function loadState() {
    return localRepository.load();
  }

  const state = loadState();
  let activeFilter = "all";
  let activePage = "home";
  let toastTimer;
  const catalog = [
      { id: "spinach-egg-bowl", name: "시금치 달걀 덮밥", emoji: "🍳", tint: "#e8f0df", imageUrl: "https://images.unsplash.com/photo-1512621776951-a57141f2eefd?auto=format&fit=crop&w=900&q=80", style: "한식", minutes: 15, difficulty: "간단", diet: "고단백식", ingredients: ["시금치", "달걀"], optional: ["밥", "간장", "참기름"], steps: ["시금치는 깨끗하게 씻어 먹기 좋은 크기로 잘라요.", "팬에 기름을 두르고 시금치를 숨이 살짝 죽을 때까지 볶아요.", "달걀을 풀어 넣고 부드럽게 익힌 뒤 간장으로 간해요.", "따뜻한 밥 위에 올리고 참기름을 둘러 마무리해요."], match: ["시금치", "달걀"] },
      { id: "mushroom-dubu", name: "버섯 두부 볶음", emoji: "🍲", tint: "#e9efe2", imageUrl: "https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=900&q=80", style: "한식", minutes: 20, difficulty: "간단", diet: "다이어트식", ingredients: ["양송이버섯", "두부"], optional: ["대파", "간장", "다진 마늘"], steps: ["양송이버섯은 편으로 썰고 두부는 한입 크기로 잘라 물기를 빼요.", "팬에 두부를 노릇하게 굽고 잠시 덜어 둬요.", "같은 팬에 버섯을 볶다가 두부를 다시 넣어요.", "간장과 다진 마늘을 더해 가볍게 볶아 내요."], match: ["양송이버섯", "두부"] },
      { id: "tomato-egg", name: "방울토마토 달걀 볶음", emoji: "🍅", tint: "#f4e9dc", imageUrl: "https://images.unsplash.com/photo-1525351484163-7529414344d8?auto=format&fit=crop&w=900&q=80", style: "중식", minutes: 12, difficulty: "간단", diet: "일반식", ingredients: ["방울토마토", "달걀"], optional: ["소금", "후추", "식용유"], steps: ["방울토마토는 반으로 자르고 달걀은 소금 한 꼬집을 넣어 풀어요.", "달군 팬에 달걀을 부어 몽글하게 익힌 뒤 잠시 덜어 둬요.", "토마토를 볶아 과즙이 살짝 나오면 달걀을 다시 넣어요.", "후추로 마무리해 따뜻할 때 즐겨요."], match: ["방울토마토", "달걀"] },
      { id: "spinach-mushroom", name: "시금치 버섯 파스타", emoji: "🍝", tint: "#eee9df", imageUrl: "https://images.unsplash.com/photo-1473093295043-cdd812d0e601?auto=format&fit=crop&w=900&q=80", style: "양식", minutes: 25, difficulty: "일반", diet: "일반식", ingredients: ["시금치", "양송이버섯"], optional: ["파스타면", "마늘", "올리브유"], steps: ["파스타면을 포장지 안내 시간보다 1분 짧게 삶아요.", "팬에 올리브유와 마늘을 넣어 향을 내고 버섯을 볶아요.", "시금치와 면, 면수를 조금 넣어 함께 버무려요.", "소금과 후추로 간을 맞춰 완성해요."], match: ["시금치", "양송이버섯"] },
      { id: "chicken-spinach", name: "닭가슴살 시금치 볶음", emoji: "🥗", tint: "#e8eee1", imageUrl: "https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=900&q=80", style: "자유식", minutes: 20, difficulty: "간단", diet: "고단백식", ingredients: ["닭가슴살", "시금치"], optional: ["마늘", "올리브유", "후추"], steps: ["닭가슴살은 한입 크기로 썰고 시금치는 씻어 준비해요.", "팬에 마늘과 닭가슴살을 넣고 속까지 익혀요.", "시금치를 넣고 숨이 살짝 죽을 때까지만 볶아요.", "후추와 소금으로 간을 맞춰 담아내요."], match: ["닭가슴살", "시금치"] },
      { id: "banana-milk", name: "바나나 우유 스무디", emoji: "🥤", tint: "#f3eedf", imageUrl: "https://images.unsplash.com/photo-1553530666-ba11a7da3888?auto=format&fit=crop&w=900&q=80", style: "자유식", minutes: 5, difficulty: "간단", diet: "다이어트식", ingredients: ["바나나", "우유"], optional: ["얼음", "꿀"], steps: ["바나나는 껍질을 벗겨 적당한 크기로 잘라요.", "바나나와 우유, 얼음을 믹서에 넣어요.", "부드러워질 때까지 갈아 바로 마셔요."], match: ["바나나", "우유"] },
    { id: "kimchi-dubu", name: "김치 두부 볶음", emoji: "🥘", style: "한식", minutes: 15, difficulty: "간단", diet: "고단백식", ingredients: ["김치", "두부"], optional: ["대파", "참기름", "깨"], steps: ["두부는 먹기 좋은 크기로 썰어 물기를 빼요.", "팬에 김치를 넣고 중불에서 충분히 볶아요.", "두부를 넣고 부서지지 않게 살살 섞어 익혀요.", "참기름과 깨를 더해 마무리해요."], match: ["김치", "두부"] },
    { id: "tomato-spinach", name: "토마토 시금치 샐러드", emoji: "🥗", style: "양식", minutes: 10, difficulty: "간단", diet: "다이어트식", ingredients: ["방울토마토", "시금치"], optional: ["올리브유", "레몬즙", "소금"], steps: ["시금치는 찬물에 씻어 물기를 빼고 먹기 좋게 잘라요.", "방울토마토는 반으로 썰어요.", "올리브유와 레몬즙, 소금을 섞어 드레싱을 만들어요.", "채소와 드레싱을 가볍게 버무려 담아요."], match: ["방울토마토", "시금치"] },
    { id: "mushroom-omelet", name: "양송이 달걀 오믈렛", emoji: "🍳", style: "양식", minutes: 15, difficulty: "간단", diet: "고단백식", ingredients: ["양송이버섯", "달걀"], optional: ["우유", "소금", "후추"], steps: ["양송이버섯은 얇게 썰고 달걀은 소금과 함께 풀어요.", "팬에 버섯을 부드러워질 때까지 볶아요.", "달걀물을 붓고 약불에서 천천히 익혀요.", "반으로 접어 접시에 담고 후추를 뿌려요."], match: ["양송이버섯", "달걀"] },
    { id: "egg-rice", name: "초간단 달걀 간장밥", emoji: "🍚", style: "한식", minutes: 8, difficulty: "간단", diet: "일반식", ingredients: ["달걀"], optional: ["밥", "간장", "참기름"], steps: ["따뜻한 밥을 그릇에 담아요.", "달걀을 프라이하거나 부드럽게 스크램블해요.", "밥 위에 달걀을 올리고 간장과 참기름을 더해요.", "잘 섞어 따뜻할 때 먹어요."], match: ["달걀"] },
    { id: "spinach-dubu-soup", name: "시금치 두부 맑은국", emoji: "🍲", style: "한식", minutes: 18, difficulty: "간단", diet: "다이어트식", ingredients: ["시금치", "두부"], optional: ["대파", "국간장", "마늘"], steps: ["시금치를 씻어 먹기 좋게 자르고 두부는 깍둑썰기해요.", "냄비에 물과 다시마 육수를 끓이고 국간장으로 간해요.", "두부를 넣고 3분 끓인 뒤 시금치를 넣어요.", "시금치가 부드러워지면 대파를 넣고 불을 꺼요."], match: ["시금치", "두부"] },
    { id: "spinach-tomato-omelet", name: "시금치 토마토 오믈렛", emoji: "🍳", style: "양식", minutes: 15, difficulty: "간단", diet: "고단백식", ingredients: ["시금치", "방울토마토", "달걀"], optional: ["우유", "소금", "후추"], steps: ["시금치는 씻어 자르고 방울토마토는 반으로 잘라요.", "달걀에 우유와 소금을 넣어 풀어요.", "팬에서 시금치와 토마토를 가볍게 볶고 달걀물을 부어요.", "약불에서 뚜껑을 덮어 익힌 뒤 반으로 접어요."], match: ["시금치", "방울토마토", "달걀"] },
    { id: "banana-yogurt-bowl", name: "바나나 요거트 볼", emoji: "🥣", style: "자유식", minutes: 5, difficulty: "간단", diet: "다이어트식", ingredients: ["바나나", "우유"], optional: ["플레인 요거트", "견과류", "꿀"], steps: ["바나나를 먹기 좋은 크기로 썰어요.", "그릇에 플레인 요거트를 담아요.", "바나나를 올리고 견과류나 꿀을 곁들여요.", "차갑게 바로 즐겨요."], match: ["바나나", "우유"] },
    { id: "tomato-mushroom-saute", name: "토마토 양송이 따뜻한 샐러드", emoji: "🍅", style: "양식", minutes: 12, difficulty: "간단", diet: "다이어트식", ingredients: ["방울토마토", "양송이버섯"], optional: ["올리브유", "마늘", "소금"], steps: ["양송이버섯은 도톰하게 썰고 방울토마토는 반으로 잘라요.", "팬에 올리브유와 마늘을 넣고 향을 내요.", "버섯을 먼저 볶다가 토마토를 넣고 껍질이 살짝 주름질 때까지 익혀요.", "소금과 후추로 간하고 따뜻하게 담아내요."], match: ["방울토마토", "양송이버섯"] },
  ];

  function persist() {
    try {
      localRepository.save(state);
    } catch (error) {
      toast("저장 공간에 여유가 없어 변경사항을 저장하지 못했어요.");
      console.warn("Fridge Keeper could not save local data.", error);
    }
  }

  function showToast(message) {
    const toast = $("#toast");
    toast.textContent = message;
    toast.classList.add("show");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("show"), 2500);
  }

  function expiryInfo(item) {
    const expiry = safeDate(item.expiryDate);
    if (!expiry) return { days: 999999, status: "safe", label: "날짜 확인" };
    const days = Math.round((expiry - today) / 86400000);
    if (days < 0) return { days, status: "expired", label: `${Math.abs(days)}일 지남`, short: "기한 지남" };
    if (days === 0) return { days, status: "urgent", label: "오늘까지", short: "오늘까지" };
    if (days <= 3) return { days, status: "urgent", label: `D-${days}`, short: `${days}일 남음` };
    if (days <= 7) return { days, status: "soon", label: `D-${days}`, short: `${days}일 남음` };
    return { days, status: "safe", label: `${days}일 여유`, short: `${days}일 남음` };
  }

  const sortedIngredients = () => [...state.ingredients].sort((left, right) => expiryInfo(left).days - expiryInfo(right).days);
  const expiringIngredients = () => sortedIngredients().filter((item) => expiryInfo(item).days <= 7);
  const ingredientEmoji = (item) => categoryEmoji[item.category] || "🛒";

  function activeMonth() {
    return $("#ledger-month").value || localDate(today).slice(0, 7);
  }

  function monthSpend(month) {
    return state.ingredients.filter((item) => item.purchaseDate?.startsWith(month)).reduce((sum, item) => sum + (Number(item.price) || 0), 0);
  }

  function monthWaste(month) {
    return state.waste.filter((item) => item.date?.startsWith(month)).reduce((sum, item) => sum + (Number(item.price) || 0), 0);
  }

  function inventorySnapshot() {
    const byName = new Map();
    for (const item of state.ingredients) {
      const key = item.name.trim().toLocaleLowerCase("ko-KR");
      if (!key) continue;
      const current = byName.get(key);
      if (!current || expiryInfo(item).days < expiryInfo(current).days) byName.set(key, item);
    }
    return [...byName.values()];
  }

  function scoreRecipe(recipe, settings, inventory) {
    const matching = recipe.ingredients.filter((name) => inventory.some((item) => item.name.trim().toLocaleLowerCase("ko-KR") === name.toLocaleLowerCase("ko-KR")));
    const missing = recipe.ingredients.filter((name) => !matching.includes(name));
    const itemByName = new Map(inventory.map((item) => [item.name.trim().toLocaleLowerCase("ko-KR"), item]));
    const urgentItems = matching
      .map((name) => itemByName.get(name.toLocaleLowerCase("ko-KR")))
      .filter((item) => item && expiryInfo(item).days >= 0 && expiryInfo(item).days <= 7)
      .sort((left, right) => expiryInfo(left).days - expiryInfo(right).days);
    const directMatch = matching.length / Math.max(recipe.ingredients.length, 1);
    const urgentCoverage = urgentItems.length / Math.max(inventory.filter((item) => expiryInfo(item).days >= 0 && expiryInfo(item).days <= 7).length, 1);
    const expiredMatches = matching.filter((name) => {
      const item = itemByName.get(name.toLocaleLowerCase("ko-KR"));
      return item && expiryInfo(item).days < 0;
    });
    const settingsFit = (settings.style === "자유식" || recipe.style === settings.style ? 0.06 : 0)
      + (recipe.diet === settings.diet ? 0.03 : 0)
      + (settings.difficulty === "일반" || recipe.difficulty === "간단" ? 0.02 : 0)
      + (recipe.minutes <= Number(settings.time) ? 0.02 : 0);
    const feasible = matching.length === recipe.ingredients.length && expiredMatches.length === 0 && recipe.minutes <= Number(settings.time);
    const score = expiredMatches.length ? -1 : urgentCoverage * 55 + directMatch * 30 - missing.length * 8 + settingsFit * 100;
    return {
      recipe,
      matching,
      missing,
      optionalMissing: recipe.optional.filter((name) => !inventory.some((item) => item.name.trim().toLocaleLowerCase("ko-KR") === name.toLocaleLowerCase("ko-KR"))),
      urgentItems,
      expiredMatches,
      feasible,
      score,
    };
  }

  function getRecommendations() {
    const inventory = inventorySnapshot();
    const settings = state.settings;
    const scored = catalog.map((recipe) => scoreRecipe(recipe, settings, inventory));
    const feasible = scored.filter((item) => item.feasible && (settings.style === "자유식" || item.recipe.style === settings.style));
    const usable = feasible.length ? feasible : scored.filter((item) => item.matching.length > 0 && item.expiredMatches.length === 0);
    const ordered = usable.sort((left, right) => right.score - left.score || left.recipe.minutes - right.recipe.minutes);
    if (!ordered.length) return [];
    const best = ordered[0];
    if (!best.urgentItems.length) return ordered.slice(0, 3);
    const covers = new Set(best.urgentItems.map((item) => item.name.toLocaleLowerCase("ko-KR")));
    const essential = ordered.filter((item) => item.urgentItems.some((ingredient) => covers.has(ingredient.name.toLocaleLowerCase("ko-KR"))));
    const results = [];
    for (const candidate of [...essential, ...ordered]) {
      if (!results.some((item) => item.recipe.id === candidate.recipe.id)) results.push(candidate);
      if (results.length === 3) break;
    }
    return results;
  }

  function reasonForRecipe(result) {
    if (result.urgentItems.length) {
      const earliest = result.urgentItems[0];
      const info = expiryInfo(earliest);
      const label = info.days === 0 ? "오늘까지" : `소비기한 ${info.days}일 전`;
      return `${earliest.name}이(가) ${label}라 먼저 활용해요. 보유 재료 ${result.matching.length}가지를 쓰고 추가 재료를 최소화했어요.`;
    }
    if (result.matching.length) return `냉장고 재료 ${result.matching.length}가지를 활용해요${result.missing.length ? ` · 추가 재료 ${result.missing.length}가지` : " · 추가 장보기 없이 만들 수 있어요"}.`;
    return "등록한 재료가 메뉴 후보에 없어 재료를 더 등록하면 추천이 달라져요.";
  }

  function recipeImage(recipe, index, detail = false) {
    const image = recipe.imageUrl
      ? `<img src="${escapeHtml(recipe.imageUrl)}" alt="${escapeHtml(recipe.name)}" loading="lazy" referrerpolicy="no-referrer">`
      : `<span class="recipe-illustration" role="img" aria-label="${escapeHtml(recipe.name)}">${recipe.emoji}</span>`;
    return `<div class="recipe-visual ${detail ? "recipe-detail-visual" : `toned-${index % 3}`}" style="--recipe-tint:${recipe.tint}">${image}${detail ? "" : `<span class="recipe-time">◷ ${recipe.minutes}분</span>`}</div>`;
  }

  function renderRecipeCard(result, index) {
    const { recipe, matching, missing, urgentItems, feasible } = result;
    const tags = [
      ...matching.map((name) => `<span class="ingredient-tag ${urgentItems.some((item) => item.name === name) ? "urgent-ingredient" : ""}">${escapeHtml(name)}${urgentItems.some((item) => item.name === name) ? " · 임박" : ""}</span>`),
      ...missing.slice(0, 3).map((name) => `<span class="ingredient-tag missing">+ ${escapeHtml(name)}</span>`),
    ].join("");
    return `<article class="recipe-card"><div class="recipe-image-wrap">${recipeImage(recipe, index)}${feasible ? `<span class="recipe-fit-badge">보유 재료로 가능</span>` : ""}</div><div class="recipe-content"><div class="recipe-overline">${urgentItems.length ? `<span class="recipe-urgent-label">소비기한 우선</span>` : `<span>${escapeHtml(recipe.style)} · ${recipe.difficulty === "간단" ? "간단" : "보통"}</span>`}</div><h3>${escapeHtml(recipe.name)}</h3><p class="recipe-reason">${escapeHtml(reasonForRecipe(result))}</p><div class="recipe-ingredient-breakdown"><div><span>활용 재료</span><b>${matching.length ? matching.map(escapeHtml).join(" · ") : "보유 재료 없음"}</b></div><div><span>추가로 필요한 재료</span><b>${missing.length ? missing.map(escapeHtml).join(" · ") : "없음"}</b></div>${result.optionalMissing?.length ? `<div><span>있으면 좋아요</span><b>${result.optionalMissing.map(escapeHtml).join(" · ")}</b></div>` : ""}</div><div class="ingredient-tags">${tags}</div><div class="recipe-card-footer"><span>◷ ${recipe.minutes}분 · ${recipe.difficulty === "간단" ? "간단해요" : "보통 난이도"}</span><button data-recipe="${recipe.id}">조리 순서 보기 →</button></div></div></article>`;
  }

  function renderRecipes() {
    const results = getRecommendations();
    const markup = results.map(renderRecipeCard).join("");
    const empty = state.ingredients.length === 0;
    const message = empty
      ? `<div class="recipe-empty-state"><span>🥬</span><b>냉장고 재료부터 등록해 주세요</b><small>재료와 소비기한을 추가하면 활용 가능한 메뉴를 골라드려요.</small><button class="primary-button small" data-action="add-ingredient">식재료 등록</button></div>`
      : `<div class="recipe-empty-state"><span>🍽️</span><b>현재 재료와 조건에 맞는 메뉴를 찾지 못했어요</b><small>요리 조건을 바꾸거나 새로운 메뉴를 더 등록해 주세요.</small></div>`;
    $("#home-recipes").innerHTML = results.length ? markup : message;
    $("#all-recipes").innerHTML = results.length ? markup : message;
    $("#recipe-result-count").textContent = `현재 재료로 추천 ${results.length}개`;
    $("#recommendation-basis").textContent = `냉장고 ${state.ingredients.length}종 · 소비기한 임박 재료 ${inventorySnapshot().filter((item) => expiryInfo(item).days >= 0 && expiryInfo(item).days <= 7).length}종 분석`;
  }

  async function requestAiOrder() {
    const status = $("#ai-status-text");
    const button = $("#generate-recipes");
    const candidates = getRecommendations();
    if (!candidates.length) {
      renderRecipes();
      showToast("먼저 냉장고에 식재료를 등록해 주세요.");
      return;
    }
    status.textContent = "보유 재료와 소비기한을 분석 중";
    button.disabled = true;
    try {
      const response = await fetch("/api/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ingredients: inventorySnapshot().map((item) => ({ name: item.name, category: item.category, quantity: item.quantity, expiry: item.expiryDate, daysUntilExpiry: expiryInfo(item).days })),
          settings: state.settings,
          candidates: candidates.map(({ recipe, matching, missing, urgentItems, feasible, score }) => ({ id: recipe.id, name: recipe.name, ingredients: recipe.ingredients, available: matching, missing, expiringIngredients: urgentItems.map((item) => item.name), feasible, score, minutes: recipe.minutes, style: recipe.style, difficulty: recipe.difficulty })),
        }),
      });
      if (!response.ok) throw new Error("AI endpoint unavailable");
      const result = await response.json();
      const allowed = new Set(candidates.map(({ recipe }) => recipe.id));
      const ordered = Array.isArray(result.recipeIds) ? [...new Set(result.recipeIds.filter((id) => allowed.has(id)))] : [];
      if (!ordered.length) throw new Error("No valid AI recipe order returned");
      const byId = new Map(candidates.map((item) => [item.recipe.id, item]));
      const ranked = [...ordered.map((id) => byId.get(id)), ...candidates.filter((item) => !ordered.includes(item.recipe.id))];
      const html = ranked.map(renderRecipeCard).join("");
      $("#home-recipes").innerHTML = html;
      $("#all-recipes").innerHTML = html;
      status.textContent = "AI 맞춤 추천";
      showToast("소비기한과 보유 재료를 반영해 추천 순서를 정했어요.");
    } catch {
      status.textContent = "테스트 모드 · 기본 추천";
      renderRecipes();
      showToast("AI 연결이 없어 샘플 레시피로 추천했어요.");
    } finally {
      button.disabled = false;
    }
  }

  function renderExpiryRow(item) {
    const info = expiryInfo(item);
    return `<div class="expiring-row"><span class="food-emoji">${ingredientEmoji(item)}</span><div><span class="food-name">${escapeHtml(item.name)}</span><span class="food-meta">${escapeHtml(item.quantity)} · ${escapeHtml(item.storage)}</span></div><span class="expiry-date">${dateLabel(item.expiryDate)}</span><span class="expiry-pill ${info.status}">${info.label}</span></div>`;
  }

  function renderIngredientCard(item) {
    const info = expiryInfo(item);
    const price = Number(item.price) > 0 ? won(item.price) : "가격 미등록";
    return `<article class="ingredient-card"><div class="ingredient-card-top"><span class="food-emoji">${ingredientEmoji(item)}</span><div class="ingredient-main"><h3>${escapeHtml(item.name)}</h3><span>${escapeHtml(item.category)} · ${escapeHtml(item.quantity)}</span></div><div class="ingredient-actions"><button data-edit="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.name)} 수정">수정</button><button data-waste="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.name)} 폐기 기록">폐기</button></div></div><div class="ingredient-card-details"><div><span>구매일</span><b>${dateLabel(item.purchaseDate)}</b></div><div><span>구매 가격</span><b>${price}</b></div></div><div class="ingredient-expiry-row"><span class="expiry-pill ${info.status}">${info.label}</span><span class="ingredient-storage">보관 · ${escapeHtml(item.storage)}</span></div></article>`;
  }

  function renderFridge() {
    const list = sortedIngredients();
    const query = $("#ingredient-search").value.trim().toLocaleLowerCase("ko-KR");
    const filtered = list.filter((item) => {
      const info = expiryInfo(item);
      const matchesFilter = activeFilter === "all"
        || (activeFilter === "expired" && info.status === "expired")
        || (activeFilter === "urgent" && info.days >= 0 && info.days <= 3)
        || (activeFilter === "soon" && info.days >= 0 && info.days <= 7)
        || (activeFilter === "safe" && info.days > 7);
      return matchesFilter && `${item.name} ${item.category}`.toLocaleLowerCase("ko-KR").includes(query);
    });
    $("#ingredient-grid").innerHTML = filtered.map(renderIngredientCard).join("");
    $("#ingredient-grid").classList.toggle("hidden", filtered.length === 0);
    $("#fridge-empty").classList.toggle("hidden", filtered.length !== 0 || list.length === 0);
    if (list.length === 0) {
      $("#fridge-empty").classList.remove("hidden");
      $("#fridge-empty h3").textContent = "냉장고가 조금 비어 있어요";
      $("#fridge-empty p").textContent = "식재료를 등록하면 소비기한과 레시피를 똑똑하게 관리해 드릴게요.";
      $("#fridge-empty .primary-button").classList.remove("hidden");
    } else if (filtered.length === 0) {
      $("#fridge-empty").classList.remove("hidden");
      $("#fridge-empty h3").textContent = "조건에 맞는 재료가 없어요";
      $("#fridge-empty p").textContent = "검색어나 필터를 바꾸어 다시 확인해 보세요.";
      $("#fridge-empty .primary-button").classList.add("hidden");
    } else {
      $("#fridge-empty .primary-button").classList.remove("hidden");
    }
    $("#filter-all-count").textContent = list.length;
  }

  function updateDashboard() {
    const ingredients = state.ingredients;
    const upcoming = sortedIngredients().filter((item) => expiryInfo(item).days >= 0 && expiryInfo(item).days <= 7);
    const urgent = [...sortedIngredients().filter((item) => expiryInfo(item).days < 0), ...upcoming];
    const top = urgent[0];
    $("#welcome-count").textContent = `${ingredients.length}개`;
    $("#metric-total").textContent = ingredients.length;
    $("#metric-expiring").textContent = urgent.length;
    $("#metric-priority").textContent = top ? top.name : "없어요";
    $("#priority-hint").textContent = top ? `${expiryInfo(top).label} · ${top.quantity}` : "기한 임박 재료가 없어요";
    $("#expiring-heading-count").textContent = urgent.length;
    const display = urgent.slice(0, 4);
    $("#expiring-list").innerHTML = display.length ? display.map(renderExpiryRow).join("") : `<div class="empty-inline">소비기한이 임박한 식재료가 없어요. 여유 있게 즐겨요!</div>`;
    $("#nav-count").textContent = ingredients.length;
    const month = localDate(today).slice(0, 7);
    const spent = monthSpend(month);
    const waste = monthWaste(month);
    $("#home-spend").textContent = won(spent);
    $("#home-wasted").textContent = won(waste);
    $("#waste-score").textContent = waste ? state.waste.filter((item) => item.date?.startsWith(month)).length : "0";
    $("#score-title").textContent = waste ? "폐기 기록을 확인했어요" : "기록이 쌓이면 보여드릴게요";
    $("#score-description").textContent = waste ? "폐기 이유와 금액을 가계부에서 확인해요." : "폐기한 식재료가 있으면 기록해 보세요.";
  }

  function renderShopping() {
    const list = $("#shopping-list");
    list.innerHTML = state.shopping.map((item) => {
      const isOwned = state.ingredients.some((ingredient) => ingredient.name.trim().toLocaleLowerCase("ko-KR") === item.name.trim().toLocaleLowerCase("ko-KR"));
      return `<div class="shopping-item ${item.done ? "done" : ""}"><input class="shopping-check" type="checkbox" data-shopping-check="${escapeHtml(item.id)}" ${item.done ? "checked" : ""} aria-label="${escapeHtml(item.name)} 구매 완료"><span class="shopping-item-name">${escapeHtml(item.name)}</span>${isOwned ? `<span class="shopping-have">보유 중</span>` : ""}<button class="shopping-delete" data-shopping-delete="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.name)} 삭제">×</button></div>`;
    }).join("");
    $("#shopping-empty").classList.toggle("hidden", state.shopping.length > 0);
    $("#shopping-count").innerHTML = `${state.shopping.filter((item) => !item.done).length}<small>개 남음</small>`;
  }

  function renderPurchases() {
    const month = activeMonth();
    const purchases = state.ingredients.filter((item) => item.purchaseDate?.startsWith(month) && Number(item.price) > 0).sort((left, right) => right.purchaseDate.localeCompare(left.purchaseDate));
    $("#purchase-list").innerHTML = purchases.map((item) => `<div class="purchase-row"><span class="food-emoji">${ingredientEmoji(item)}</span><div><b>${escapeHtml(item.name)}</b><small>${dateLabel(item.purchaseDate)} · ${escapeHtml(item.category)}</small></div><span class="expiry-pill ${expiryInfo(item).status}">${expiryInfo(item).label}</span><strong>${won(item.price)}</strong></div>`).join("");
    $("#purchase-empty").classList.toggle("hidden", purchases.length > 0);
    $("#history-count").textContent = `${purchases.length}건`;
  }

  function renderChart() {
    const selectedMonth = activeMonth();
    const [year, month] = selectedMonth.split("-").map(Number);
    const months = Array.from({ length: 6 }, (_, index) => {
      const date = new Date(year, month - 6 + index, 1);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    });
    const amounts = months.map(monthName => monthSpend(monthName));
    const max = Math.max(...amounts, 1);
    $("#spending-chart").innerHTML = months.map((monthName, index) => {
      const value = amounts[index];
      const height = value ? Math.max(4, value / max * 100) : 3;
      return `<div class="month-bar ${monthName === selectedMonth ? "current" : ""}" title="${monthName}: ${won(value)}"><div class="month-bar-track"><div class="month-bar-fill" style="height:${height}%"></div></div><label>${Number(monthName.slice(5))}월</label></div>`;
    }).join("");
    $("#chart-total").textContent = won(monthSpend(selectedMonth));
  }

  function renderLedger() {
    const month = activeMonth();
    $("#ledger-spend").textContent = won(monthSpend(month));
    $("#ledger-stock-count").innerHTML = `${state.ingredients.length}<small>가지</small>`;
    $("#ledger-waste").textContent = won(monthWaste(month));
    renderShopping();
    renderPurchases();
    renderChart();
  }

  function renderAll() {
    updateDashboard();
    renderFridge();
    renderRecipes();
    renderLedger();
  }

  function navigate(page) {
    const target = $(`#page-${page}`);
    if (!target) return;
    activePage = page;
    $$(".page").forEach((element) => element.classList.toggle("active", element === target));
    $$("[data-page]").forEach((button) => button.classList.toggle("active", button.dataset.page === page));
    const titles = { home: "오늘의 홈", fridge: "내 냉장고", recipes: "AI 레시피", ledger: "냉장고 가계부" };
    $("#page-breadcrumb").textContent = titles[page];
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (page === "ledger") renderLedger();
  }

  function openIngredientModal(item = null) {
    const form = $("#ingredient-form");
    form.reset();
    $("#ingredient-id").value = item?.id || "";
    $("#ingredient-modal-title").textContent = item ? "식재료 수정" : "식재료 등록";
    $("#ingredient-modal-kicker").textContent = item ? "EDIT INGREDIENT" : "ADD INGREDIENT";
    $("#ingredient-name").value = item?.name || "";
    $("#ingredient-category").value = item?.category || "채소";
    $("#ingredient-quantity").value = item?.quantity || "";
    $("#ingredient-purchase").value = item?.purchaseDate || localDate(today);
    $("#ingredient-expiry").value = item?.expiryDate || "";
    $("#ingredient-storage").value = item?.storage || "냉장";
    $("#ingredient-price").value = item?.price ?? "";
    $("#ingredient-modal").showModal();
  }

  function openRecipe(recipeId) {
    const result = getRecommendations().find((entry) => entry.recipe.id === recipeId);
    if (!result) return;
    const { recipe, matching, urgentItems, missing } = result;
    const detail = $("#recipe-detail");
    const uniqueMissing = [...new Set(missing)];
    detail.innerHTML = `${recipeImage(recipe, 0, true)}<div class="recipe-detail-body"><div class="eyebrow">YOUR FRIDGE RECIPE</div><h2>${escapeHtml(recipe.name)}</h2><p>${escapeHtml(reasonForRecipe(result))}</p><div class="recipe-detail-meta"><span>◷ ${recipe.minutes}분</span><span>✳ ${recipe.difficulty === "간단" ? "간단해요" : "보통 난이도"}</span><span>${escapeHtml(recipe.style)}</span></div><section class="recipe-detail-section"><h3>냉장고에서 활용해요</h3><ul>${matching.length ? matching.map((name) => `<li>${escapeHtml(name)}${urgentItems.some((item) => item.name === name) ? " · 소비기한 임박" : ""}</li>`).join("") : "<li>보유 중인 필수 재료가 없어요.</li>"}</ul></section>${uniqueMissing.length ? `<section class="recipe-detail-section"><h3>추가로 필요한 재료</h3><ul>${uniqueMissing.map((name) => `<li>${escapeHtml(name)}</li>`).join("")}</ul><button class="primary-button small recipe-add-shopping" data-add-missing="${escapeHtml(recipe.id)}">부족한 재료 장보기 목록에 추가</button></section>` : "<section class=\"recipe-detail-section\"><h3>추가 구매</h3><p>필수 재료는 모두 보유 중이에요. 기본 양념은 취향에 맞게 사용하세요.</p></section>"}${result.optionalMissing?.length ? `<section class="recipe-detail-section"><h3>있으면 좋은 재료</h3><ul>${result.optionalMissing.map((name) => `<li>${escapeHtml(name)}</li>`).join("")}</ul><button class="secondary-button small recipe-add-shopping" data-add-optional="${escapeHtml(recipe.id)}">선택 재료 장보기 목록에 추가</button></section>` : ""}<section class="recipe-detail-section"><h3>만드는 순서</h3><ol>${recipe.steps.map(step => `<li>${escapeHtml(step)}</li>`).join("")}</ol></section><p class="ledger-footnote">조리 전 식재료 상태를 확인하고 충분히 익혀 드세요. 조리 순서는 취향에 따라 조절할 수 있어요.</p></div>`;
    $("#recipe-modal").showModal();
  }

  function addShoppingItem(name, force = false) {
    const normalized = name.trim();
    if (!normalized) return false;
    const owned = state.ingredients.some((item) => item.name.trim().toLocaleLowerCase("ko-KR") === normalized.toLocaleLowerCase("ko-KR"));
    if (owned && !force) {
      $("#shopping-modal-input").value = normalized;
      $("#shopping-duplicate-hint").classList.remove("hidden");
      $("#shopping-modal").showModal();
      return false;
    }
    const exists = state.shopping.some((item) => item.name.trim().toLocaleLowerCase("ko-KR") === normalized.toLocaleLowerCase("ko-KR") && !item.done);
    if (exists) {
      showToast("이미 장보기 목록에 있어요.");
      return false;
    }
    state.shopping.unshift({ id: makeId(), name: normalized, done: false, createdAt: localDate(today) });
    persist();
    renderShopping();
    if (activePage === "ledger") renderLedger();
    showToast(`${normalized}을(를) 장보기 목록에 담았어요.`);
    return true;
  }

  function openWasteModal(id) {
    const item = state.ingredients.find((entry) => entry.id === id);
    if (!item) return;
    $("#waste-id").value = id;
    $("#waste-confirm-copy").innerHTML = `<b>${escapeHtml(item.name)}</b>을(를) 냉장고에서 삭제하고 폐기 기록에 남길까요?${Number(item.price) > 0 ? ` 구매 가격 ${won(item.price)}이 폐기 금액에 반영돼요.` : " 구매 가격을 등록하지 않아 금액은 0원으로 기록돼요."}`;
    $("#waste-modal").showModal();
  }

  function downloadData() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `fridge-keeper-${localDate(today)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    showToast("식재료 데이터를 파일로 저장했어요.");
  }

  function bindEvents() {
    document.addEventListener("click", (event) => {
      const pageButton = event.target.closest("[data-page]");
      if (pageButton) { navigate(pageButton.dataset.page); }
      const closeButton = event.target.closest("[data-close]");
      if (closeButton) { $(`#${closeButton.dataset.close}`).close(); return; }
      const action = event.target.closest("[data-action]")?.dataset.action;
      if (action === "add-ingredient") openIngredientModal();
      if (action === "profile") $("#profile-modal").showModal();
      if (action === "open-shopping") { navigate("ledger"); $("#shopping-modal").showModal(); $("#shopping-duplicate-hint").classList.add("hidden"); }
      const edit = event.target.closest("[data-edit]");
      if (edit) openIngredientModal(state.ingredients.find((item) => item.id === edit.dataset.edit));
      const waste = event.target.closest("[data-waste]");
      if (waste) openWasteModal(waste.dataset.waste);
      const recipe = event.target.closest("[data-recipe]");
      if (recipe) openRecipe(recipe.dataset.recipe);
      const missing = event.target.closest("[data-add-missing]");
      if (missing) {
        const recipeData = catalog.find((item) => item.id === missing.dataset.addMissing);
        const result = getRecommendations().find((item) => item.recipe.id === recipeData?.id);
        (result?.missing || []).forEach((name) => addShoppingItem(name));
        if (!$("#shopping-modal").open) $("#recipe-modal").close();
      }
      const addOptional = event.target.closest("[data-add-optional]");
      if (addOptional) {
        const recipeData = catalog.find((item) => item.id === addOptional.dataset.addOptional);
        const result = getRecommendations().find((item) => item.recipe.id === recipeData?.id);
        (result?.optionalMissing || []).forEach((name) => addShoppingItem(name));
        if (!$("#shopping-modal").open) $("#recipe-modal").close();
      }
      const deleteShopping = event.target.closest("[data-shopping-delete]");
      if (deleteShopping) {
        state.shopping = state.shopping.filter((item) => item.id !== deleteShopping.dataset.shoppingDelete);
        persist(); renderShopping(); renderLedger(); showToast("장보기 목록에서 삭제했어요.");
      }
    });

    $("#add-ingredient-button").addEventListener("click", () => openIngredientModal());
    $("#ingredient-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const id = $("#ingredient-id").value;
      const existing = state.ingredients.find((item) => item.id === id);
      const purchaseDate = $("#ingredient-purchase").value;
      const expiryDate = $("#ingredient-expiry").value;
      if (!safeDate(purchaseDate) || !safeDate(expiryDate)) { showToast("구매일과 소비기한을 확인해 주세요."); return; }
      const item = {
        id: id || makeId(),
        name: $("#ingredient-name").value.trim(),
        category: $("#ingredient-category").value,
        quantity: $("#ingredient-quantity").value.trim(),
        purchaseDate,
        expiryDate,
        storage: $("#ingredient-storage").value,
        price: Math.max(0, Number($("#ingredient-price").value) || 0),
        sample: existing?.sample || false,
      };
      if (item.expiryDate < item.purchaseDate) { showToast("소비기한은 구매일보다 빠를 수 없어요."); return; }
      if (existing) state.ingredients = state.ingredients.map((entry) => entry.id === id ? item : entry);
      else state.ingredients.push(item);
      persist(); $("#ingredient-modal").close(); renderAll();
      showToast(existing ? "식재료 정보를 수정했어요." : "냉장고에 식재료를 추가했어요.");
    });

    $("#waste-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const id = $("#waste-id").value;
      const item = state.ingredients.find((entry) => entry.id === id);
      if (!item) return;
      state.waste.unshift({ id: makeId(), ingredientId: item.id, name: item.name, category: item.category, price: Number(item.price) || 0, date: localDate(today), reason: $("#waste-reason").value });
      state.ingredients = state.ingredients.filter((entry) => entry.id !== id);
      persist(); $("#waste-modal").close(); renderAll();
      showToast(`${item.name} 폐기 내역을 가계부에 기록했어요.`);
    });

    $("#fridge-filters").addEventListener("click", (event) => {
      const filter = event.target.closest("[data-filter]");
      if (!filter) return;
      activeFilter = filter.dataset.filter;
      $$(".filter-tab").forEach((button) => button.classList.toggle("active", button === filter));
      renderFridge();
    });
    $("#ingredient-search").addEventListener("input", renderFridge);

    $(".setting-groups").addEventListener("click", (event) => {
      const choice = event.target.closest("[data-value]");
      if (!choice) return;
      const group = choice.closest("[data-setting]");
      state.settings[group.dataset.setting] = choice.dataset.value;
      $$(".choice", group).forEach((button) => button.classList.toggle("active", button === choice));
      persist();
    });
    $("#generate-recipes").addEventListener("click", requestAiOrder);

    $("#shopping-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const input = $("#shopping-input");
      if (addShoppingItem(input.value)) input.value = "";
    });
    $("#shopping-list").addEventListener("change", (event) => {
      const checkbox = event.target.closest("[data-shopping-check]");
      if (!checkbox) return;
      const item = state.shopping.find((entry) => entry.id === checkbox.dataset.shoppingCheck);
      if (!item) return;
      item.done = checkbox.checked;
      persist(); renderShopping();
    });
    $("#add-shopping-button").addEventListener("click", () => {
      $("#shopping-modal-input").value = "";
      $("#shopping-duplicate-hint").classList.add("hidden");
      $("#shopping-modal").showModal();
    });
    $("#shopping-modal-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const name = $("#shopping-modal-input").value;
      const owned = state.ingredients.some((item) => item.name.trim().toLocaleLowerCase("ko-KR") === name.trim().toLocaleLowerCase("ko-KR"));
      if (addShoppingItem(name, owned)) $("#shopping-modal").close();
    });

    $("#ledger-month").value = localDate(today).slice(0, 7);
    $("#ledger-month").addEventListener("change", renderLedger);
    $("#export-data").addEventListener("click", downloadData);
    $("#reset-sample-data").addEventListener("click", () => {
      if (!window.confirm("현재 식재료와 장보기·폐기 기록을 샘플 데이터로 바꿀까요?")) return;
      Object.assign(state, defaultState());
      persist(); $("#profile-modal").close(); renderAll(); showToast("샘플 데이터로 돌아왔어요.");
    });
    $("#notification-button").addEventListener("click", () => {
      const count = expiringIngredients().length;
      showToast(count ? `먼저 먹으면 좋은 재료가 ${count}가지 있어요.` : "소비기한이 임박한 재료가 없어요.");
    });
    for (const dialog of $$("dialog")) {
      dialog.addEventListener("click", (event) => {
        if (event.target === dialog) dialog.close();
      });
    }
  }

  function boot() {
    const weekdays = ["일", "월", "화", "수", "목", "금", "토"];
    $("#today-label").textContent = `${today.getFullYear()}. ${today.getMonth() + 1}. ${today.getDate()} (${weekdays[today.getDay()]})`;
    bindEvents();
    renderAll();
  }

  boot();
})();
