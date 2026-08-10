# 全景测试平台 V1 — 工程基线与架构决策清单（待拍板）

日期：2026-08-10
用途：`docs/superpowers/plans/2026-08-10-panorama-v1-ai-vibecoding-3week.md` 开工前的架构定案。逐条拍板后，AI 按此契约 Vibecode，避免边做边返工。
关联：权威 schema `specs/2026-08-02-panorama-platform-schema-simplified-v1.md`、分类管理 `specs/2026-08-10-entity-category-management-v1.md`、MySQL+Nacos 决策 `docs/superpowers/plans/2026-07-30-mysql-nacos-adaptation.md`

---

## A. 需拍板决策项（每项附选项与推荐）

### D1 · 目录重组与旧代码处置

现状：`panorama-station/` 是 browser-use AI 录制时代代码——后端 `app/api`（仅 `ws.py`/`prompt.py`）、`app/core`（browser/agent/controller）、`app/config.py`（pydantic-settings）；前端 `frontend/src/pages` 仅 HomePage/RecorderPage；另有 `ui/business-recording-agent.html`、`ai_recording_sequence.html`、`browser-use==0.1.48` 依赖。计划 §3 声称"沿用历史技术选型"，但 V1 实际需要 SQLAlchemy 2.0 / Alembic / PyMySQL（后端）与 Zustand / TanStack Query / ECharts（前端）**全部新增**，`extension/` 目录也不存在。

| 选项 | 方案 | 说明 |
|------|------|------|
| **A（推荐）** | 并行改造 + 旧链路冻结 | 后端 `app/` 下新建 `modules/`（models/schemas/services/api），新路由挂 `/api/v1`；旧 `api`/`core` 保留冻结，旧路由移出默认启动路径（或加开关），`browser-use` 依赖保留不删但不进 V1 启动链路；前端 `frontend/src/pages` 新增 8 页，旧 Home/Recorder 页标记 legacy 保留；新建 `extension/` |
| B | 原地清理改造 | 删除 browser-use/ws/prompt/core 等旧 AI 链路，`app/` 直接重构为新分层 |
| C | 新目录重起 | 新建 `panorama-platform/` 全量新写，`panorama-station/` 归档不动（目录分裂，不推荐） |

### D2 · 后端响应与错误契约

| 选项 | 方案 | 说明 |
|------|------|------|
| **A（推荐）** | 纯 REST + 统一异常处理 | 成功直接返回资源 JSON（200/201），错误由全局 handler 统一为 `{code, message, detail?}`（HTTPException 驱动）；分页返回 `{items, total, page, page_size}` |
| B | 统一包壳 | 所有响应包 `{code, msg, data, meta}`，前端统一解包（多一层心智负担） |

### D3 · ORM 多业务系统隔离机制

要求：所有业务表查询强制 `WHERE business_system_id=?`、写入自动注入、唯一约束含前缀（schema §2.5）。

| 选项 | 方案 | 说明 |
|------|------|------|
| **A（推荐）** | SQLAlchemy 事件 + service 层强制 | `before_insert`/`before_update` 事件自动注入 `business_system_id`（从 request-scoped session 取当前业务系统）；查询统一走 BaseRepository（强制带 bs 条件），禁止裸 `session.query` 跨层 |
| B | 纯手写 | 每个 service 手动传 bs_id，事件与查询封装少（易遗漏，不推荐） |

### D4 · 发布单事务与 graph_edges 重导时序

发布（publish）的关键路径：并发单闸 → 基线切换 → 图谱重导。

| 选项 | 方案 | 说明 |
|------|------|------|
| **A（推荐）** | 单事务内完成 | `SELECT ... FOR UPDATE` 锁该 Flow 基线版本行 → 校验 `based_on == 当前基线` → 快照 `baseline_before` → `is_baseline` 切换 → `change_sets.status='published'` → 写 audit_logs → **同一事务内**按全部已发布 Flow 基线步骤并集重导受影响 Page 的 hosts/triggers/initiates 边（删旧写新）。原子性最好，V1 数据量下性能可接受 |
| B | 事务后异步重导 | 基线切换提交后，图谱重导走后台任务（一致性窗口，需补偿；不推荐 V1） |

### D5 · Nacos 配置中心时机（与 3 周计划冲突项）

2026-07-30 决策：MySQL 8.0 + Nacos 替代 `.env`/pydantic-settings。但 3 周计划任务 1.1 写的是 `.env`。

