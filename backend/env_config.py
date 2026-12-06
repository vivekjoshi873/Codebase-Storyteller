"""Load project-root .env before any other backend module reads os.environ."""

import os
from pathlib import Path

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parent.parent
ENV_FILE = PROJECT_ROOT / ".env"

# override=True ensures .env wins over stale Windows/user env vars.
load_dotenv(ENV_FILE, override=True)


GROQ_BASE_URL = "https://api.groq.com/openai/v1"
DEFAULT_LLM_MODEL = "openai/gpt-oss-20b"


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
