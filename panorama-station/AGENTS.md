# Panorama Station — Browser Use Recorder

业务录制 Agent 的 MVP 实现：标准 FastAPI 后端驱动 `browser-use` 风格的浏览器 Agent，通过 WebSocket 实时推送执行步骤与截图；前端为独立的 React + Vite + TypeScript 应用。

## Repository Layout

```
.
├── app/                        # FastAPI 应用（标准 FastAPI 架构）
│   ├── main.py                 # 应用入口：CORS、lifespan、路由注册
│   ├── config.py               # Pydantic Settings 配置
│   ├── api/                    # 路由层（Routers）
│   │   ├── prompt.py           # POST /api/prompt/optimize
│   │   └── ws.py               # WebSocket /ws/agent
│   ├── schemas.py              # Pydantic 模型（AgentConfig、OptimizeRequest...）
│   ├── services/               # 业务服务层
│   │   ├── session_manager.py  # AgentSession 与 cleanup_session
│   │   └── agent_runner.py     # BrowserUseAgent 启动与运行逻辑
│   └── core/                   # 核心 browser-use 扩展（原 src/）
│       ├── agent/
│       │   ├── browser_use/
│       │   └── deep_research/
│       ├── browser/
│       ├── controller/
│       └── utils/
├── frontend/                   # React + Vite + TypeScript 前端（独立部署）
│   ├── package.json
│   ├── vite.config.ts
│   └── src/
├── ui/                         # 静态 HTML 演示原型（mock 数据）
├── tests/                      # 测试
├── pyproject.toml              # 项目元数据与依赖
├── requirements.txt            # 可编辑安装入口
└── .gitignore
```

## 后端

### 安装与运行

```bash
# 方式 1：通过 requirements.txt 可编辑安装
pip install -r requirements.txt

# 方式 2：直接通过 pyproject.toml 安装
pip install -e .

# 启动（必须在仓库根目录运行，确保 app 包可被导入）
python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

### 关键端点

- `GET /api/health` — 健康检查。
- `POST /api/prompt/optimize` — 使用 LLM 将自然语言需求润色为浏览器操作步骤。
- `WebSocket /ws/agent` — 实时控制与流式返回 Agent 执行过程。

### 项目架构约定

- **路由层**只负责 HTTP / WebSocket 接入，业务逻辑下沉到 `app/services/`。
- **服务层**包含 `AgentSession`、`cleanup_session` 和 `run_agent`。
- **核心层** `app/core/` 封装了 `BrowserUseAgent`、`CustomBrowser`、`CustomController`、`LLM 提供器` 等 `browser-use` 扩展。
- **配置**集中在 `app/config.py`，通过 `pydantic-settings` 从环境变量 / `.env` 加载。
- 所有包内导入使用 `app.xxx.yyy` 绝对路径，**不再使用 `sys.path` hack**。

### WebSocket Message Protocol

客户端 → 服务端：
- `start` (`AgentConfig` 数据) — 启动录制。
- `stop` — 请求停止。
- `pause` / `resume` — 暂停/继续。
- `help_response` (`{ response }`) — 回答 Agent 的人工求助。

服务端 → 客户端：
- `step` — 单步结果（screenshot、url、action、currentState）。
- `done` — Agent 完成统计（duration、tokens、finalResult、history）。
- `error` — 执行错误。
- `asking_help` — Agent 需要用户帮助（human-in-the-loop）。

### 重要注意事项

- 所有资源释放集中在 `app/services/session_manager.py: cleanup_session`：browser_context、browser、controller MCP client。
- 不要在 `agent_runner.py` 之外单独关闭 `browser_context`，否则会造成 double-close 或连接泄露。
- `AgentSession` 生命周期与 WebSocket 连接一致。
- `deep_research` 核心逻辑已保留在 `app/core/agent/deep_research/`，但尚未接入任何路由。

## 前端

- 使用 **React + Vite + TypeScript**，UI 样式使用 **Tailwind CSS**。
- 前端独立部署，不通过 FastAPI 挂载静态资源；FastAPI 通过 CORS 暴露 API。
- 如需本地开发，在前端目录下运行 `pnpm install` 与 `pnpm dev`（见 `frontend/package.json`）。
- 默认 API / WebSocket 地址需与 `frontend` 中的 `apiUrl` / `wsUrl` 配置对齐。

## 环境变量

创建 `.env` 文件可覆盖默认值：

```env
APP_NAME="Browser Use Recorder API"
APP_VERSION="1.0.0"
LOG_LEVEL=INFO
CORS_ORIGINS=["*"]

# LLM 密钥示例
OPENAI_API_KEY=sk-...
ANTHROPIC_API_KEY=...
GOOGLE_API_KEY=...
AWS_REGION=us-east-1
OLLAMA_ENDPOINT=http://localhost:11434
BROWSER_PATH=C:/Program Files/Google/Chrome/Application/chrome.exe
```

## 验证

```bash
# 运行测试
pytest tests/

# 启动后访问
# http://localhost:8000/api/health
# http://localhost:8000/docs
```

## 已知约束

- CORS 默认配置为 `allow_origins=["*"]`，仅用于 Demo，生产环境必须收紧。
- `requirements.txt` 使用 `-e .` 可编辑安装；如需冻结版本，可通过 `pip freeze > requirements-lock.txt` 生成。
- 没有 Git 仓库、没有 CI/CD 配置；当前为本地 MVP 结构。
