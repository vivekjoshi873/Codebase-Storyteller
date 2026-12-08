"""Load project-root .env before any other backend module reads os.environ."""

import os
from pathlib import Path

from dotenv import load_dotenv

BACKEND_ROOT = Path(__file__).resolve().parent
PROJECT_ROOT = BACKEND_ROOT.parent
ENV_CANDIDATES = (
    PROJECT_ROOT / ".env",
    BACKEND_ROOT / ".env",
)

ENV_FILE = next((path for path in ENV_CANDIDATES if path.is_file()), ENV_CANDIDATES[0])

# Local .env wins over stale shell vars. On Railway/Fly, platform env is used
# when no .env file is present in the image.
if ENV_FILE.is_file():
    load_dotenv(ENV_FILE, override=True)


GROQ_BASE_URL = "https://api.groq.com/openai/v1"
DEFAULT_LLM_MODEL = "openai/gpt-oss-20b"


def is_production() -> bool:
    flag = (os.getenv("ENV") or os.getenv("APP_ENV") or os.getenv("RAILWAY_ENVIRONMENT") or "").strip().lower()
    return flag in {"prod", "production", "prd"} or bool(os.getenv("RAILWAY_ENVIRONMENT"))


def cors_origins() -> list[str]:
    """Comma-separated CORS_ORIGINS.

    Use CORS_ORIGINS=* (recommended for this public API) to allow any browser
    origin. The frontend does not send cookies, so credentials are off.
    """
    configured = (os.getenv("CORS_ORIGINS") or "*").strip()
    if configured == "*":
        return ["*"]
    origins = [item.strip().rstrip("/") for item in configured.split(",") if item.strip()]
    defaults = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]
    merged: list[str] = []
    for origin in origins + defaults:
        if origin and origin not in merged:
            merged.append(origin)
    return merged


def normalize_database_url(url: str) -> str:
    """Railway/Fly often provide postgres:// — SQLAlchemy async needs asyncpg."""
    value = url.strip()
    if value.startswith("postgres://"):
        return "postgresql+asyncpg://" + value[len("postgres://") :]
    if value.startswith("postgresql://") and "+asyncpg" not in value:
        return "postgresql+asyncpg://" + value[len("postgresql://") :]
    return value


def llm_api_key() -> str:
    """Groq key (LLM_API_KEY) wins. OPENAI_API_KEY remains a fallback."""
    return (os.getenv("LLM_API_KEY") or os.getenv("OPENAI_API_KEY") or "").strip()


def llm_base_url() -> str | None:
    """Explicit base URL, otherwise Groq when LLM_API_KEY is set."""
    explicit = (os.getenv("LLM_BASE_URL") or os.getenv("OPENAI_BASE_URL") or "").strip()
    if explicit:
        return explicit
    if os.getenv("LLM_API_KEY", "").strip():
        return GROQ_BASE_URL
    return None


def llm_model() -> str:
    return (
        os.getenv("LLM_MODEL") or os.getenv("OPENAI_MODEL") or DEFAULT_LLM_MODEL
    ).strip()


def llm_reasoning_effort() -> str:
    """low finishes much faster on Groq gpt-oss models."""
    return (os.getenv("LLM_REASONING_EFFORT") or "low").strip() or "low"


def llm_key_suffix() -> str:
    key = llm_api_key()
    return key[-4:] if len(key) >= 4 else "????"


def openai_key_suffix() -> str:
    return llm_key_suffix()
