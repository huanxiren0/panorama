# app/main.py
"""FastAPI app entry point for Browser Use Recorder."""

import asyncio
import logging
import sys
from contextlib import asynccontextmanager

# Windows 上 Playwright 需要 SelectorEventLoop 来管理浏览器子进程
# 必须在 uvicorn 创建事件循环之前设置，放模块级别确保 reload 子进程也生效
if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.ws import router as ws_router
from app.api.prompt import router as prompt_router
from app.config import settings

logging.basicConfig(level=settings.log_level)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Browser Use Recorder service starting...")
    yield
    logger.info("Browser Use Recorder service shutting down...")


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    lifespan=lifespan,
)

# CORS - allow Panoramic Platform frontend to access
cors_origins = settings.cors_origins
# 安全默认：当来源为通配符 "*" 时不携带凭据，避免反射 Origin 导致的 CSRF/凭据泄露；
# 仅在明确配置具体来源时（生产）才允许 credentials。
allow_credentials = cors_origins != ["*"]
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=allow_credentials,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register routes
app.include_router(ws_router)
app.include_router(prompt_router)


@app.get("/api/health")
async def health():
    return {"status": "ok", "service": "browser-use-recorder"}