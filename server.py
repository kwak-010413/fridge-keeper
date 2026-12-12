import os
from datetime import date, datetime
from pathlib import Path
from typing import Literal

from dotenv import load_dotenv
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from openai import APIConnectionError, APIStatusError, APITimeoutError, AsyncOpenAI, RateLimitError
from pydantic import BaseModel, Field


ROOT = Path(__file__).resolve().parent
load_dotenv(ROOT / ".env")

app = FastAPI(title="Fridge Keeper API")


def normalize_ingredient_name(name: str) -> str:
    normalized = "".join(str(name).strip().casefold().split())
    if normalized in {"계란", "달걀", "계란류"}:
        return "달걀"
    if normalized in {"대파", "파"}:
        return "대파"
    return normalized


def days_until_expiry(expiry_text: str, today: date) -> int:
    try:
        parsed_expiry = date.fromisoformat(expiry_text)
    except (TypeError, ValueError):
        return -1
    if parsed_expiry.isoformat() != expiry_text:
        return -1
    return (parsed_expiry - today).days


class Ingredient(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    category: str = Field(default="기타", max_length=50)
    quantity: str = Field(default="", max_length=100)
    expiry: str = Field(default="", max_length=20)
    daysUntilExpiry: int | None = None


class Settings(BaseModel):
    style: Literal["자유식", "한식", "양식", "중식", "일식"]
    time: Literal["any", "10", "20", "30"]
    diet: Literal["일반식", "다이어트식", "고단백식"]
    difficulty: Literal["간단", "일반"]


class Candidate(BaseModel):
    id: str = Field(min_length=1, max_length=100)
    name: str = Field(min_length=1, max_length=120)
    ingredients: list[str] = Field(default_factory=list, max_length=30)
    optional: list[str] = Field(default_factory=list, max_length=30)
    minutes: int = Field(ge=1, le=240)
    style: str = Field(max_length=30)
    difficulty: str = Field(max_length=30)
    diet: str = Field(max_length=30)


class RecommendRequest(BaseModel):
    ingredients: list[Ingredient] = Field(default_factory=list, max_length=100)
    settings: Settings
    candidates: list[Candidate] = Field(default_factory=list, max_length=30)

class Recipe(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    reason: str = Field(min_length=1, max_length=500)
    availableIngredients: list[str] = Field(default_factory=list, max_length=30)
    missingIngredients: list[str] = Field(default_factory=list, max_length=30)
    minutes: int = Field(ge=1, le=240)
    style: str = Field(max_length=30)
    diet: Literal["일반식", "다이어트식", "고단백식"]
    difficulty: str = Field(max_length=30)
    steps: list[str] = Field(min_length=1, max_length=12)


class Recommendation(BaseModel):
    recipes: list[Recipe] = Field(min_length=1, max_length=3)


class RecognizedIngredient(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    category: Literal["채소", "과일", "육류", "해산물", "유제품", "가공식품", "기타"]
    quantity: str = Field(default="", max_length=100)
    storage: Literal["냉장", "냉동", "실온"]
    confidence: float = Field(ge=0, le=1)
    uncertain: bool = False


class IngredientAnalysis(BaseModel):
    ingredients: list[RecognizedIngredient] = Field(max_length=30)


@app.get("/")
async def index():
    return FileResponse(ROOT / "index.html")


@app.get("/{asset_path:path}")
async def static_asset(asset_path: str):
    target = (ROOT / asset_path).resolve()
    if target.parent != ROOT or not target.is_file() or target.suffix not in {".js", ".mjs", ".css", ".png", ".jpg", ".svg", ".ico"}:
        raise HTTPException(status_code=404, detail="Not found")
    return FileResponse(target)


@app.post("/api/analyze-ingredients", response_model=IngredientAnalysis)
async def analyze_ingredients(image: UploadFile = File(...)):
    api_key = os.getenv("OPENAI_API_KEY")
    if not api_key:
        raise HTTPException(status_code=503, detail={"error": "api_key_missing"})
    if image.content_type not in {"image/jpeg", "image/png", "image/webp"}:
        raise HTTPException(status_code=415, detail={"error": "unsupported_image_type"})

    image_bytes = await image.read(8 * 1024 * 1024 + 1)
    if not image_bytes or len(image_bytes) > 8 * 1024 * 1024:
        raise HTTPException(status_code=413, detail={"error": "image_too_large_or_empty"})
    valid_signature = (
        (image.content_type == "image/jpeg" and image_bytes.startswith(b"\xff\xd8\xff"))
        or (image.content_type == "image/png" and image_bytes.startswith(b"\x89PNG\r\n\x1a\n"))
        or (image.content_type == "image/webp" and image_bytes.startswith(b"RIFF") and image_bytes[8:12] == b"WEBP")
    )
    if not valid_signature:
        raise HTTPException(status_code=415, detail={"error": "invalid_image_content"})

    import base64

    client = AsyncOpenAI(api_key=api_key, timeout=45.0, max_retries=1)
    encoded_image = base64.b64encode(image_bytes).decode("ascii")
    try:
        response = await client.responses.parse(
            model=os.getenv("OPENAI_VISION_MODEL", os.getenv("OPENAI_MODEL", "gpt-4.1-mini")),
            instructions=(
                "사진에서 실제 식재료 각각을 구분해 한국어로 식별하세요. 포장 식품의 이름도 가능한 범위에서 읽으세요. "
                "수량을 시각적으로 확실히 셀 수 없거나 단위가 모호하면 quantity는 빈 문자열로 두세요. "
                "소비기한/유통기한은 이미지에 보이더라도 추출하지 마세요. 사진만으로 날짜를 추정하지 마세요. "
                "확신이 낮거나 식재료 정체가 불분명하면 uncertain을 true로 표시하고 confidence를 낮게 설정하세요. "
                "중복된 같은 품목은 보이는 수량을 확실히 셀 수 있을 때만 합산하세요. 보관 위치는 일반적인 권장 위치이며 안전 보증이 아닙니다."
            ),
            input=[{
                "role": "user",
                "content": [
                    {"type": "input_text", "text": "이 사진의 식재료를 항목별로 분석해 주세요."},
                    {"type": "input_image", "image_url": f"data:{image.content_type};base64,{encoded_image}"},
                ],
            }],
            text_format=IngredientAnalysis,
        )
        parsed = response.output_parsed
        if parsed is None:
            raise HTTPException(status_code=502, detail={"error": "invalid_ai_response"})
        return parsed
    except RateLimitError as error:
        raise HTTPException(status_code=429, detail={"error": "openai_rate_limit"}) from error
    except (APITimeoutError, APIConnectionError) as error:
        raise HTTPException(status_code=504, detail={"error": "openai_connection_failed"}) from error
    except APIStatusError as error:
        code = "openai_authentication" if error.status_code == 401 else "openai_api_error"
        status_code = 401 if error.status_code == 401 else 502
        raise HTTPException(status_code=status_code, detail={"error": code}) from error
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(status_code=502, detail={"error": "openai_invalid_response"}) from error


@app.post("/api/recommend", response_model=Recommendation)
async def recommend(payload: RecommendRequest):
    api_key = os.getenv("OPENAI_API_KEY")
    if not payload.ingredients:
        raise HTTPException(status_code=400, detail={"error": "ingredients_required"})

    inventory = [item.model_dump() for item in payload.ingredients]
    today = date.today()
    for item in inventory:
        expiry_text = item.get("expiry", "")
        item["daysUntilExpiry"] = days_until_expiry(expiry_text, today)
    usable_inventory = [item for item in inventory if item["daysUntilExpiry"] >= 0]
    if not usable_inventory:
        raise HTTPException(status_code=400, detail={"error": "no_usable_ingredients"})
    if not api_key:
        raise HTTPException(status_code=503, detail={"error": "api_key_missing"})

    client = AsyncOpenAI(api_key=api_key, timeout=25.0, max_retries=1)
    candidates = [item.model_dump() for item in payload.candidates]
    settings = payload.settings.model_dump()
    today = date.today()
    expiring = [
        item for item in inventory
        if 0 <= item["daysUntilExpiry"] <= 7
    ]
    available_names = {
        normalize_ingredient_name(item["name"]): str(item["name"]).strip()
        for item in usable_inventory
    }
    instructions = (
        "당신은 냉장고 재료 기반 레시피 추천 도우미입니다. 한국어로 답하세요. "
        "유통기한이 임박한 재료가 있으면 우선 활용하세요. daysUntilExpiry가 음수인 재료는 사용 가능한 재료에서 제외하세요. "
        "응답의 availableIngredients는 제공된 사용 가능 재료명에서만 선택하고, missingIngredients는 현재 재고에 없는 재료만 넣으세요. "
        "기존 후보는 참고자료이며 이를 그대로 복제하지 말고 창의적인 새 레시피를 만들어도 됩니다. "
        "각 필수 재료는 availableIngredients와 missingIngredients 중 한 곳에 반드시 포함하세요. "
        "음식 종류·조리 시간·식단 목표·난이도를 지키고, 조리 시간은 선택 제한을 초과하지 마세요. "
        "요리 종류가 자유식이면 특정 국가 요리에 제한을 두지 마세요. "
        "응답의 diet 값은 요청한 식단 목표와 정확히 같아야 합니다. "
        "다이어트식/고단백식은 의학적 영양 보증으로 표현하지 마세요."
    )
    prompt = (
        f"요청 조건: {settings}\n"
        f"오늘 날짜: {today.isoformat()}\n"
        f"소비기한 임박 재료(7일 이내, 우선 사용): {expiring}\n"
        f"사용 가능한 재료와 소비기한: {usable_inventory}\n"
        f"참고할 기존 레시피 후보: {candidates}\n"
        "조건에 맞는 레시피를 1~3개 생성하세요. 각 결과에 메뉴 이름, 추천 이유, "
        "보유 재료, 추가로 부족한 재료, 조리 시간(분), 음식 종류, 식단 목표(diet), 난이도, "
        "실행 가능한 조리 순서를 포함하세요."
    )
    try:
        response = await client.responses.parse(
            model=os.getenv("OPENAI_MODEL", "gpt-4.1-mini"),
            instructions=instructions,
            input=prompt,
            text_format=Recommendation,
        )
        parsed = response.output_parsed
        if parsed is None or not parsed.recipes:
            raise HTTPException(status_code=502, detail={"error": "invalid_ai_response"})
        for recipe in parsed.recipes:
            if settings["time"] != "any" and recipe.minutes > int(settings["time"]):
                raise HTTPException(status_code=502, detail={"error": "ai_recipe_exceeds_time_limit"})
            if settings["style"] != "자유식" and recipe.style != settings["style"]:
                raise HTTPException(status_code=502, detail={"error": "ai_recipe_mismatches_cuisine"})
            if recipe.diet != settings["diet"]:
                raise HTTPException(status_code=502, detail={"error": "ai_recipe_mismatches_diet"})
            if recipe.difficulty != settings["difficulty"]:
                raise HTTPException(status_code=502, detail={"error": "ai_recipe_mismatches_difficulty"})
            recipe.difficulty = settings["difficulty"]
            claimed_available = {normalize_ingredient_name(name) for name in recipe.availableIngredients}
            claimed_missing = {normalize_ingredient_name(name) for name in recipe.missingIngredients}
            if claimed_available & claimed_missing:
                raise HTTPException(status_code=502, detail={"error": "ai_recipe_has_conflicting_ingredients"})
            actual_available = [available_names[key] for key in claimed_available if key in available_names]
            actual_missing = [name for name in recipe.missingIngredients if normalize_ingredient_name(name) not in available_names]
            if not actual_available:
                raise HTTPException(status_code=502, detail={"error": "ai_recipe_has_no_available_ingredients"})
            recipe.availableIngredients = list(dict.fromkeys(actual_available))
            recipe.missingIngredients = list(dict.fromkeys(actual_missing))
        return parsed
    except RateLimitError as error:
        raise HTTPException(status_code=429, detail={"error": "openai_rate_limit"}) from error
    except (APITimeoutError, APIConnectionError) as error:
        raise HTTPException(status_code=504, detail={"error": "openai_connection_failed"}) from error
    except APIStatusError as error:
        code = "openai_authentication" if error.status_code == 401 else "openai_api_error"
        status_code = 401 if error.status_code == 401 else 502
        raise HTTPException(status_code=status_code, detail={"error": code}) from error
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(status_code=502, detail={"error": "openai_invalid_response"}) from error
