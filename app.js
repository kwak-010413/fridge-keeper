import { calculateRecommendations, expenseRatioLabel, getUsableInventory, isDuplicateIngredient, isValidDate, migrateState, normalizeIngredientName, rankCatalogRecipes, scoreRecipe as scoreRecipeDomain, sumPurchasesByMonth, sumWasteByMonth, upcomingIngredients } from "./domain.mjs";
import { bindRecipeModeActions } from "./recipe-actions.mjs";

(() => {
  "use strict";
  const domain = { calculateRecommendations, expenseRatioLabel, getUsableInventory, isDuplicateIngredient, isValidDate, migrateState, normalizeIngredientName, rankCatalogRecipes, scoreRecipeDomain, sumPurchasesByMonth, sumWasteByMonth, upcomingIngredients };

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
  const categoryByQuickName = { 두부: "가공식품", 계란: "기타", 양파: "채소", 대파: "채소", 우유: "유제품" };

  function sampleIngredients() {
    return [
      { id: "sample-1", name: "시금치", category: "채소", quantity: "1단", purchaseDate: isoDate(-4), expiryDate: isoDate(1), storage: "냉장", price: 2800, sample: true },
      { id: "sample-2", name: "달걀", category: "기타", quantity: "10개", purchaseDate: isoDate(-8), expiryDate: isoDate(12), storage: "냉장", price: 5200, sample: true },
      { id: "sample-3", name: "양송이버섯", category: "채소", quantity: "1팩", purchaseDate: isoDate(-3), expiryDate: isoDate(2), storage: "냉장", price: 3500, sample: true },
      { id: "sample-4", name: "두부", category: "가공식품", quantity: "1모", purchaseDate: isoDate(-1), expiryDate: isoDate(3), storage: "냉장", price: 1800, sample: true },
      { id: "sample-5", name: "방울토마토", category: "채소", quantity: "1팩", purchaseDate: isoDate(-5), expiryDate: isoDate(4), storage: "냉장", price: 4900, sample: true },
      { id: "sample-6", name: "우유", category: "유제품", quantity: "900ml", purchaseDate: isoDate(-2), expiryDate: isoDate(6), storage: "냉장", price: 3100, sample: true },
      { id: "sample-7", name: "닭가슴살", category: "육류", quantity: "2팩", purchaseDate: isoDate(-10), expiryDate: isoDate(20), storage: "냉동", price: 7900, sample: true },
      { id: "sample-8", name: "양파", category: "채소", quantity: "3개", purchaseDate: isoDate(-6), expiryDate: isoDate(14), storage: "실온", price: 2400, sample: true },
      { id: "sample-9", name: "대파", category: "채소", quantity: "1단", purchaseDate: isoDate(-2), expiryDate: isoDate(5), storage: "냉장", price: 1800, sample: true },
      { id: "sample-10", name: "김치", category: "가공식품", quantity: "1통", purchaseDate: isoDate(-14), expiryDate: isoDate(28), storage: "냉장", price: 8500, sample: true },
    ];
  }

  const defaultState = () => ({ version: 2, ingredients: sampleIngredients(), shopping: [], waste: [], purchases: sampleIngredients().map((item) => ({ id: `purchase-${item.id}`, ingredientId: item.id, name: item.name, category: item.category, quantity: item.quantity, purchaseDate: item.purchaseDate, price: item.price })), settings: { style: "자유식", time: "any", diet: "일반식", difficulty: "간단" } });

  const localRepository = {
    load() {
      try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
        const migrated = domain.migrateState(saved, defaultState().settings);
        if (migrated) {
          return { ...defaultState(), ...migrated };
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
  let recipeMode = "local";
  let displayedRecipes = [];
  let recipeRequestId = 0;
  let toastTimer;
  let ingredientPhoto = null;
  let ingredientPhotoUrl = "";
  let analyzedIngredients = [];
  const catalog = [
      { id: "spinach-egg-bowl", name: "시금치 달걀 덮밥", emoji: "🍳", tint: "#e8f0df", imageUrl: "https://images.unsplash.com/photo-1512621776951-a57141f2eefd?auto=format&fit=crop&w=900&q=80", style: "한식", minutes: 15, difficulty: "간단", diet: "고단백식", ingredients: ["시금치", "달걀"], optional: ["밥", "간장", "참기름"], steps: ["시금치는 깨끗하게 씻어 먹기 좋은 크기로 잘라요.", "팬에 기름을 두르고 시금치를 숨이 살짝 죽을 때까지 볶아요.", "달걀을 풀어 넣고 부드럽게 익힌 뒤 간장으로 간해요.", "따뜻한 밥 위에 올리고 참기름을 둘러 마무리해요."], match: ["시금치", "달걀"] },
      { id: "mushroom-dubu", name: "버섯 두부 볶음", emoji: "🍲", tint: "#e9efe2", imageUrl: "https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=900&q=80", style: "한식", minutes: 20, difficulty: "간단", diet: "다이어트식", ingredients: ["양송이버섯", "두부"], optional: ["대파", "간장", "다진 마늘"], steps: ["양송이버섯은 편으로 썰고 두부는 한입 크기로 잘라 물기를 빼요.", "팬에 두부를 노릇하게 굽고 잠시 덜어 둬요.", "같은 팬에 버섯을 볶다가 두부를 다시 넣어요.", "간장과 다진 마늘을 더해 가볍게 볶아 내요."], match: ["양송이버섯", "두부"] },
      { id: "tomato-egg", name: "방울토마토 달걀 볶음", emoji: "🍅", tint: "#f4e9dc", imageUrl: "https://images.unsplash.com/photo-1525351484163-7529414344d8?auto=format&fit=crop&w=900&q=80", style: "중식", minutes: 12, difficulty: "간단", diet: "일반식", ingredients: ["방울토마토", "달걀"], optional: ["소금", "후추", "식용유"], steps: ["방울토마토는 반으로 자르고 달걀은 소금 한 꼬집을 넣어 풀어요.", "달군 팬에 달걀을 부어 몽글하게 익힌 뒤 잠시 덜어 둬요.", "토마토를 볶아 과즙이 살짝 나오면 달걀을 다시 넣어요.", "후추로 마무리해 따뜻할 때 즐겨요."], match: ["방울토마토", "달걀"] },
      { id: "spinach-mushroom", name: "시금치 버섯 파스타", emoji: "🍝", tint: "#eee9df", imageUrl: "https://images.unsplash.com/photo-1473093295043-cdd812d0e601?auto=format&fit=crop&w=900&q=80", style: "양식", minutes: 25, difficulty: "일반", diet: "일반식", ingredients: ["시금치", "양송이버섯", "파스타면"], optional: ["마늘", "올리브유"], steps: ["파스타면을 포장지 안내 시간보다 1분 짧게 삶아요.", "팬에 올리브유와 마늘을 넣어 향을 내고 버섯을 볶아요.", "시금치와 면, 면수를 조금 넣어 함께 버무려요.", "소금과 후추로 간을 맞춰 완성해요."], match: ["시금치", "양송이버섯", "파스타면"] },
      { id: "chicken-spinach", name: "닭가슴살 시금치 볶음", emoji: "🥗", tint: "#e8eee1", imageUrl: "https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=900&q=80", style: "자유식", minutes: 20, difficulty: "간단", diet: "고단백식", ingredients: ["닭가슴살", "시금치"], optional: ["마늘", "올리브유", "후추"], steps: ["닭가슴살은 한입 크기로 썰고 시금치는 씻어 준비해요.", "팬에 마늘과 닭가슴살을 넣고 속까지 익혀요.", "시금치를 넣고 숨이 살짝 죽을 때까지만 볶아요.", "후추와 소금으로 간을 맞춰 담아내요."], match: ["닭가슴살", "시금치"] },
      { id: "banana-milk", name: "바나나 우유 스무디", emoji: "🥤", tint: "#f3eedf", imageUrl: "https://images.unsplash.com/photo-1553530666-ba11a7da3888?auto=format&fit=crop&w=900&q=80", style: "자유식", minutes: 5, difficulty: "간단", diet: "다이어트식", ingredients: ["바나나", "우유"], optional: ["얼음", "꿀"], steps: ["바나나는 껍질을 벗겨 적당한 크기로 잘라요.", "바나나와 우유, 얼음을 믹서에 넣어요.", "부드러워질 때까지 갈아 바로 마셔요."], match: ["바나나", "우유"] },
    { id: "kimchi-dubu", name: "김치 두부 볶음", emoji: "🥘", style: "한식", minutes: 15, difficulty: "간단", diet: "고단백식", ingredients: ["김치", "두부"], optional: ["대파", "참기름", "깨"], steps: ["두부는 먹기 좋은 크기로 썰어 물기를 빼요.", "팬에 김치를 넣고 중불에서 충분히 볶아요.", "두부를 넣고 부서지지 않게 살살 섞어 익혀요.", "참기름과 깨를 더해 마무리해요."], match: ["김치", "두부"] },
    { id: "tomato-spinach", name: "토마토 시금치 샐러드", emoji: "🥗", style: "양식", minutes: 10, difficulty: "간단", diet: "다이어트식", ingredients: ["방울토마토", "시금치"], optional: ["올리브유", "레몬즙", "소금"], steps: ["시금치는 찬물에 씻어 물기를 빼고 먹기 좋게 잘라요.", "방울토마토는 반으로 썰어요.", "올리브유와 레몬즙, 소금을 섞어 드레싱을 만들어요.", "채소와 드레싱을 가볍게 버무려 담아요."], match: ["방울토마토", "시금치"] },
    { id: "mushroom-omelet", name: "양송이 달걀 오믈렛", emoji: "🍳", style: "양식", minutes: 15, difficulty: "간단", diet: "고단백식", ingredients: ["양송이버섯", "달걀"], optional: ["우유", "소금", "후추"], steps: ["양송이버섯은 얇게 썰고 달걀은 소금과 함께 풀어요.", "팬에 버섯을 부드러워질 때까지 볶아요.", "달걀물을 붓고 약불에서 천천히 익혀요.", "반으로 접어 접시에 담고 후추를 뿌려요."], match: ["양송이버섯", "달걀"] },
    { id: "egg-rice", name: "초간단 달걀 간장밥", emoji: "🍚", style: "한식", minutes: 8, difficulty: "간단", diet: "일반식", ingredients: ["달걀"], optional: ["밥", "간장", "참기름"], steps: ["따뜻한 밥을 그릇에 담아요.", "달걀을 프라이하거나 부드럽게 스크램블해요.", "밥 위에 달걀을 올리고 간장과 참기름을 더해요.", "잘 섞어 따뜻할 때 먹어요."], match: ["달걀"] },
    { id: "spinach-dubu-soup", name: "시금치 두부 맑은국", emoji: "🍲", style: "한식", minutes: 18, difficulty: "간단", diet: "다이어트식", ingredients: ["시금치", "두부"], optional: ["대파", "국간장", "마늘"], steps: ["시금치를 씻어 먹기 좋게 자르고 두부는 깍둑썰기해요.", "냄비에 물과 다시마 육수를 끓이고 국간장으로 간해요.", "두부를 넣고 3분 끓인 뒤 시금치를 넣어요.", "시금치가 부드러워지면 대파를 넣고 불을 꺼요."], match: ["시금치", "두부"] },
    { id: "spinach-tomato-omelet", name: "시금치 토마토 오믈렛", emoji: "🍳", style: "양식", minutes: 15, difficulty: "간단", diet: "고단백식", ingredients: ["시금치", "방울토마토", "달걀"], optional: ["우유", "소금", "후추"], steps: ["시금치는 씻어 자르고 방울토마토는 반으로 잘라요.", "달걀에 우유와 소금을 넣어 풀어요.", "팬에서 시금치와 토마토를 가볍게 볶고 달걀물을 부어요.", "약불에서 뚜껑을 덮어 익힌 뒤 반으로 접어요."], match: ["시금치", "방울토마토", "달걀"] },
      { id: "banana-yogurt-bowl", name: "바나나 요거트 볼", emoji: "🥣", style: "자유식", minutes: 5, difficulty: "간단", diet: "다이어트식", ingredients: ["바나나", "플레인 요거트"], optional: ["견과류", "꿀"], steps: ["바나나를 먹기 좋은 크기로 썰어요.", "그릇에 플레인 요거트를 담아요.", "바나나를 올리고 견과류나 꿀을 곁들여요.", "차갑게 바로 즐겨요."], match: ["바나나", "플레인 요거트"] },
    { id: "tomato-mushroom-saute", name: "토마토 양송이 따뜻한 샐러드", emoji: "🍅", style: "양식", minutes: 12, difficulty: "간단", diet: "다이어트식", ingredients: ["방울토마토", "양송이버섯"], optional: ["올리브유", "마늘", "소금"], steps: ["양송이버섯은 도톰하게 썰고 방울토마토는 반으로 잘라요.", "팬에 올리브유와 마늘을 넣고 향을 내요.", "버섯을 먼저 볶다가 토마토를 넣고 껍질이 살짝 주름질 때까지 익혀요.", "소금과 후추로 간하고 따뜻하게 담아내요."], match: ["방울토마토", "양송이버섯"] },
      { id: "dubu-scallion-bowl", name: "대파 두부 간장 덮밥", emoji: "🍚", style: "한식", minutes: 15, difficulty: "간단", diet: "일반식", ingredients: ["두부", "대파"], optional: ["밥", "간장", "참기름"], steps: ["두부는 물기를 빼고 한입 크기로 썰어요.", "대파를 송송 썰어 기름에 볶아 향을 내요.", "두부를 넣고 간장으로 간해 노릇하게 익혀요.", "밥 위에 올리고 참기름을 둘러 마무리해요."], match: ["두부", "대파"] },
      { id: "onion-egg-stir-fry", name: "양파 달걀 볶음", emoji: "🍳", style: "중식", minutes: 12, difficulty: "간단", diet: "고단백식", ingredients: ["양파", "달걀"], optional: ["간장", "후추", "식용유"], steps: ["양파를 얇게 썰고 달걀을 풀어요.", "팬에 양파를 넣고 투명해질 때까지 볶아요.", "달걀물을 부어 부드럽게 익히며 섞어요.", "간장과 후추로 간을 맞춰 담아요."], match: ["양파", "달걀"] },
      { id: "kimchi-fried-rice", name: "김치볶음밥", emoji: "🍚", style: "한식", minutes: 15, difficulty: "간단", diet: "일반식", ingredients: ["김치", "밥"], optional: ["달걀", "대파", "참기름"], steps: ["김치와 대파를 잘게 썰어요.", "팬에 김치를 볶다가 밥을 넣고 고루 섞어요.", "간장으로 간을 맞추고 참기름을 둘러요.", "원하면 달걀 프라이를 올려 완성해요."], match: ["김치", "밥"] },
      { id: "tofu-kimchi-stew", name: "두부 김치찌개", emoji: "🍲", style: "한식", minutes: 25, difficulty: "간단", diet: "일반식", ingredients: ["김치", "두부", "양파"], optional: ["대파", "고춧가루", "멸치육수"], steps: ["김치와 양파를 먹기 좋게 썰어요.", "냄비에서 김치와 양파를 볶다가 물이나 육수를 부어요.", "끓으면 두부를 넣고 10분간 더 끓여요.", "대파를 올려 마무리해요."], match: ["김치", "두부", "양파"] },
      { id: "scallion-egg-roll", name: "대파 달걀말이", emoji: "🍳", style: "한식", minutes: 12, difficulty: "간단", diet: "고단백식", ingredients: ["달걀", "대파"], optional: ["소금", "당근", "식용유"], steps: ["대파를 잘게 썰고 달걀에 소금을 넣어 풀어요.", "달걀물에 대파를 섞어요.", "약불 팬에 얇게 붓고 반쯤 익으면 돌돌 말아요.", "먹기 좋은 크기로 썰어 담아요."], match: ["달걀", "대파"] },
      { id: "spinach-doenjang-soup", name: "시금치 된장국", emoji: "🥣", style: "한식", minutes: 20, difficulty: "간단", diet: "일반식", ingredients: ["시금치"], optional: ["된장", "두부", "대파"], steps: ["시금치를 씻어 먹기 좋게 잘라요.", "냄비에 물을 끓이고 된장을 풀어요.", "시금치를 넣고 부드러워질 때까지 끓여요.", "두부나 대파가 있으면 더해 한소끔 끓여요."], match: ["시금치"] },
      { id: "mushroom-rice-bowl", name: "버섯 간장 덮밥", emoji: "🍚", style: "한식", minutes: 18, difficulty: "간단", diet: "일반식", ingredients: ["양송이버섯", "밥"], optional: ["양파", "간장", "참기름"], steps: ["버섯과 양파를 얇게 썰어요.", "팬에 버섯을 볶고 간장으로 간을 맞춰요.", "밥 위에 볶은 버섯을 올려요.", "참기름을 조금 둘러 완성해요."], match: ["양송이버섯", "밥"] },
      { id: "tomato-tofu-salad", name: "토마토 두부 샐러드", emoji: "🥗", style: "자유식", minutes: 10, difficulty: "간단", diet: "다이어트식", ingredients: ["방울토마토", "두부"], optional: ["어린잎 채소", "올리브유", "발사믹 식초"], steps: ["두부는 물기를 빼고 깍둑썰기해요.", "방울토마토를 반으로 잘라요.", "접시에 두부와 토마토를 담아요.", "올리브유와 발사믹 식초를 뿌려요."], match: ["방울토마토", "두부"] },
      { id: "chicken-egg-fried-rice", name: "닭가슴살 달걀 볶음밥", emoji: "🍳", style: "한식", minutes: 20, difficulty: "간단", diet: "고단백식", ingredients: ["닭가슴살", "달걀", "밥"], optional: ["대파", "간장", "후추"], steps: ["닭가슴살을 작게 썰고 달걀을 풀어요.", "팬에서 닭가슴살을 속까지 익혀요.", "달걀과 밥을 넣고 함께 볶아요.", "간장과 후추로 간을 맞춰요."], match: ["닭가슴살", "달걀", "밥"] },
      { id: "milk-egg-toast", name: "달걀 우유 토스트", emoji: "🍞", style: "양식", minutes: 10, difficulty: "간단", diet: "일반식", ingredients: ["달걀", "우유", "식빵"], optional: ["버터", "설탕", "시나몬"], steps: ["달걀과 우유를 섞어요.", "식빵을 달걀물에 적셔요.", "버터 두른 팬에서 앞뒤로 노릇하게 구워요.", "취향에 따라 시나몬이나 설탕을 더해요."], match: ["달걀", "우유", "식빵"] },
      { id: "onion-miso-soup", name: "양파 달걀국", emoji: "🥣", style: "한식", minutes: 15, difficulty: "간단", diet: "일반식", ingredients: ["양파", "달걀"], optional: ["대파", "국간장", "다시마 육수"], steps: ["양파를 얇게 썰고 달걀을 풀어요.", "냄비에 육수와 양파를 넣어 끓여요.", "양파가 투명해지면 달걀물을 천천히 둘러요.", "국간장으로 간하고 대파를 올려요."], match: ["양파", "달걀"] },
      { id: "banana-milk-smoothie", name: "바나나 우유 스무디", emoji: "🥤", style: "자유식", minutes: 5, difficulty: "간단", diet: "다이어트식", ingredients: ["바나나", "우유"], optional: ["얼음", "꿀"], steps: ["바나나 껍질을 벗겨 잘라요.", "바나나와 우유, 얼음을 믹서에 넣어요.", "부드럽게 갈아 컵에 담아요."], match: ["바나나", "우유"] },
      { id: "cucumber-kimchi-salad", name: "오이 김치무침", emoji: "🥒", style: "한식", minutes: 10, difficulty: "간단", diet: "다이어트식", ingredients: ["오이", "김치"], optional: ["고춧가루", "식초", "참기름"], steps: ["오이를 얇게 썰고 김치를 잘게 썰어요.", "볼에 오이와 김치를 담아요.", "고춧가루와 식초를 넣고 가볍게 무쳐요.", "참기름을 둘러 마무리해요."], match: ["오이", "김치"] },
      { id: "potato-onion-stir-fry", name: "감자 양파볶음", emoji: "🥔", style: "한식", minutes: 20, difficulty: "간단", diet: "일반식", ingredients: ["감자", "양파"], optional: ["당근", "소금", "식용유"], steps: ["감자와 양파를 가늘게 채 썰어요.", "팬에 기름을 두르고 감자를 먼저 볶아요.", "감자가 익으면 양파를 넣어 함께 볶아요.", "소금으로 간을 맞춰 담아요."], match: ["감자", "양파"] },
      { id: "tuna-kimchi-rice", name: "참치 김치 덮밥", emoji: "🍚", style: "한식", minutes: 12, difficulty: "간단", diet: "일반식", ingredients: ["참치", "김치", "밥"], optional: ["대파", "김가루", "참기름"], steps: ["김치를 잘게 썰어 팬에 볶아요.", "기름을 뺀 참치를 넣고 함께 볶아요.", "따뜻한 밥 위에 김치참치를 올려요.", "김가루와 참기름을 곁들여요."], match: ["참치", "김치", "밥"] },
      { id: "banana-peanut-toast", name: "바나나 땅콩버터 토스트", emoji: "🍞", style: "자유식", minutes: 8, difficulty: "간단", diet: "일반식", ingredients: ["바나나", "식빵", "땅콩버터"], optional: ["시나몬", "꿀"], steps: ["식빵을 토스터나 팬에서 바삭하게 구워요.", "땅콩버터를 식빵 위에 얇게 펴 발라요.", "바나나를 동그랗게 썰어 올려요.", "기호에 따라 시나몬을 뿌려 마무리해요."], match: ["바나나", "식빵", "땅콩버터"] },
      { id: "tofu-egg-pancake", name: "두부 달걀전", emoji: "🥞", style: "한식", minutes: 15, difficulty: "간단", diet: "고단백식", ingredients: ["두부", "달걀"], optional: ["대파", "소금", "식용유"], steps: ["두부의 물기를 빼고 으깨요.", "달걀과 소금, 다진 대파를 섞어요.", "한 숟가락씩 팬에 올려 앞뒤로 노릇하게 부쳐요.", "따뜻할 때 간장과 함께 내요."], match: ["두부", "달걀"] },
      { id: "tomato-milk-pasta", name: "토마토 크림 파스타", emoji: "🍝", style: "양식", minutes: 25, difficulty: "일반", diet: "일반식", ingredients: ["방울토마토", "우유", "파스타면"], optional: ["양송이버섯", "마늘", "치즈"], steps: ["파스타면을 포장지 안내대로 삶아요.", "팬에 마늘과 토마토를 볶아요.", "우유를 넣고 약불에서 끓인 뒤 면을 넣어 섞어요.", "치즈와 후추로 마무리해요."], match: ["방울토마토", "우유", "파스타면"] },
      { id: "cabbage-egg-wrap", name: "양배추 달걀볶음", emoji: "🥬", style: "한식", minutes: 15, difficulty: "간단", diet: "고단백식", ingredients: ["양배추", "달걀"], optional: ["대파", "굴소스", "후추"], steps: ["양배추를 가늘게 썰고 달걀을 풀어요.", "팬에서 양배추를 숨이 죽을 때까지 볶아요.", "달걀물을 붓고 부드럽게 섞어 익혀요.", "굴소스나 소금으로 간을 맞춰요."], match: ["양배추", "달걀"] },
  ];

  function persist() {
    try {
      localRepository.save(state);
    } catch (error) {
      showToast("저장 공간에 여유가 없어 변경사항을 저장하지 못했어요.");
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

  const sortedIngredients = () => [...state.ingredients].sort((left, right) => {
    const leftDays = expiryInfo(left).days;
    const rightDays = expiryInfo(right).days;
    const leftPriority = leftDays < 0 ? Number.POSITIVE_INFINITY : leftDays;
    const rightPriority = rightDays < 0 ? Number.POSITIVE_INFINITY : rightDays;
    return leftPriority - rightPriority || leftDays - rightDays;
  });
  const expiringIngredients = () => domain.upcomingIngredients(state.ingredients, localDate(today));
  const ingredientEmoji = (item) => categoryEmoji[item.category] || "🛒";

  function activeMonth() {
    return $("#ledger-month").value || localDate(today).slice(0, 7);
  }

  function monthSpend(month) {
    return domain.sumPurchasesByMonth(state.purchases, month);
  }

  function monthWaste(month) {
    return domain.sumWasteByMonth(state.waste, month);
  }

  function inventorySnapshot() {
    return domain.getUsableInventory(state.ingredients, localDate(today));
  }

  function scoreRecipe(recipe, settings, inventory) {
    return domain.scoreRecipeDomain(recipe, settings, inventory, localDate(today));
  }

  function getRecommendations() {
    return domain.calculateRecommendations(catalog, state.ingredients, state.settings, localDate(today));
  }

  function reasonForRecipe(result) {
    if (result.recipe.aiReason) return result.recipe.aiReason;
    if (result.urgentItems.length) {
      const earliest = result.urgentItems[0];
      const info = expiryInfo(earliest);
      const label = info.days === 0 ? "오늘까지" : `소비기한 ${info.days}일 이내`;
      const used = result.matching.join(", ");
      const shortage = result.missing.length ? `필수 재료 ${result.missing.join(", ")}는 추가로 필요해요.` : "필수 재료를 모두 보유하고 있어요.";
      return `${earliest.name}이(가) ${label}라 먼저 활용해요. ${used} ${result.matching.length}가지를 쓰고, ${shortage}`;
    }
    if (result.matching.length) return `냉장고의 ${result.matching.join(", ")} ${result.matching.length}가지를 활용해요${result.missing.length ? ` · ${result.missing.join(", ")} 재료가 더 필요해요` : " · 필수 재료를 모두 보유했어요"}.`;
    return "등록한 재료가 메뉴 후보에 없어 재료를 더 등록하면 추천이 달라져요.";
  }

  function mapAiRecipe(item, index) {
    const availableByName = new Map(inventorySnapshot().map((ingredient) => [domain.normalizeIngredientName(ingredient.name), ingredient]));
    const matchingIngredients = [...new Set((item.availableIngredients || [])
      .map((name) => availableByName.get(domain.normalizeIngredientName(name)))
      .filter(Boolean))];
    const matching = matchingIngredients.map((ingredient) => ingredient.name);
    const missing = [...new Set((item.missingIngredients || []).map((name) => String(name).trim()).filter(Boolean))]
      .filter((name) => !availableByName.has(domain.normalizeIngredientName(name)));
    const recipe = {
      id: `ai-recipe-${index}`,
      source: "ai",
      name: item.name,
      emoji: "🍽️",
      tint: ["#e8f0df", "#e9efe2", "#f4e9dc"][index % 3],
      style: item.style || state.settings.style,
      minutes: item.minutes,
      difficulty: item.difficulty || state.settings.difficulty,
      diet: state.settings.diet,
      ingredients: [...matching, ...missing],
      optional: [],
      steps: item.steps,
      match: matching,
      aiReason: item.reason,
      imageUrl: "",
    };
    return {
      recipe,
      matching,
      missing,
      optionalMissing: [],
      urgentItems: matchingIngredients.filter((ingredient) => expiryInfo(ingredient).days >= 0 && expiryInfo(ingredient).days <= 7),
      matchRatio: recipe.ingredients.length ? matching.length / recipe.ingredients.length : 0,
      feasible: missing.length === 0,
    };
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
    const matchPercent = Math.round((result.matchRatio ?? (recipe.ingredients.length ? matching.length / recipe.ingredients.length : 0)) * 100);
    return `<article class="recipe-card"><div class="recipe-image-wrap">${recipeImage(recipe, index)}${feasible ? `<span class="recipe-fit-badge">보유 재료로 가능</span>` : ""}</div><div class="recipe-content"><div class="recipe-overline"><span class="recipe-source-badge ${recipe.source === "ai" ? "ai-source" : "local-source"}">${recipe.source === "ai" ? "✦ AI 맞춤 추천" : "▤ 기존 레시피"}</span><span>${urgentItems.length ? "소비기한 우선" : `${escapeHtml(recipe.style)} · ${recipe.difficulty === "간단" ? "간단" : "보통"}`}</span></div><h3>${escapeHtml(recipe.name)}</h3><p class="recipe-reason">${escapeHtml(reasonForRecipe(result))}</p><div class="recipe-ingredient-breakdown"><div><span>보유 재료 · 일치율</span><b>${matching.length ? matching.map(escapeHtml).join(" · ") : "보유 재료 없음"} · ${matchPercent}%</b></div><div><span>추가로 필요한 재료</span><b>${missing.length ? missing.map(escapeHtml).join(" · ") : "없음"}</b></div>${result.optionalMissing?.length ? `<div><span>있으면 좋아요</span><b>${result.optionalMissing.map(escapeHtml).join(" · ")}</b></div>` : ""}</div><div class="ingredient-tags">${tags}</div><div class="recipe-card-footer"><span>◷ ${recipe.minutes}분 · ${recipe.difficulty === "간단" ? "간단해요" : "보통 난이도"}</span><button data-recipe="${escapeHtml(recipe.id)}">상세 레시피 보기 →</button></div></div></article>`;
  }

  function renderRecipes() {
    setRecipeMode("local");
    recipeRequestId += 1;
    const results = domain.rankCatalogRecipes(catalog, state.ingredients, localDate(today), 20).map((result) => ({ ...result, recipe: { ...result.recipe, source: "local" } }));
    displayedRecipes = results;
    const markup = results.map(renderRecipeCard).join("");
    const empty = state.ingredients.length === 0;
    const message = empty
      ? `<div class="recipe-empty-state"><span>🥬</span><b>냉장고 재료부터 등록해 주세요</b><small>재료와 소비기한을 추가하면 활용 가능한 메뉴를 골라드려요.</small><button class="primary-button small" data-action="add-ingredient">식재료 등록</button></div>`
      : `<div class="recipe-empty-state"><span>🍽️</span><b>선택한 조건과 재고에 맞는 메뉴가 없어요</b><small>요리 종류, 시간, 식단 목표, 난이도를 바꾸거나 재료를 더 등록해 주세요. 만료 재료는 추천 재고에서 제외했어요.</small></div>`;
    $("#home-recipes").innerHTML = results.length ? markup : message;
    $("#all-recipes").innerHTML = results.length ? markup : message;
    const homeHeading = $("#home-recipes").closest(".recipes-panel")?.querySelector(".panel-heading h2");
    if (homeHeading) homeHeading.textContent = "우리 집 냉장고 레시피";
    const homeDescription = $("#home-recipes").closest(".recipes-panel")?.querySelector(".panel-heading p");
      if (homeDescription) homeDescription.textContent = "AI 추천 결과는 맞춤 생성, 기존 추천은 앱 내부 레시피 기준이에요.";
    $("#ai-status-text").textContent = "기존 레시피 추천 · API 호출 없음";
    $("#recipe-mode-label").textContent = "기존 레시피 추천";
    $("#recipe-result-count").textContent = `추천 메뉴 ${results.length}개`;
    $("#recommendation-basis").textContent = `냉장고 ${state.ingredients.length}종 · 소비기한 임박 재료 ${inventorySnapshot().filter((item) => expiryInfo(item).days >= 0 && expiryInfo(item).days <= 7).length}종 분석 · 식단 조건 적용`;
  }

  function setRecipeMode(mode) {
    recipeMode = mode;
    $$("[data-recipe-mode]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.recipeMode === mode));
      button.classList.toggle("selected", button.dataset.recipeMode === mode);
      const title = button.querySelector("b");
      if (title) title.textContent = button.dataset.recipeMode === "ai" ? "AI 메뉴 추천받기" : "기존 레시피 추천";
    });
  }

  function showRecipeConditionChange() {
    $("#ai-status-text").textContent = "요리 조건이 변경됐어요. 최신 조건으로 AI 추천을 다시 눌러주세요.";
    showToast("요리 조건이 저장됐어요. AI 추천은 버튼을 눌렀을 때 다시 생성됩니다.");
  }

  async function requestAiRecipes() {
    const status = $("#ai-status-text");
    if ($$('[data-recipe-mode="ai"]').some((button) => button.disabled)) return;
    if (!state.ingredients.length) {
      setRecipeMode("ai");
      status.textContent = "냉장고 재료를 등록한 뒤 AI 추천을 요청해 주세요.";
      showToast("먼저 냉장고에 식재료를 등록해 주세요.");
      return;
    }
    const requestId = ++recipeRequestId;
    const requestSnapshot = JSON.stringify({ settings: state.settings, ingredients: state.ingredients.map(({ id, name, expiryDate, quantity }) => ({ id, name, expiryDate, quantity })) });
    setRecipeMode("ai");
    status.textContent = "AI 맞춤 레시피를 생성 중";
    $$('[data-recipe-mode="ai"]').forEach((element) => { element.disabled = true; });
    try {
      const response = await fetch("/api/recommend", {
        signal: AbortSignal.timeout(30000),
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ingredients: state.ingredients.map((item) => ({ name: item.name, category: item.category, quantity: item.quantity, expiry: item.expiryDate, daysUntilExpiry: expiryInfo(item).days })),
          settings: state.settings,
          candidates: [],
        }),
      });
      if (!response.ok) {
        let errorMessage = "AI 레시피 추천에 실패했어요. 잠시 후 다시 시도해 주세요.";
        try {
          const payload = await response.json();
          const errorCode = payload.error || payload.detail?.error;
          if (errorCode === "openai_rate_limit") errorMessage = "AI 사용량 제한으로 추천에 실패했어요. 잠시 후 다시 시도해 주세요.";
          else if (errorCode === "openai_authentication" || errorCode === "api_key_missing") errorMessage = "AI API 설정을 확인할 수 없어 추천에 실패했어요.";
          else if (errorCode === "openai_connection_failed") errorMessage = "AI 서버 연결에 실패했어요. 네트워크를 확인한 뒤 다시 시도해 주세요.";
        } catch {}
        throw new Error(errorMessage);
      }
      const result = await response.json();
      if (requestId !== recipeRequestId || recipeMode !== "ai") return;
      if (requestSnapshot !== JSON.stringify({ settings: state.settings, ingredients: state.ingredients.map(({ id, name, expiryDate, quantity }) => ({ id, name, expiryDate, quantity })) })) {
        status.textContent = "재료 또는 조건이 변경됐어요. AI 추천을 다시 눌러주세요.";
        const localResults = domain.rankCatalogRecipes(catalog, state.ingredients, localDate(today), 20)
          .map((result) => ({ ...result, recipe: { ...result.recipe, source: "local" } }));
        displayedRecipes = localResults;
        const freshMarkup = localResults.length
          ? localResults.map(renderRecipeCard).join("")
          : `<div class="recipe-empty-state"><span>🧊</span><b>재료 또는 조건이 바뀌었어요</b><small>최신 정보로 AI 맞춤 추천을 다시 요청해 주세요.</small></div>`;
        $("#home-recipes").innerHTML = freshMarkup;
        $("#all-recipes").innerHTML = freshMarkup;
        showToast("재료 또는 조건이 변경되어 AI 결과를 표시하지 않았어요. 다시 요청해 주세요.");
        return;
      }
      if (!Array.isArray(result.recipes) || result.recipes.length === 0) throw new Error("AI가 유효한 레시피를 반환하지 않았어요.");
      const ranked = result.recipes.map(mapAiRecipe);
      displayedRecipes = ranked;
      const html = ranked.map(renderRecipeCard).join("");
      $("#home-recipes").innerHTML = html;
      $("#all-recipes").innerHTML = html;
      $("#recipe-mode-label").textContent = "✦ AI 맞춤 레시피 추천";
      $("#recipe-result-count").textContent = `추천 메뉴 ${ranked.length}개`;
      status.textContent = "AI 레시피 생성 완료";
      showToast("등록 재료와 소비기한, 선택 조건을 반영해 레시피를 만들었어요.");
    } catch (error) {
      if (requestId !== recipeRequestId || recipeMode !== "ai") return;
      status.textContent = "AI 추천 실패 · 기존 레시피 추천 가능";
      const localResults = domain.rankCatalogRecipes(catalog, state.ingredients, localDate(today), 20)
        .map((result) => ({ ...result, recipe: { ...result.recipe, source: "local" } }));
      displayedRecipes = localResults;
      const localMarkup = localResults.map(renderRecipeCard).join("");
      const fallback = localResults.length ? localMarkup : `<div class="recipe-empty-state"><span>🍽️</span><b>기존 레시피 추천 결과가 없어요</b><small>조건을 바꾸거나 냉장고 재료를 추가해 주세요.</small></div>`;
      $("#home-recipes").innerHTML = fallback;
      $("#all-recipes").innerHTML = fallback;
      showToast(error instanceof Error ? error.message : "AI 레시피 추천에 실패했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      $$('[data-recipe-mode="ai"]').forEach((element) => { element.disabled = false; });
    }
  }

  function renderExpiryRow(item) {
    const info = expiryInfo(item);
    const label = info.status === "expired" ? "기한 지남 · 상태 확인" : info.label;
    return `<div class="expiring-row"><span class="food-emoji">${ingredientEmoji(item)}</span><div><span class="food-name">${escapeHtml(item.name)}</span><span class="food-meta">${escapeHtml(item.quantity)} · ${escapeHtml(item.storage)}</span></div><span class="expiry-date">${dateLabel(item.expiryDate)}</span><span class="expiry-pill ${info.status}">${label}</span></div>`;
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
    const upcoming = expiringIngredients();
    const expired = sortedIngredients().filter((item) => expiryInfo(item).days < 0);
    const urgent = [...upcoming, ...expired];
    const top = upcoming[0] ?? expired[0];
    $("#welcome-count").textContent = `${ingredients.length}개`;
    $("#metric-total").textContent = ingredients.length;
    $("#metric-expiring").textContent = upcoming.length;
    $("#metric-priority").textContent = top ? top.name : "없어요";
    $("#priority-hint").textContent = top ? `${expiryInfo(top).status === "expired" ? "기한 지남 · 상태 확인" : expiryInfo(top).label} · ${top.quantity}` : "기한 임박 재료가 없어요";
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
    const header = $("#page-home .expiring-panel .panel-heading p");
    if (header) header.textContent = expired.length ? `임박 재료 ${upcoming.length}개 · 기한 지난 재료 ${expired.length}개는 상태를 확인해 주세요.` : "소비기한이 가까운 순서로 모았어요.";
  }

  function renderShopping() {
    const list = $("#shopping-list");
    list.innerHTML = state.shopping.map((item) => {
      const isOwned = state.ingredients.some((ingredient) => domain.normalizeIngredientName(ingredient.name) === domain.normalizeIngredientName(item.name));
      return `<div class="shopping-item ${item.done ? "done" : ""}"><input class="shopping-check" type="checkbox" data-shopping-check="${escapeHtml(item.id)}" ${item.done ? "checked" : ""} aria-label="${escapeHtml(item.name)} 구매 완료"><span class="shopping-item-name">${escapeHtml(item.name)}</span>${isOwned ? `<span class="shopping-have">보유 중</span>` : ""}<button class="shopping-delete" data-shopping-delete="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.name)} 삭제">×</button></div>`;
    }).join("");
    $("#shopping-empty").classList.toggle("hidden", state.shopping.length > 0);
    $("#shopping-count").innerHTML = `${state.shopping.filter((item) => !item.done).length}<small>개 남음</small>`;
  }

  function renderPurchases() {
    const month = activeMonth();
    const purchases = state.purchases.filter((item) => item.purchaseDate?.startsWith(month)).sort((left, right) => right.purchaseDate.localeCompare(left.purchaseDate));
    const waste = state.waste.filter((item) => item.date?.startsWith(month));
    $("#purchase-list").innerHTML = [...purchases.map((item) => `<div class="purchase-row"><span class="food-emoji">${categoryEmoji[item.category] || "🛒"}</span><div><b>${escapeHtml(item.name)}</b><small>${dateLabel(item.purchaseDate)} · 구매${item.quantity ? ` · ${escapeHtml(item.quantity)}` : ""}</small></div><span class="ledger-kind purchase-kind">구매</span><strong>${won(item.price)}</strong></div>`), ...waste.map((item) => `<div class="purchase-row waste-row"><span class="food-emoji">${categoryEmoji[item.category] || "🛒"}</span><div><b>${escapeHtml(item.name)}</b><small>${dateLabel(item.date)} · 폐기 · ${escapeHtml(item.reason || "사유 미기록")}</small></div><span class="ledger-kind waste-kind">폐기</span><strong>${won(item.price)}</strong></div>`)].join("");
    $("#purchase-empty").classList.toggle("hidden", purchases.length + waste.length > 0);
    $("#history-count").textContent = `${purchases.length + waste.length}건`;
  }

  function renderChart() {
    const selectedMonth = activeMonth();
    const [year, month] = selectedMonth.split("-").map(Number);
    const months = Array.from({ length: 6 }, (_, index) => {
      const date = new Date(year, month - 6 + index, 1);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    });
    const spending = months.map((monthName) => monthSpend(monthName));
    const waste = months.map((monthName) => monthWaste(monthName));
    const amounts = months.map((_, index) => Math.max(spending[index], waste[index]));
    const max = Math.max(...amounts, 1);
    $("#spending-chart").innerHTML = months.map((monthName, index) => {
      const spendHeight = spending[index] ? Math.max(4, spending[index] / max * 100) : 2;
      const wasteHeight = waste[index] ? Math.max(4, waste[index] / max * 100) : 2;
      return `<div class="month-bar ${monthName === selectedMonth ? "current" : ""}" title="${monthName} 구매 ${won(spending[index])} · 폐기 ${won(waste[index])}"><div class="month-bar-track"><div class="month-bar-fill" style="height:${spendHeight}%"></div><div class="month-bar-waste" style="height:${wasteHeight}%"></div></div><label>${Number(monthName.slice(5))}월</label></div>`;
    }).join("");
    $("#chart-total").textContent = `구매 ${won(monthSpend(selectedMonth))} · 폐기 ${won(monthWaste(selectedMonth))}`;
  }

  function renderLedger() {
    const month = activeMonth();
    $("#ledger-spend").textContent = won(monthSpend(month));
    $("#ledger-stock-count").innerHTML = `${state.ingredients.length}<small>건</small>`;
    $("#ledger-waste").textContent = won(monthWaste(month));
    renderShopping();
    renderPurchases();
    renderChart();
    const monthWasteValue = monthWaste(month);
    const monthSpendValue = monthSpend(month);
    $("#ledger-summary").textContent = monthWasteValue > 0
      ? expenseRatioLabel(monthSpendValue, monthWasteValue)
      : "아직 이번 달 폐기 기록이 없어요. 구매·폐기 기록이 쌓이면 식재료 관리 흐름을 요약해 드릴게요.";
  }

  function renderAll() {
    updateDashboard();
    renderFridge();
    renderRecipes();
    renderLedger();
  }

  function ensureLedgerPanels() {
    const ledger = $("#page-ledger");
    const metricCaptions = $$(".ledger-metric", ledger);
    if (metricCaptions[0]) $(".ledger-metric small", metricCaptions[0]).innerHTML = `<i class="metric-dot mint"></i> 구매 이력 기준`;
    if (metricCaptions[1]) $(".ledger-metric small", metricCaptions[1]).innerHTML = `<i class="metric-dot blue"></i> 현재 등록 기준`;
    if (!$("#ledger-summary")) {
      const summary = document.createElement("section");
      summary.className = "panel ledger-summary-panel";
      summary.innerHTML = `<div class="eyebrow">WASTE INSIGHT</div><p id="ledger-summary"></p>`;
      $(".ledger-metrics", ledger).after(summary);
    }
    if (!$("#ledger-kind-style")) {
      const style = document.createElement("style");
      style.id = "ledger-kind-style";
      style.textContent = ".ledger-kind{font-size:9px;font-weight:700}.purchase-kind{color:#49845d}.waste-kind{color:#d76f67}.month-bar-track{position:relative;display:flex;align-items:flex-end;justify-content:center;gap:3px;height:100%}.month-bar-waste{width:8px;min-height:2px;border-radius:5px 5px 0 0;background:#d78b4c}.month-bar-fill{width:8px;min-height:2px;border-radius:5px 5px 0 0;background:#79a984}.ledger-summary-panel{margin:14px 0}.ledger-summary-panel p{margin:6px 0 0;color:#627265}.ledger-legend-waste{display:inline-block;width:8px;height:8px;margin-right:4px;border-radius:50%;background:#d78b4c}";
      document.head.append(style);
    }
    const chartPanel = $(".chart-panel", ledger);
    if (chartPanel) {
      $(".panel-heading h2", chartPanel).textContent = "월별 구매·폐기";
      $(".panel-heading p", chartPanel).textContent = "폐기 후에도 구매 이력은 유지됩니다.";
      $(".chart-legend span", chartPanel).textContent = "식재료 구매 · 폐기 금액";
      $(".chart-unit", chartPanel).textContent = "금액";
      $(".chart-legend b", chartPanel).textContent = "구매 ₩0 · 폐기 ₩0";
    }
    const historyHeading = $("#purchase-list")?.parentElement?.querySelector(".panel-heading");
    if (historyHeading) {
      const heading = $("h2", historyHeading);
      const description = $("p", historyHeading);
      if (heading) heading.textContent = "구매·폐기 내역";
      if (description) description.textContent = "선택한 달의 기록을 보여드려요.";
    }
    if (chartPanel && !$(".ledger-key", chartPanel)) {
      const key = document.createElement("p");
      key.className = "ledger-key";
      key.innerHTML = `<span class="legend-spend">● 구매</span>　<span><i class="ledger-legend-waste"></i>폐기</span>`;
      $(".chart-legend", chartPanel).after(key);
    }
  }

  function syncSettingButtons() {
    for (const group of $$("[data-setting]")) {
      const selected = state.settings[group.dataset.setting];
      $$("[data-value]", group).forEach((button) => button.classList.toggle("active", button.dataset.value === selected));
    }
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
    $("#ingredient-duplicate-id") && ($("#ingredient-duplicate-id").value = "");
    $("#ingredient-modal-title").textContent = item ? "식재료 수정" : "식재료 등록";
    $("#ingredient-modal-kicker").textContent = item ? "EDIT INGREDIENT" : "ADD INGREDIENT";
    $("#ingredient-name").value = item?.name || "";
    $("#ingredient-category").value = item?.category || "채소";
    $("#ingredient-quantity").value = item?.quantity || "";
    $("#ingredient-purchase").value = item?.purchaseDate || localDate(today);
    $("#ingredient-expiry").value = item?.expiryDate || "";
    $("#ingredient-storage").value = item?.storage || "냉장";
    $("#ingredient-price").value = item?.price ?? "";
    if (!$("#quick-ingredient-row")) {
      const row = document.createElement("div");
      row.id = "quick-ingredient-row";
      row.className = "quick-ingredient-row";
      row.setAttribute("aria-label", "자주 쓰는 식재료");
      row.innerHTML = ["두부", "계란", "양파", "대파", "우유"].map((name) => `<button type="button" data-quick-ingredient="${name}">${name}</button>`).join("");
      $("#ingredient-name").before(row);
    }
    if (!$("#purchase-shortcut-row")) {
      const purchaseRow = document.createElement("div");
      purchaseRow.id = "purchase-shortcut-row";
      purchaseRow.className = "date-shortcut-row";
      purchaseRow.innerHTML = `<button type="button" data-shortcut="purchase:0">오늘</button><button type="button" data-shortcut="purchase:-1">어제</button>`;
      $("#ingredient-purchase").parentElement.parentElement.append(purchaseRow);
      const expiryRow = document.createElement("div");
      expiryRow.id = "expiry-shortcut-row";
      expiryRow.className = "date-shortcut-row";
      expiryRow.innerHTML = `<button type="button" data-shortcut="expiry:1">1일</button><button type="button" data-shortcut="expiry:3">3일</button><button type="button" data-shortcut="expiry:7">7일</button><button type="button" data-shortcut="expiry:14">14일</button>`;
      $("#ingredient-expiry").parentElement.parentElement.append(expiryRow);
    }
    if (!$("#ingredient-duplicate-id")) {
      const duplicateField = document.createElement("input");
      duplicateField.type = "hidden";
      duplicateField.id = "ingredient-duplicate-id";
      $("#ingredient-form").prepend(duplicateField);
    }
    let duplicateModal = $("#ingredient-duplicate-modal");
    if (!duplicateModal) {
      duplicateModal = document.createElement("dialog");
      duplicateModal.className = "modal";
      duplicateModal.id = "ingredient-duplicate-modal";
      duplicateModal.innerHTML = `<section class="modal-card"><div class="modal-heading"><h2>이미 보유한 재료예요</h2><button class="modal-close" data-close="ingredient-duplicate-modal" aria-label="닫기">×</button></div><p id="ingredient-duplicate-message"></p><div class="modal-actions"><button id="ingredient-duplicate-cancel" type="button" class="secondary-button">돌아가기</button><button id="ingredient-duplicate-continue" type="button" class="primary-button">별도 구매로 추가</button></div></section>`;
      document.body.append(duplicateModal);
    }
    if (!$("#ingredient-duplicate-id")) {
      const duplicateField = document.createElement("input");
      duplicateField.type = "hidden";
      duplicateField.id = "ingredient-duplicate-id";
      $("#ingredient-form").prepend(duplicateField);
    }
    $("#quick-ingredient-row")?.classList.toggle("hidden", Boolean(item));
    $("#ingredient-modal").showModal();
  }

  function openPhotoAnalysis() {
    ingredientPhoto = null;
    analyzedIngredients = [];
    $("#ingredient-photo").value = "";
    $("#photo-preview-wrap").classList.add("hidden");
    $("#photo-upload-panel").classList.remove("hidden");
    $("#photo-loading").classList.add("hidden");
    $("#photo-results").classList.add("hidden");
    $("#photo-analysis-error").classList.add("hidden");
    $("#photo-analysis-modal").showModal();
  }

  function renderPhotoResults() {
    const categories = ["채소", "과일", "육류", "해산물", "유제품", "가공식품", "기타"];
    const storageOptions = ["냉장", "냉동", "실온"];
    $("#photo-ingredient-list").innerHTML = analyzedIngredients.map((item, index) => `
      <article class="photo-ingredient-row" data-photo-item="${index}">
        <img src="${escapeHtml(ingredientPhotoUrl)}" alt="분석한 식재료 사진">
        <div class="photo-ingredient-fields">
          ${item.uncertain || item.confidence < 0.65 ? '<p class="photo-uncertain">식재료 확인이 필요해요</p>' : ""}
          <label>이름<input data-photo-field="name" value="${escapeHtml(item.name)}" maxlength="50" required></label>
          <div class="photo-field-pair"><label>종류<select data-photo-field="category">${categories.map((category) => `<option${category === item.category ? " selected" : ""}>${category}</option>`).join("")}</select></label>
          <label>수량<input data-photo-field="quantity" value="${escapeHtml(item.quantity || "")}" maxlength="40" placeholder="직접 입력"></label></div>
          <div class="photo-field-pair"><label>보관 위치<select data-photo-field="storage">${storageOptions.map((storage) => `<option${storage === item.storage ? " selected" : ""}>${storage}</option>`).join("")}</select></label>
          <label>소비기한<input data-photo-field="expiryDate" type="date" value="" required></label></div>
          <small>사진만으로 확인되지 않은 소비기한은 직접 입력해 주세요.</small>
        </div>
        <button type="button" class="photo-remove-button" data-photo-remove="${index}" aria-label="${escapeHtml(item.name)} 삭제">삭제</button>
      </article>`).join("");
    $("#photo-results").classList.remove("hidden");
  }

  async function analyzeIngredientPhoto() {
    if (!ingredientPhoto) return;
    const button = $("#photo-analyze-button");
    button.disabled = true;
    $("#photo-analysis-error").classList.add("hidden");
    $("#photo-upload-panel").classList.add("hidden");
    $("#photo-loading").classList.remove("hidden");
    try {
      const formData = new FormData();
      formData.append("image", ingredientPhoto);
      const response = await fetch("/api/analyze-ingredients", { method: "POST", body: formData });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        const messages = {
          api_key_missing: "AI 이미지 분석 API 키가 서버에 설정되지 않았어요.",
          unsupported_image_type: "JPG, PNG 또는 WebP 이미지로 다시 선택해 주세요.",
          image_too_large_or_empty: "이미지가 비어 있거나 8MB를 초과해요.",
          openai_rate_limit: "AI 요청이 많아요. 잠시 후 다시 시도해 주세요.",
          openai_connection_failed: "AI 서비스에 연결하지 못했어요. 네트워크를 확인해 주세요.",
          openai_authentication: "AI API 인증에 실패했어요. 관리자에게 문의해 주세요.",
        };
        throw new Error(messages[payload.detail?.error] || "이미지 분석에 실패했어요. 잠시 후 다시 시도해 주세요.");
      }
      if (!Array.isArray(payload.ingredients) || payload.ingredients.length === 0) {
        throw new Error("사진에서 식재료를 찾지 못했어요. 더 가까이에서 다시 촬영해 주세요.");
      }
      analyzedIngredients = payload.ingredients;
      $("#photo-loading").classList.add("hidden");
      renderPhotoResults();
    } catch (error) {
      $("#photo-loading").classList.add("hidden");
      $("#photo-upload-panel").classList.remove("hidden");
      const message = $("#photo-analysis-error");
      message.textContent = error instanceof Error ? error.message : "이미지 분석 중 오류가 발생했어요.";
      message.classList.remove("hidden");
    } finally {
      button.disabled = false;
    }
  }

  function mergeQuantities(first, second) {
    const left = String(first || "").trim().match(/^(\d+(?:\.\d+)?)\s*(.*)$/);
    const right = String(second || "").trim().match(/^(\d+(?:\.\d+)?)\s*(.*)$/);
    if (!left || !right || left[2] !== right[2] || !left[2]) return null;
    const total = Number(left[1]) + Number(right[1]);
    return `${Number.isInteger(total) ? total : total.toFixed(2)}${left[2]}`;
  }

  function registerAnalyzedIngredients() {
    const rows = $$("[data-photo-item]");
    const drafts = rows.map((row) => Object.fromEntries($$('[data-photo-field]', row).map((input) => [input.dataset.photoField, input.value.trim()])));
    if (!drafts.length) { showToast("등록할 식재료가 없어요."); return; }
    if (drafts.some((item) => !item.name || !item.quantity || !domain.isValidDate(item.expiryDate))) {
      showToast("이름·수량·소비기한을 모두 확인해 주세요.");
      return;
    }
    const invalidRange = drafts.some((item) => item.expiryDate < localDate(today));
    if (invalidRange && !window.confirm("입력한 소비기한이 오늘보다 이전인 재료가 있어요. 그래도 등록할까요?")) return;

    const mergeDecisions = new Map();
    for (const draft of drafts) {
      const duplicate = domain.isDuplicateIngredient(state.ingredients, draft);
      let quantity = draft.quantity;
      const duplicateKey = duplicate?.id;
      const merge = duplicate && (mergeDecisions.has(duplicateKey)
        ? mergeDecisions.get(duplicateKey)
        : window.confirm(`${duplicate.name} ${duplicate.quantity}이(가) 이미 있어요. 수량을 합산할까요?\n확인을 누르면 같은 단위인 경우 합산하고, 취소를 누르면 별도 구매 로트로 추가합니다.`));
      if (duplicate && !mergeDecisions.has(duplicateKey)) mergeDecisions.set(duplicateKey, merge);
      if (duplicate && merge) {
        const merged = mergeQuantities(duplicate.quantity, quantity);
        if (merged) {
          duplicate.quantity = merged;
          duplicate.expiryDate = draft.expiryDate < duplicate.expiryDate ? draft.expiryDate : duplicate.expiryDate;
          state.purchases.push({
            id: `purchase-${makeId()}`,
            ingredientId: duplicate.id,
            name: draft.name,
            category: draft.category,
            quantity: draft.quantity,
            purchaseDate: localDate(today),
            price: 0,
          });
          persist();
          continue;
        }
        if (!window.confirm("단위가 같지 않아 자동 합산할 수 없어요. 별도 재고로 추가할까요?")) continue;
      }
      const item = {
        id: makeId(), name: draft.name, category: draft.category, quantity,
        purchaseDate: localDate(today), expiryDate: draft.expiryDate,
        storage: draft.storage, price: 0, sample: false,
      };
      state.ingredients.push(item);
      state.purchases.push({ id: `purchase-${item.id}`, ingredientId: item.id, name: item.name, category: item.category, quantity: item.quantity, purchaseDate: item.purchaseDate, price: 0 });
    }
    persist();
    $("#photo-analysis-modal").close();
    renderAll();
    showToast("사진에서 확인한 식재료를 냉장고에 등록했어요.");
  }

  function openRecipe(recipeId) {
    const result = displayedRecipes.find((entry) => entry.recipe.id === recipeId);
    if (!result) return;
    const { recipe, matching, urgentItems, missing } = result;
    const detail = $("#recipe-detail");
    const uniqueMissing = [...new Set(missing)];
    detail.innerHTML = `${recipeImage(recipe, 0, true)}<div class="recipe-detail-body"><div class="eyebrow">${recipe.source === "ai" ? "AI 맞춤 레시피" : "앱 내부 레시피"}</div><h2>${escapeHtml(recipe.name)}</h2><p>${escapeHtml(reasonForRecipe(result))}</p><div class="recipe-detail-meta"><span>◷ ${recipe.minutes}분</span><span>✳ 재료 일치율 ${Math.round((result.matchRatio ?? (recipe.ingredients.length ? matching.length / recipe.ingredients.length : 0)) * 100)}%</span><span>✳ ${recipe.difficulty === "간단" ? "간단해요" : "보통 난이도"}</span><span>${escapeHtml(recipe.style)}</span></div><section class="recipe-detail-section"><h3>냉장고에서 활용해요</h3><ul>${matching.length ? matching.map((name) => `<li>${escapeHtml(name)}${urgentItems.some((item) => item.name === name) ? " · 소비기한 임박" : ""}</li>`).join("") : "<li>보유 중인 필수 재료가 없어요.</li>"}</ul></section>${uniqueMissing.length ? `<section class="recipe-detail-section"><h3>추가로 필요한 재료</h3><ul>${uniqueMissing.map((name) => `<li>${escapeHtml(name)}</li>`).join("")}</ul><button class="primary-button small recipe-add-shopping" data-add-missing="${escapeHtml(recipe.id)}">부족한 재료 장보기 목록에 추가</button></section>` : "<section class=\"recipe-detail-section\"><h3>추가 구매</h3><p>필수 재료는 모두 보유 중이에요. 기본 양념은 취향에 맞게 사용하세요.</p></section>"}${result.optionalMissing?.length ? `<section class="recipe-detail-section"><h3>있으면 좋은 재료</h3><ul>${result.optionalMissing.map((name) => `<li>${escapeHtml(name)}</li>`).join("")}</ul><button class="secondary-button small recipe-add-shopping" data-add-optional="${escapeHtml(recipe.id)}">선택 재료 장보기 목록에 추가</button></section>` : ""}<section class="recipe-detail-section"><h3>만드는 순서</h3><ol>${recipe.steps.map(step => `<li>${escapeHtml(step)}</li>`).join("")}</ol></section><p class="ledger-footnote">조리 전 식재료 상태를 확인하고 충분히 익혀 드세요. 조리 순서는 취향에 따라 조절할 수 있어요.</p></div>`;
    $("#recipe-modal").showModal();
  }

  function addShoppingItem(name, force = false) {
    const normalized = name.trim();
    if (!normalized) return false;
    const owned = state.ingredients.some((item) => domain.normalizeIngredientName(item.name) === domain.normalizeIngredientName(normalized));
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
      const quickIngredient = event.target.closest("[data-quick-ingredient]");
      if (quickIngredient) {
        const name = quickIngredient.dataset.quickIngredient;
        $("#ingredient-name").value = name;
        $("#ingredient-category").value = categoryByQuickName[name] || "기타";
        return;
      }
      const shortcut = event.target.closest("[data-shortcut]");
      if (shortcut) {
        const date = new Date(today);
        if (shortcut.dataset.shortcut.startsWith("purchase:")) {
          date.setDate(date.getDate() + Number(shortcut.dataset.shortcut.split(":")[1]));
          $("#ingredient-purchase").value = localDate(date);
        } else {
          $("#ingredient-expiry").value = isoDate(Number(shortcut.dataset.shortcut.split(":")[1]));
        }
        return;
      }
      const pageButton = event.target.closest("[data-page]");
      if (pageButton) { navigate(pageButton.dataset.page); }
      const closeButton = event.target.closest("[data-close]");
      if (closeButton) { $(`#${closeButton.dataset.close}`).close(); return; }
      const action = event.target.closest("[data-action]")?.dataset.action;
      if (action === "add-ingredient") openIngredientModal();
      if (action === "profile") $("#profile-modal").showModal();
      const brand = event.target.closest(".brand");
      if (brand) { event.preventDefault(); navigate("home"); }
      if (action === "open-shopping") { navigate("ledger"); $("#shopping-modal").showModal(); $("#shopping-duplicate-hint").classList.add("hidden"); }
      const edit = event.target.closest("[data-edit]");
      if (edit) openIngredientModal(state.ingredients.find((item) => item.id === edit.dataset.edit));
      const waste = event.target.closest("[data-waste]");
      if (waste) openWasteModal(waste.dataset.waste);
      const recipe = event.target.closest("[data-recipe]");
      if (recipe) openRecipe(recipe.dataset.recipe);
      const missing = event.target.closest("[data-add-missing]");
      if (missing) {
        const result = displayedRecipes.find((item) => item.recipe.id === missing.dataset.addMissing);
        (result?.missing || []).forEach((name) => addShoppingItem(name));
        if (!$("#shopping-modal").open) $("#recipe-modal").close();
      }
      const addOptional = event.target.closest("[data-add-optional]");
      if (addOptional) {
        const result = displayedRecipes.find((item) => item.recipe.id === addOptional.dataset.addOptional);
        (result?.optionalMissing || []).forEach((name) => addShoppingItem(name));
        if (!$("#shopping-modal").open) $("#recipe-modal").close();
      }
      const deleteShopping = event.target.closest("[data-shopping-delete]");
      if (deleteShopping) {
        state.shopping = state.shopping.filter((item) => item.id !== deleteShopping.dataset.shoppingDelete);
        persist(); renderShopping(); renderLedger(); showToast("장보기 목록에서 삭제했어요.");
      }
    });

    document.addEventListener("error", (event) => {
      const image = event.target.closest?.(".recipe-visual img");
      if (!image) return;
      const fallback = document.createElement("span");
      fallback.className = "recipe-illustration";
      fallback.setAttribute("role", "img");
      fallback.setAttribute("aria-label", image.alt);
      fallback.textContent = "🍽️";
      image.replaceWith(fallback);
    }, true);

    $("#add-ingredient-button").addEventListener("click", () => openIngredientModal());
    $("#photo-ingredient-button").addEventListener("click", openPhotoAnalysis);
    $("#ingredient-photo").addEventListener("change", (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      $("#photo-analysis-error").classList.add("hidden");
      if (!new Set(["image/jpeg", "image/png", "image/webp"]).has(file.type) || file.size > 8 * 1024 * 1024) {
        const error = $("#photo-analysis-error");
        error.textContent = file.size > 8 * 1024 * 1024 ? "이미지는 8MB 이하로 선택해 주세요." : "JPG, PNG 또는 WebP 이미지만 지원해요.";
        error.classList.remove("hidden");
        event.target.value = "";
        return;
      }
      ingredientPhoto = file;
      if (ingredientPhotoUrl) URL.revokeObjectURL(ingredientPhotoUrl);
      ingredientPhotoUrl = URL.createObjectURL(file);
      $("#photo-preview").src = ingredientPhotoUrl;
      $("#photo-preview-wrap").classList.remove("hidden");
    });
    $("#photo-analyze-button").addEventListener("click", analyzeIngredientPhoto);
    $("#photo-back-button").addEventListener("click", () => {
      $("#photo-results").classList.add("hidden");
      $("#photo-upload-panel").classList.remove("hidden");
      analyzedIngredients = [];
    });
    $("#photo-register-button").addEventListener("click", registerAnalyzedIngredients);
    $("#photo-ingredient-list").addEventListener("click", (event) => {
      const remove = event.target.closest("[data-photo-remove]");
      if (!remove) return;
      analyzedIngredients.splice(Number(remove.dataset.photoRemove), 1);
      renderPhotoResults();
    });
    $("#photo-analysis-modal").addEventListener("close", () => {
      if (ingredientPhotoUrl) URL.revokeObjectURL(ingredientPhotoUrl);
      ingredientPhotoUrl = "";
    });
    document.addEventListener("click", (event) => {
      const quick = event.target.closest("[data-quick-ingredient]");
      if (!quick) return;
      const name = quick.dataset.quickIngredient;
      $("#ingredient-name").value = name;
      $("#ingredient-category").value = categoryByQuickName[name] || "기타";
    });
    $("#ingredient-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const id = $("#ingredient-id").value;
      const existing = state.ingredients.find((item) => item.id === id);
      const purchaseDate = $("#ingredient-purchase").value;
      const expiryDate = $("#ingredient-expiry").value;
      if (!domain.isValidDate(purchaseDate) || !domain.isValidDate(expiryDate)) { showToast("구매일과 소비기한을 확인해 주세요."); return; }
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
      if (!item.name || !item.quantity) { showToast("식재료 이름과 수량을 입력해 주세요."); return; }
      if (item.expiryDate < item.purchaseDate) { showToast("소비기한은 구매일보다 빠를 수 없어요."); return; }
      const duplicate = domain.isDuplicateIngredient(state.ingredients, item, item.id);
      if (duplicate && $("#ingredient-duplicate-id").value !== "confirmed") {
        $("#ingredient-duplicate-message").textContent = `이미 ${duplicate.quantity} 보유 중이에요. 기존 정보로 돌아가거나 별도 구매 로트로 계속 추가할 수 있어요.`;
        $("#ingredient-duplicate-modal").dataset.pendingItem = JSON.stringify(item);
        $("#ingredient-duplicate-modal").showModal();
        return;
      }
      $("#ingredient-duplicate-id").value = "";
      if (existing) {
      state.ingredients = state.ingredients.map((entry) => entry.id === id ? item : entry);
        state.purchases = state.purchases.map((purchase) => purchase.ingredientId === id
          ? { ...purchase, name: item.name, category: item.category, quantity: item.quantity, purchaseDate, price: item.price }
          : purchase);
      } else {
      state.ingredients.push(item);
      state.purchases = state.purchases.filter((purchase) => purchase.ingredientId !== item.id);
      state.purchases.push({ id: `purchase-${item.id}`, ingredientId: item.id, name: item.name, category: item.category, quantity: item.quantity, purchaseDate, price: item.price });
      }
      persist(); $("#ingredient-modal").close(); renderAll();
      showToast(existing ? "식재료 정보를 수정했어요." : "냉장고에 식재료를 추가했어요.");
    });
    $("#ingredient-duplicate-continue")?.addEventListener("click", () => {
      const pending = JSON.parse($("#ingredient-duplicate-modal").dataset.pendingItem || "null");
      if (!pending) return;
        const editingId = $("#ingredient-id").value;
      $("#ingredient-duplicate-id").value = "confirmed";
      $("#ingredient-duplicate-modal").close();
        $("#ingredient-id").value = editingId || "";
      Object.assign($("#ingredient-name"), { value: pending.name });
      Object.assign($("#ingredient-category"), { value: pending.category });
      Object.assign($("#ingredient-quantity"), { value: pending.quantity });
      Object.assign($("#ingredient-purchase"), { value: pending.purchaseDate });
      Object.assign($("#ingredient-expiry"), { value: pending.expiryDate });
      Object.assign($("#ingredient-storage"), { value: pending.storage });
      Object.assign($("#ingredient-price"), { value: pending.price });
      $("#ingredient-form").requestSubmit();
    });
    $("#ingredient-duplicate-cancel")?.addEventListener("click", () => {
      $("#ingredient-duplicate-modal").close();
      $("#ingredient-duplicate-id").value = "";
    });

    $("#waste-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const id = $("#waste-id").value;
      const item = state.ingredients.find((entry) => entry.id === id);
      if (!item) return;
      state.waste.unshift({ id: makeId(), ingredientId: item.id, name: item.name, category: item.category, price: Number(item.price) || 0, date: localDate(today), purchaseDate: item.purchaseDate, reason: $("#waste-reason").value });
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
      if (recipeMode === "local") {
        renderRecipes();
      } else {
        recipeRequestId += 1;
        displayedRecipes = [];
        $("#home-recipes").innerHTML = `<div class="recipe-empty-state"><span>⚙️</span><b>요리 조건이 변경됐어요</b><small>최신 조건으로 AI 맞춤 추천을 다시 요청해 주세요.</small></div>`;
        $("#all-recipes").innerHTML = $("#home-recipes").innerHTML;
        showRecipeConditionChange();
      }
    });
    bindRecipeModeActions(document, {
      onAi: requestAiRecipes,
      onLocal: () => {
        recipeRequestId += 1;
        setRecipeMode("local");
        renderRecipes();
        showToast("앱 내부 레시피에서 재료가 잘 맞는 순으로 추천했어요.");
      },
    });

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
      const owned = state.ingredients.some((item) => domain.normalizeIngredientName(item.name) === domain.normalizeIngredientName(name));
      if (addShoppingItem(name, owned)) $("#shopping-modal").close();
    });

    $("#ledger-month").value = localDate(today).slice(0, 7);
    $("#ledger-month").addEventListener("change", renderLedger);
    $("#export-data").addEventListener("click", downloadData);
    $("#reset-sample-data").addEventListener("click", () => {
      if (!window.confirm("현재 식재료와 장보기·폐기 기록을 샘플 데이터로 바꿀까요?")) return;
      Object.assign(state, defaultState());
      syncSettingButtons(); persist(); $("#profile-modal").close(); renderAll(); showToast("샘플 데이터로 돌아왔어요.");
    });
    $("#clear-all-data").addEventListener("click", () => {
      if (!window.confirm("재고, 구매, 장보기, 폐기 기록을 모두 삭제할까요? 이 작업은 되돌릴 수 없어요.")) return;
      Object.assign(state, { ...defaultState(), ingredients: [], purchases: [], shopping: [], waste: [] });
      persist(); $("#profile-modal").close(); renderAll(); showToast("모든 데이터를 비웠어요.");
    });
    $("#date-shortcuts")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-expiry-days]");
      if (!button) return;
      $("#ingredient-expiry").value = isoDate(Number(button.dataset.expiryDays));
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
    setRecipeMode("local");
    ensureLedgerPanels();
    syncSettingButtons();
    renderAll();
  }

  boot();
})();
