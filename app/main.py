from contextlib import asynccontextmanager
import logging
import os
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from app import models  # noqa: F401, ensures every model is registered with SQLAlchemy
from app.database import DATABASE_URL, bootstrap_database
from app.routers.auth import router as auth_router
from app.routers.categories import router as categories_router
from app.routers.products import router as products_router
from app.routers.tags import router as tags_router
from seed import ensure_demo_reviewer

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if DATABASE_URL != "sqlite://":
        try:
            bootstrap_database()
            ensure_demo_reviewer()
        except Exception:
            logger.exception("Startup database bootstrap failed")
    yield


app = FastAPI(
    title="SheIfMent Inventory API",
    description="Inventory management API built with FastAPI, SQLAlchemy, and PostgreSQL.",
    version="1.0.0",
    lifespan=lifespan,
)

cors_origins = [
    origin.strip().rstrip("/")
    for origin in os.getenv(
        "CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173"
    ).split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    headers: dict[str, str] = {}
    origin = (request.headers.get("origin") or "").rstrip("/")
    if origin and origin in cors_origins:
        headers["Access-Control-Allow-Origin"] = origin
        headers["Access-Control-Allow-Credentials"] = "true"
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error. Please try again."},
        headers=headers,
    )


app.include_router(auth_router)
app.include_router(categories_router)
app.include_router(products_router)
app.include_router(tags_router)


@app.get("/health", tags=["Health"])
def health_check():
    return {"status": "ok"}
