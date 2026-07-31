# Panorama Station 前后端代码审查报告

> 审查日期：2026-07-21
> 审查范围：`app/`（后端）、`frontend/`（前端）、`tests/`、配置文件
> 项目定位：基于 FastAPI + browser-use 的浏览器操作录制 Agent，React + Vite + TS 前端通过 WebSocket 实时展示执行步骤与截图

---

## 总览

整体架构分层清晰（后端 api / services / core，前端组件化合理），UI 风格统一，截图渲染方式在 XSS 上是安全的。但当前处于**可被滥用的 Demo 形态**，存在多处影响核心功能可用性与成本安全的严重缺陷。

共发现 **40 项问题**，按优先级分布如下：

| 优先级 | 后端 | 前端 | 合计 |
|--------|------|------|------|
| P0（立即修复，影响核心功能/安全） | 3 | 2 | 5 |
| P1（本迭代内修复） | 7 | 5 | 12 |
| P2（健壮性/可维护性） | 6 | 9 | 15 |
| P3（轻微） | — | 8 | 8 |

---

## P0 — 必须立即修复的问题

### 后端

#### 1. WebSocket 端点无任何鉴权（安全/成本）
- **位置**：`app/api/ws.py:18-35`
- **问题**：`/ws/agent` 在 `await websocket.accept()` 之前没有任何 token / 会话校验。任何能访问端口的客户端都能建立连接并发送 `start`，从而**拉起完整浏览器实例并消耗 LLM 配额（真金白银）**。
- **建议**：在 `accept()` 前校验 query_params / headers 中的 token；对 `optimize_prompt` 同样加鉴权与配额限制；本地开发至少打印告警且不绑定 `0.0.0.0`。

#### 2. Human-in-the-loop 回调类型矛盾导致运行时崩溃
- **位置**：`app/core/controller/custom_controller.py:63` 与 `app/api/ws.py:71`
- **问题**：WS 端传入回调返回**字符串**（`session_manager.py:92` 的 `wait_for_help`），但 controller 中 `user_response['response']` 对 str 取下标，触发 `TypeError: string indices must be integers`，整个 `ask_for_assistant` 动作失败，**human-in-the-loop 功能实际不可用**。
- **建议**：统一回调返回类型。最简修复：`custom_controller.py:63` 改为 `f"AI ask: {query}. User response: {user_response}"`；或让 `wait_for_help` 返回 `{"response": ...}`。

#### 3. 截图/URL/Title 推送可能始终为空（核心卖点失效）
- **位置**：`app/services/session_manager.py:51-53`
- **问题**：`on_step` 回调首参实际是 browser-use 的 `AgentState`（字段为 `n_steps / history / last_result` 等），**不含 `screenshot/url/title`**。`getattr(state, "screenshot", None)` 静默返回 `None`，"实时推送截图"很可能从未真正生效。
- **建议**：显式取截图，如 `await session.browser_context.take_screenshot()`；或从 `history.history[-1].state.screenshot_path` 读取。请打印 `type(state)` 验证。

### 前端

#### 4. `start` 消息在 WebSocket `OPEN` 前发送被丢弃（录制无法启动）
- **位置**：`frontend/hooks/useRecorder.ts:116-125` 与 `frontend/hooks/useWebSocket.ts:15-44, 52-56`
- **问题**：`startRecording` 调用 `ws.connect()` 后**立即** `ws.send(...)`，但 `connect()` 内 `new WebSocket()` 是异步的，此刻 `readyState` 为 `CONNECTING(0)`，而 `send()` 守卫 `readyState === WebSocket.OPEN` 为 false，**`start` 消息被静默丢弃，后端永远收不到 AgentConfig，录制无法启动**。
- **建议**：在 `useWebSocket` 增加消息队列，`CONNECTING` 时入队，`onopen` 时 flush。

```ts
const queueRef = useRef<ClientMessage[]>([]);
const send = useCallback((msg) => {
  if (wsRef.current?.readyState === WebSocket.OPEN) {
    wsRef.current.send(JSON.stringify(msg));
  } else {
    queueRef.current.push(msg);
  }
}, []);
// ws.onopen: queueRef.current.splice(0).forEach(m => ws.send(...))
```

#### 5. 组件卸载未关闭 WebSocket（内存泄漏 + 后端 Agent 失控）
- **位置**：`frontend/hooks/useWebSocket.ts`（无 cleanup）、`frontend/hooks/useRecorder.ts`（无卸载清理）
- **问题**：`useWebSocket` 没有 `useEffect` 清理函数；`useRecorder` 仅在 `reset`/`stopRecording` 中 `disconnect`，组件卸载时不会自动调用。用户在录制中导航返回 → **WebSocket 保持打开 → 后端 Agent 继续运行且前端无法停止它**。
- **建议**：`useRecorder` 增加 `useEffect(() => () => { ws.disconnect(); }, [ws])`，并保证 `useWebSocket` 卸载时 `close()`。

