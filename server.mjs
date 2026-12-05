import "dotenv/config";
import express from "express";
import { fileURLToPath } from "node:url";

const app = express();
const port = Number(process.env.PORT) || 3000;
app.use(express.json({ limit: "64kb" }));
app.use(express.static(fileURLToPath(new URL(".", import.meta.url)), { index: "index.html" }));

app.use((error, request, response, next) => {
  if (error?.type === "entity.too.large") return response.status(413).json({ error: "Request is too large" });
  if (error instanceof SyntaxError && "body" in error) return response.status(400).json({ error: "Invalid JSON body" });
  return next(error);
});

app.post("/api/recommend", async (request, response) => {
  const apiKey = process.env.OPENAI_API_KEY;
  const ingredients = Array.isArray(request.body?.ingredients) ? request.body.ingredients.slice(0, 100) : [];
  const candidates = Array.isArray(request.body?.candidates) ? request.body.candidates.slice(0, 3) : [];
  const settings = request.body?.settings && typeof request.body.settings === "object" ? request.body.settings : {};
  const validStyle = new Set(["자유식", "한식", "양식", "중식", "일식"]);
  const validDiet = new Set(["일반식", "다이어트식", "고단백식"]);
  const validDifficulty = new Set(["간단", "일반"]);
  const validTime = settings.time === "any" || [10, 20, 30].includes(Number(settings.time));
  if (!validStyle.has(settings.style) || !validDiet.has(settings.diet) || !validDifficulty.has(settings.difficulty) || !validTime) {
    return response.status(400).json({ error: "Invalid recipe settings" });
  }
  const validCandidates = candidates.filter((candidate) => {
    if (!candidate || typeof candidate.id !== "string" || !Array.isArray(candidate.ingredients)) return false;
    const available = Array.isArray(candidate.available) ? candidate.available : [];
    const expired = ingredients.some((item) => Number(item.daysUntilExpiry) < 0 && available.some((name) => name === item.name));
    const settingCompatible = (settings.style === "자유식" || candidate.style === settings.style)
      && (settings.time === "any" || Number(candidate.minutes) <= Number(settings.time))
      && (candidate.diet === settings.diet || (Array.isArray(candidate.additionalDiets) && candidate.additionalDiets.includes(settings.diet)))
      && candidate.difficulty === settings.difficulty;
    const actuallyFeasible = Array.isArray(candidate.missing) && candidate.missing.length === 0
      && Array.isArray(candidate.available)
      && candidate.ingredients.every((name) => candidate.available.includes(name));
    return actuallyFeasible && settingCompatible && !expired;
  });

  if (!apiKey) return response.status(503).json({ error: "AI service is not configured" });
  if (!validCandidates.length) return response.status(400).json({ error: "No feasible recipe candidates provided" });

  let timeout;
  try {
    const controller = new AbortController();
    timeout = setTimeout(() => controller.abort(), 15000);
    const upstream = await fetch("https://api.openai.com/v1/responses", {
      signal: controller.signal,
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
        input: `냉장고 재료를 바탕으로 후보 레시피의 추천 순서만 정하세요. 전달된 후보는 보유한 모든 필수 재료를 갖추고 있으며 만료 재료를 포함하지 않습니다. 소비기한이 임박한 재료를 최대한 활용하는 후보를 최우선하고, 보유 재료 활용 수와 부족 재료 최소화, 사용자 요리 조건과 조리 시간을 그다음으로 고려하세요. 전달된 후보만 사용하고 새로운 메뉴를 생성하지 마세요. 응답은 유효한 JSON 객체 {"recipeIds":[후보 id 순서]}만 반환하세요.\n\n사용자 조건: ${JSON.stringify(settings)}\n보유 재료와 소비기한: ${JSON.stringify(ingredients)}\n실행 가능한 레시피 후보: ${JSON.stringify(validCandidates)}`,
        text: { format: { type: "json_object" } },
        max_output_tokens: 200,
      }),
    });
    clearTimeout(timeout);
    if (!upstream.ok) {
      console.error("AI provider returned status", upstream.status);
      return response.status(502).json({ error: "AI recommendation unavailable" });
    }
    const payload = await upstream.json();
    const text = payload.output?.flatMap((item) => item.content || []).find((item) => item.type === "output_text")?.text;
    const parsed = JSON.parse(text || "{}");
    const allowedIds = new Set(validCandidates.map((candidate) => candidate.id));
    const recipeIds = Array.isArray(parsed.recipeIds) ? [...new Set(parsed.recipeIds.filter((id) => allowedIds.has(id)))].slice(0, validCandidates.length) : [];
    if (!recipeIds.length) return response.status(502).json({ error: "AI returned no valid recipes" });
    return response.json({ recipeIds });
  } catch (error) {
    console.error("AI recommendation request failed", error instanceof Error ? error.message : "Unknown error");
    return response.status(502).json({ error: "AI recommendation unavailable" });
  } finally {
    clearTimeout(timeout);
  }
});

app.listen(port, "0.0.0.0", () => console.info(`Fridge Keeper available on port ${port}`));