| 选项 | 方案 | 说明 |
|------|------|------|
| **A（推荐）** | V1 实施期 .env，Nacos 后置 | `settings` 抽象为 Provider 接口（env 实现先行），Nacos 实现在 V1 上线前或 V1.1 接入；3 周计划 1.1 保持 `.env`（注明与 Nacos 决策的衔接） |
| B | 首周直接上 Nacos | 依赖 Nacos 服务端可用性与 Python SDK 成熟度，若环境未就绪会卡住 1.1 硬性 checkpoint |

### D6 · 前端架构与业务选择器位置

| 选项 | 方案 | 说明 |
|------|------|------|
| **A（推荐）** | 全局业务选择器 | 顶部 Header 常驻业务系统下拉（Zustand 全局 store：`businessSystemId`），8 页共享；TanStack Query 负责服务端数据获取/失效，Zustand 只管 UI 与全局态。路由：`/businesses` `/recordings` `/recording-management` `/entities` `/change-sets` `/graph` `/impact` `/audit` |
| B | 页面级选择器 | 各页独立选择业务系统（与"平台无用户体系、按业务系统隔离"的顶层维度不一致，不推荐） |

---

## B. 默认执行约定（如无异议按推荐执行，无需逐条拍板）

| # | 约定 | 内容 |
|---|------|------|
| C1 | 后端分层 | `modules/{module}/`：`models.py`（SQLAlchemy 2.0 Mapped 声明式）→ `schemas.py`（pydantic v2）→ `service.py`（业务/事务）→ `api.py`（路由+依赖注入）；依赖方向 api→service→models，禁止反向 |
| C2 | 模型映射口径 | 全表按简化 schema 映射（business_systems、录制 3 表、图谱 6 表、分类 2 表、发布 3 表、审计 1 表）；生成列唯一索引（pages.route_key、apis.api_key、flow_versions.baseline_key）用 MySQL 生成列；JSON 用原生 JSON 类型；表名列名与 schema 文档一致 |
| C3 | 通用基建 | 统一 CRUD 基类 + soft-delete（`deleted_at IS NULL`）过滤封装 + 分页参数约定 + Alembic 迁移（首个迁移含全表 + 生成列 + 复合外键） |
| C4 | 插件↔导入契约先行 | 以 `data/` 样本 JSON 为契约；`POST /api/v1/recordings/import`（业务系统 + 名称 + 备注 + JSON）；解析时丢弃 htmlSource/V_STORAGE；node_type 映射 api/route/click/input/select/noise |
| C5 | 归一化目录 | `app/modules/normalization/`：S1-S6 纯函数 + PreviewPackage（pydantic 内存模型）；审核落库 `/apply` 事务：页面去重 route_pattern、Action 命名 input-xxx/click-xxx、写 pages/actions/apis/flows + source_node_id |
| C6 | 测试策略 | 复杂事务（发布单并发/回滚/忽略软删/图谱重导）当天必须带 pytest 用例（TestClient + 独立 MySQL 测试库）；前端每个任务 `tsc --noEmit` 无新增报错；周五 §2.3 审核清单不变 |

---

## C. 拍板记录表（2026-08-10 已定稿）

| 项 | 决策 | 备注 |
|----|------|------|
| D1 目录与旧代码 | **A** 并行改造 + 旧链路冻结 | 新建 `app/modules/`，新路由 `/api/v1`；旧 api/core 冻结保留；extension/ 新建 |
| D2 响应契约 | **A** 纯 REST + 统一异常 | 全局 handler 统一 `{code, message, detail?}`；分页 `{items,total,page,page_size}` |
| D3 ORM 隔离 | **A** SQLAlchemy 事件注入 + BaseRepository | before_insert/update 自动注入；查询强制 bs 条件，禁裸查询 |
| D4 发布事务时序 | **A** 单事务内完成 | FOR UPDATE 锁基线 → 单闸校验 → 基线切换 → 同事务内 graph_edges 重导 |
| D5 Nacos 时机 | **A** V1 实施期 .env，Nacos 后置 | settings 抽 Provider 接口；3 周计划 1.1 保持 .env 并注明衔接 |
| D6 前端架构 | **A** 全局业务选择器 | Zustand 全局 store + TanStack Query 数据层；8 路由 |
| B 节 C1-C6 | **全确认** | 分层 / 模型映射 / 基建 / 导入契约 / 归一化目录 / 测试策略按推荐执行 |

> 状态：**已定稿（2026-08-10）**。据此修订 `2026-08-10-panorama-v1-ai-vibecoding-3week.md`（已同步）。
> 遗留项：Nacos 实现在 V1 上线前或 V1.1 接入（D5 的后续动作，需在 V1 收口时排期）。