---

## P1 — 本迭代内修复

### 后端

| # | 问题 | 位置 | 严重度 |
|---|------|------|--------|
| 6 | CORS `allow_origins=["*"]` 且 `allow_credentials=True`，等价任意来源带凭据访问 | `app/main.py:32-38` | 中等 |
| 7 | `cleanup_session` 被 `agent_runner.py` 和 `ws.py` 双重调用，存在竞态 | `agent_runner.py:99`、`ws.py:82` | 中等 |
| 8 | 同一连接重复 `start` 会拉起多个浏览器并丢失旧任务引用 | `ws.py:48-50` | 中等 |
| 9 | `AgentConfig` 仅含 `task`，但 docstring 声明接收 `llmProvider` 等，Pydantic v2 默认拒绝额外字段 | `schemas.py:6`、`ws.py:49` | 中等 |
| 10 | `upload_file` 动作 `available_file_paths=None` 导致 `None 不可迭代` TypeError | `custom_controller.py:73-74` | 中等 |
| 11 | `mcp_client.py` 同时 import pydantic v1/v2，v1 覆盖 v2 的 `BaseModel/Field` | `mcp_client.py:11-12` | 中等 |
| 12 | `browser_use_agent.py` 在协程内注册进程级 SignalHandler，多并发相互覆盖 | `browser_use_agent.py:60,65-72` | 中等 |

### 前端

| # | 问题 | 位置 | 严重度 |
|---|------|------|--------|
| 13 | 无自动重连、无心跳；`onError`/`onClose` 未接入业务层，断线后 UI 卡在"录制中" | `useWebSocket.ts`、`useRecorder.ts:75` | 严重 |
| 14 | 入站消息 `data` 为 `any`，无运行时校验，畸形数据致渲染崩溃 | `types/index.ts:30-39` | 中等 |
| 15 | 缺少 ErrorBoundary，单点异常导致整页白屏 | `src/main.tsx:6-10` | 中等 |
| 16 | base64 截图双重存储（steps + screenshots），100 步可占可观内存 | `useRecorder.ts:46-56`、`RecordingResult.tsx` | 中等 |
| 17 | 缺 ESLint / Prettier 及对应脚本，代码风格不一致 | `package.json` | 中等 |

---

## P2 — 健壮性 / 可维护性

### 后端
- **无并发会话上限**：每个 WS 连接拉起真实 Chromium，无 `Semaphore` 限制（`ws.py:18`）
- **`user_data_dir` 全局共享**：多会话 Chrome 单例锁冲突（`agent_runner.py:49-50`）
- **`wait_for_help` 忙等轮询**：`for _ in range(36000): await asyncio.sleep(0.1)`，应改 `asyncio.Event`（`session_manager.py:90-96`）
- **`deep_research_agent.py` 约 1260 行死代码**：含全局可变状态与不可达分支，未被任何路由引用
- **测试覆盖极低**：仅 1 个健康检查测试，未配置 `pytest-asyncio`
- **依赖未锁定版本**：大量 `>=` 范围，无 lockfile，代码多处 `try/except ImportError` 兜底
- 日志用 `print`、无结构化；`WSMessage` 定义但从未使用；`done` payload 未裁剪

### 前端
- `stepsRef` 在 `setState` updater 内做副作用（反模式，StrictMode 下有隐患）
- `HeaderStatus` 在 `types/index.ts` 和 `Header.tsx` 重复定义；`HomePage` 内联重写 header 未复用组件
- `maxSteps / useVision / headless` 硬编码，UI 无配置入口（`RecorderDialog.tsx:76-77`）
- `any` 滥用（`StepData.action`、`DoneData.history`、`ServerMessage.data` 等）
- `tsconfig` 关闭 `noUnusedLocals` / `noUnusedParameters`
- API Key 经明文 `ws://` 传输，无安全提示
- `StepTimeline` 每次新步骤重渲染全部列表项，`StepItem` 未 `React.memo`
- 环境变量配置自相矛盾：Vite 代理 vs 直连混用
- 无测试（`vitest` 未引入）

---

## P3 — 轻微问题（前端为主）

- 死代码 `RecordingView`（仅是 `StepTimeline` 别名）；`RecorderDialog.onComplete` 从未被传入
- 大量组件多余的 `import React from 'react'`（已启用 jsx runtime）
- `ConfigPanel.onChange` 的 `field` 为裸 `string` 弱类型
- 缺少用户输入长度校验
- `StepTimeline` 中 `pending` 状态从未使用（死状态）
- `vite.config.ts` 使用 `path`/`__dirname` 但缺 `@types/node`
- `optimizePrompt` 硬编码 `openai/gpt-4o`，与用户配置不一致
- `act()` 中 `except Exception as e: raise e` 无意义且丢失堆栈（`custom_controller.py:148-149`）

