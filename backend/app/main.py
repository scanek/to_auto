from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse

from app.core.config import settings, UPLOAD_DIR
from app.db.session import init_db
import app.models # Register all models to SQLAlchemy Base.metadata
from app.api import (
    auth,
    vehicles,
    service,
    fuel,
    reminders,
    documents,
    analytics,
    export,
    uploads,
    tyres,
    consumables,
    backup,
    telematics,
    telegram,
    public,
)
from app.services.telematics_scheduler import start_telematics_background_worker
from app.services.telegram_service import start_telegram_bot_worker
import asyncio


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Initialize database tables on startup
    await init_db()
    # Start background workers
    scheduler_task = asyncio.create_task(start_telematics_background_worker())
    telegram_task = asyncio.create_task(start_telegram_bot_worker())
    yield
    scheduler_task.cancel()
    telegram_task.cancel()


app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    lifespan=lifespan,
    docs_url="/docs" if settings.ENABLE_DOCS else None,
    redoc_url="/redoc" if settings.ENABLE_DOCS else None,
    openapi_url="/openapi.json" if settings.ENABLE_DOCS else None,
)

# CORS: never pair wildcard origin with allow_credentials=True
_cors_allow_credentials = "*" not in settings.BACKEND_CORS_ORIGINS
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.BACKEND_CORS_ORIGINS,
    allow_credentials=_cors_allow_credentials,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount Uploads directory
app.mount("/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")

# Include Routers
api_v1_prefix = settings.API_V1_STR
app.include_router(auth.router, prefix=api_v1_prefix)
app.include_router(vehicles.router, prefix=api_v1_prefix)
app.include_router(service.router, prefix=api_v1_prefix)
app.include_router(fuel.router, prefix=api_v1_prefix)
app.include_router(reminders.router, prefix=api_v1_prefix)
app.include_router(documents.router, prefix=api_v1_prefix)
app.include_router(analytics.router, prefix=api_v1_prefix)
app.include_router(export.router, prefix=api_v1_prefix)
app.include_router(uploads.router, prefix=api_v1_prefix)
app.include_router(tyres.router, prefix=api_v1_prefix)
app.include_router(consumables.router, prefix=api_v1_prefix)
app.include_router(backup.router, prefix=api_v1_prefix)
app.include_router(telematics.router, prefix=api_v1_prefix)
app.include_router(telegram.router, prefix=api_v1_prefix)
app.include_router(public.router, prefix=api_v1_prefix)


@app.get("/health", tags=["Health"])
async def health_check():
    return {"status": "ok", "app": settings.PROJECT_NAME, "version": settings.VERSION}


# Serve Frontend static build if exists
STATIC_DIR = Path(__file__).resolve().parent.parent / "static"
STATIC_ROOT = STATIC_DIR.resolve()
NO_CACHE_HEADERS = {
    "Cache-Control": "no-cache, no-store, must-revalidate",
    "Pragma": "no-cache",
    "Expires": "0",
}
IMMUTABLE_CACHE_HEADERS = {
    "Cache-Control": "public, max-age=31536000, immutable",
}


def _resolve_static_path(relative_path: str) -> Optional[Path]:
    """
    Safely resolves a user-supplied path inside STATIC_ROOT.
    Returns None if the path contains traversal attempts or escapes STATIC_ROOT.
    """
    if not relative_path or "\x00" in relative_path:
        return None
    normalized = relative_path.replace("\\", "/")
    if normalized.startswith("/"):
        return None
    if ".." in normalized.split("/"):
        return None
    try:
        candidate = (STATIC_ROOT / normalized).resolve()
    except (OSError, ValueError):
        return None
    if not candidate.is_relative_to(STATIC_ROOT):
        return None
    return candidate


if STATIC_DIR.exists():
    @app.get("/{full_path:path}")
    async def serve_frontend(full_path: str):
        # 0. Do NOT catch unmatched API or Docs routes with HTML! Return standard 404 JSON.
        if (
            full_path.startswith("api/")
            or full_path == "api"
            or full_path.startswith("docs")
            or full_path.startswith("redoc")
            or full_path.startswith("openapi.json")
        ):
            raise HTTPException(status_code=404, detail=f"API route /{full_path} not found")

        # 1. Root or index.html
        if not full_path or full_path == "index.html":
            index_path = _resolve_static_path("index.html")
            if index_path and index_path.is_file():
                return FileResponse(index_path, headers=NO_CACHE_HEADERS)
            raise HTTPException(status_code=404, detail="Not found")

        # 2. Reject any path traversal or invalid path outright
        candidate = _resolve_static_path(full_path)
        if candidate is None:
            raise HTTPException(status_code=404, detail="Not found")

        # 3. Service Worker or manifest (no-cache)
        if full_path in ("sw.js", "manifest.json"):
            if candidate.is_file():
                return FileResponse(candidate, headers=NO_CACHE_HEADERS)
            raise HTTPException(status_code=404, detail="Not found")

        # 4. Direct static file match inside STATIC_ROOT
        if candidate.is_file():
            headers = IMMUTABLE_CACHE_HEADERS if full_path.startswith("assets/") else None
            return FileResponse(candidate, headers=headers)

        # 5. Missing asset files must return 404 (never fall back to random hashed bundles or HTML)
        if full_path.startswith("assets/"):
            raise HTTPException(status_code=404, detail="Asset not found")

        # 6. Default SPA fallback for client-side navigation routes only (no file extension)
        last_segment = full_path.rsplit("/", 1)[-1]
        if "." in last_segment:
            raise HTTPException(status_code=404, detail="Not found")

        index_path = _resolve_static_path("index.html")
        if index_path and index_path.is_file():
            return FileResponse(index_path, headers=NO_CACHE_HEADERS)
        raise HTTPException(status_code=404, detail="Not found")
