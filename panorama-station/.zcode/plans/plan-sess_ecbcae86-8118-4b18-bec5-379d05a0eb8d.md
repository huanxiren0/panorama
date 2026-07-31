## 目标
把现有的 `backend/` + 顶层 `src/` 重构成一个标准、可安装、自包含的 FastAPI `app/` 架构：
- `src/` 不再通过 `sys.path`  hack 被导入，而是作为 `app/core/` 成为普通包的一部分。
- `backend/` 整体迁移到 `app/`，并按照路由层（api）/ 模型层（schemas）/ 服务层（services）/ 核心层（core）拆分。
- 保持前端目录独立，**不改变前端 API 路径**（`/api/health`、`/api/prompt/optimize`、`/ws/agent`），避免现有 React 组件失效。

## 重构后的目录结构

```
panorama-station/
├── app/                          # FastAPI 应用根包
│   ├── __init__.py
│   ├── config.py                 # Pydantic BaseSettings 配置（CORS、日志等）
│   ├── main.py                   # FastAPI 入口、CORS、lifespan、路由注册
│   ├── api/                      # 路由层
│   │   ├── __init__.py
│   │   ├── prompt.py             # POST /api/prompt/optimize
│   │   └── ws.py                 # WebSocket /ws/agent
│   ├── schemas.py                # Pydantic 模型（原 backend/models/schemas.py）
│   ├── services/                 # 业务服务层
│   │   ├── __init__.py
│   │   ├── session_manager.py    # AgentSession / cleanup（原 backend/sessions/manager.py）
│   │   └── agent_runner.py       # run_agent（原 backend/sessions/agent_runner.py）
│   └── core/                     # 核心 browser-use 扩展（原 src/）
│       ├── __init__.py
│       ├── agent/
│       │   ├── browser_use/
│       │   └── deep_research/
│       ├── browser/
│       ├── controller/
│       └── utils/
├── frontend/                     # 保持原样，独立部署
├── ui/                           # 保持原样
├── tests/                        # 新增空测试包（至少包含 health 检查用例）
├── pyproject.toml                # 项目元数据、依赖、可编辑安装
├── requirements.txt              # 运行时依赖列表
├── .gitignore                    # Python / .env / pycache 忽略
└── AGENTS.md                     # 更新为新的结构与启动方式
```

## 具体文件迁移映射

| 原文件 | 新文件 |
|--------|--------|
| `backend/main.py` | `app/main.py` |
| `backend/api/prompt.py` | `app/api/prompt.py` |
| `backend/api/ws.py` | `app/api/ws.py` |
| `backend/models/schemas.py` | `app/schemas.py` |
| `backend/sessions/manager.py` | `app/services/session_manager.py` |
| `backend/sessions/agent_runner.py` | `app/services/agent_runner.py` |
| `src/agent/*` | `app/core/agent/*` |
| `src/browser/*` | `app/core/browser/*` |
| `src/controller/*` | `app/core/controller/*` |
| `src/utils/*` | `app/core/utils/*` |

## 导入变更清单

1. **`app/api/prompt.py`**
   - 删除 `sys.path.insert` 和多余的 `import sys`/`import os`。
   - `from src.utils.llm_provider import get_llm_model` → `from app.core.utils.llm_provider import get_llm_model`
   - `from backend.models.schemas import ...` → `from app.schemas import ...`

2. **`app/services/agent_runner.py`**
   - 删除 `sys.path.insert` 和多余的 `import sys`。
   - `from browser_use.browser.browser import BrowserConfig` → 保持原样（第三方包）
   - `from src.agent.browser_use.browser_use_agent import ...` → `from app.core.agent.browser_use.browser_use_agent import ...`
   - `from src.browser.custom_browser import ...` → `from app.core.browser.custom_browser import ...`
   - `from src.controller.custom_controller import ...` → `from app.core.controller.custom_controller import ...`
   - `from src.utils.llm_provider import ...` → `from app.core.utils.llm_provider import ...`
   - `from backend.sessions.manager import ...` → `from app.services.session_manager import ...`
   - `from backend.models.schemas import ...` → `from app.schemas import ...`