---

## 改进优先级建议

### 第一阶段：修复核心功能（P0）
1. 前端 `useWebSocket` 增加消息队列，修复 `start` 消息时序
2. 前端增加组件卸载时的 WebSocket 清理
3. 后端验证并修复 `on_step` 截图取数逻辑
4. 后端修复 human-in-the-loop 回调返回类型
5. 后端 WebSocket / REST 增加鉴权

### 第二阶段：稳定性与安全（P1）
6. 后端收紧 CORS，修复双重 cleanup、重复 start、协议不一致
7. 后端修复 pydantic v1/v2 混用、SignalHandler
8. 前端增加自动重连/心跳、ErrorBoundary、消息运行时校验
9. 前端引入 ESLint/Prettier

### 第三阶段：工程化（P2）
10. 后端增加并发上限、`asyncio.Event`、清理死代码、补测试、锁依赖
11. 前端优化截图内存、`React.memo`、类型安全、引入测试
12. 统一日志、错误码、环境变量配置

---

*本报告由对项目全部关键源文件的逐一审查生成，所有问题均标注具体文件与行号，便于直接定位修复。*

---

## 修复进度（2026-07-21，WebSocket 鉴权按用户要求暂缓）

用户要求：WebSocket 暂不加鉴权，修复其余问题。以下为已落地修复（前端 `tsc --noEmit` 通过、后端 `py_compile` 通过）。

### 已修复

| 原编号 | 优先级 | 问题 | 修复位置 | 修改要点 |
|--------|--------|------|----------|----------|
| 前端 #4 | P0 | `start` 消息在 CONNECTING 被丢弃 | `frontend/hooks/useWebSocket.ts` | 重写：消息队列，onopen 后 flush |
| 前端 #5 | P0 | 卸载未关闭 WS（泄漏/Agent 失控） | `useWebSocket.ts` | `useEffect` 卸载清理 |
| 前端 #13 | P1 | 无重连/心跳、断线无感知 | `useWebSocket.ts` + `useRecorder.ts` | 指数退避重连 + ping 心跳；onClose/onError 置 error |
| 前端 #14 | P1 | 入站消息无校验 | `useRecorder.ts` | `handleMessage` 校验 type/data；暴露 `connectionState` |
| 前端 #15 | P1 | 无 ErrorBoundary | `frontend/src/ErrorBoundary.tsx` + `main.tsx` | 新增边界组件包裹 App |
| 后端 #2 | P0 | HITL 回调 `user_response['response']` TypeError | `app/core/controller/custom_controller.py` | 兼容 str/dict 返回 |
| 后端 #3 | P0 | 截图推送疑似失效 | `app/services/session_manager.py` | 优先首参，缺失时 `browser_context.take_screenshot()` 兜底 + data URL 化 |
| 后端 #7 | P1 | cleanup 双重调用 | `app/services/agent_runner.py` | 移除 finally 清理，统一到 `ws.py` 生命周期 |
| 后端 #8 | P1 | 重复 start 孤儿任务 | `app/api/ws.py` | 重复 start 先 cancel+cleanup 旧 task |
| 后端 #10 | P1 | `upload_file` 的 `available_file_paths=None` | `custom_controller.py` | 加默认值 + 白名单前缀校验（防路径遍历） |
| 后端 #11 | P1 | pydantic v1/v2 混用 | `app/core/utils/mcp_client.py` | 删除 `from pydantic.v1 import ...` |
| 后端 #12 | P1 | 进程级 SignalHandler | `app/core/agent/browser_use/browser_use_agent.py` | 移除 SignalHandler 注册，改用 WS pause/resume；`get_event_loop`→运行循环 |
| 后端 #6 | P1 | CORS 通配 + credentials | `app/main.py` | 通配时关闭 credentials |
| 后端 #12 附带 | P2 | `wait_for_help` 忙等轮询 | `session_manager.py` | 改用 `asyncio.Event` + `wait_for` 超时 |

### 关键技术结论
- 经安装 browser-use 0.5.x 核实：step 回调首参为 `browser_state_summary`（含 `screenshot/url/title`），原审查"首参是 AgentState 不含截图"判断有误；但兜底方案双层保险，无论首参是否含截图都正确。
- `BrowserContext.take_screenshot() -> str | None`、`get_current_page() -> Page` 签名与兜底代码一致。

### 仍未处理（非本次范围）
- WebSocket 鉴权（用户要求暂不做）
- P2/P3 工程化：并发会话上限、deep_research 死代码、补测试、依赖锁版本、ESLint/Prettier、any 类型清理、截图双重存储优化、HeaderStatus 重复、import React 冗余等

