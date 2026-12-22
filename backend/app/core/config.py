import os
import json
from pathlib import Path
from pydantic_settings import BaseSettings

BASE_DIR = Path(__file__).resolve().parent.parent.parent
DATA_DIR = Path(os.getenv("DATA_DIR", BASE_DIR / "data"))
UPLOAD_DIR = Path(os.getenv("UPLOAD_DIR", DATA_DIR / "uploads"))
PRIVATE_DOCS_DIR = Path(os.getenv("PRIVATE_DOCS_DIR", DATA_DIR / "private_docs"))

DATA_DIR.mkdir(parents=True, exist_ok=True)
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
PRIVATE_DOCS_DIR.mkdir(parents=True, exist_ok=True)


def _parse_cors_origins() -> list[str]:
    raw = os.getenv("BACKEND_CORS_ORIGINS", "").strip()
    if not raw:
        return ["*"]
    if raw.startswith("["):
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, list):
                return [str(o).strip() for o in parsed if str(o).strip()]
        except Exception:
            pass
    return [o.strip() for o in raw.split(",") if o.strip()]


class Settings(BaseSettings):
    PROJECT_NAME: str = "AutoTracker (LubeLogger Style)"
    VERSION: str = os.getenv("APP_VERSION", "3.7.4")
    API_V1_STR: str = "/api/v1"

    # Paths
    DATA_DIR: Path = DATA_DIR
    UPLOAD_DIR: Path = UPLOAD_DIR
    PRIVATE_DOCS_DIR: Path = PRIVATE_DOCS_DIR

    # Database
    DATABASE_URL: str = os.getenv(
        "DATABASE_URL", f"sqlite+aiosqlite:///{DATA_DIR / 'autotracker.db'}"
    )

    # CORS
    BACKEND_CORS_ORIGINS: list[str] = _parse_cors_origins()

    # Telegram Bot
    TELEGRAM_BOT_TOKEN: str = os.getenv("TELEGRAM_BOT_TOKEN", "")
    TELEGRAM_BOT_USERNAME: str = os.getenv("TELEGRAM_BOT_USERNAME", "")

    # Swagger / OpenAPI documentation
    ENABLE_DOCS: bool = os.getenv("ENABLE_DOCS", "false").lower() in ("true", "1", "yes")

    class Config:
        case_sensitive = True


settings = Settings()