3. **`app/api/ws.py`**
   - `from backend.sessions.manager import ...` → `from app.services.session_manager import ...`
   - `from backend.sessions.agent_runner import ...` → `from app.services.agent_runner import ...`
   - `from backend.models.schemas import ...` → `from app.schemas import ...`

4. **`app/main.py`**
   - `from backend.api.ws import ...` → `from app.api.ws import ...`
   - `from backend.api.prompt import ...` → `from app.api.prompt import ...`
   - 日志文案中的 `backend` 改为 `app` 或 `service`。

5. **`app/core/agent/deep_research/deep_research_agent.py`**
   - `from src.agent...` / `from src.browser...` / `from src.controller...` / `from src.utils...` → 全部改为 `from app.core...`。

6. **`app/core/controller/custom_controller.py`**
   - `from src.utils.mcp_client import ...` → `from app.core.utils.mcp_client import ...`

7. **`app/services/session_manager.py`**
   - 无需跨包导入，保留原逻辑，仅确认文件路径改为 `app/services/`。

## 新增/更新配置与依赖

1. **`app/config.py`**：定义 `Settings(BaseSettings)`，至少包含：
   - `CORS_ORIGINS`（默认 `["*"]`，生产环境可通过 `.env` 覆盖）
   - `LOG_LEVEL`（默认 `INFO`）
   - 保留 `APP_NAME` / `APP_VERSION`

2. **`pyproject.toml`**：
   - `[project]`：`name = "panorama-station"`，`version = "1.0.0"`，`requires-python = ">=3.10"`
   - 依赖包含：
     - `fastapi`, `uvicorn[standard]`, `websockets`, `python-multipart`
     - `pydantic`, `pydantic-settings`
     - `browser-use`, `langchain-core`, `langchain-mcp-adapters`
     - `playwright`, `python-dotenv`, `pyperclip`, `main-content-extractor`
   - 可选 `[project.optional-dependencies]` 添加 `dev = ["pytest", "httpx", "ruff", "mypy"]`。
   - `[tool.setuptools.packages.find]` 或 `packages = ["app"]` 使 `app` 可安装。

3. **`requirements.txt`**：与 `pyproject.toml` 的运行时依赖对齐，便于直接 `pip install -r requirements.txt`。

4. **`.gitignore`**：忽略 `__pycache__/`, `*.pyc`, `.env`, `venv/`, `dist/`, `build/` 等。

## 代码清理

1. **`app/core/utils/utils.py`**：删除未使用的 `import requests`、`import gradio as gr`、`import uuid`（确认无引用后移除）。
2. **`app/core/browser/custom_browser.py`** 和 **`app/core/controller/custom_controller.py`**：删除未使用的 `import pdb`。
3. 迁移完成后删除旧的 `backend/` 和 `src/` 目录（包括 `__pycache__` 和 `.pyc`）。

## 文档更新

- 更新 `AGENTS.md`：
  - 目录结构改为 `app/`
  - 启动命令改为 `python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000`
  - 依赖安装改为 `pip install -r requirements.txt` 或 `pip install -e .`
  - 删除关于 `sys.path` 和 `src` 缺失的说明，改为新的可导入架构说明。

## 验证步骤

1. 在仓库根目录执行 `pip install -r requirements.txt`（或 `pip install -e .`）。
2. 启动：`python -m uvicorn app.main:app --reload`。
3. 访问 `http://localhost:8000/api/health` 返回 `{"status":"ok"}`。
4. 打开 `http://localhost:8000/docs` 确认 `/api/prompt/optimize`、`/ws/agent` 注册正常。
5. 运行 `pytest tests/`（至少验证 health 检查）。

## 不做的事项

- 不改动 `frontend/` 代码和目录结构，保持其独立。
- 不将前端挂载为 FastAPI 静态资源（按你的选择，前端独立部署）。
- 不引入 `/api/v1` 版本化路由（保持现有路径兼容前端，后续可平滑升级）。
- 不连接 `deep_research` 到新的路由（当前未使用，保留核心逻辑即可）。
