# 全景测试平台 V1 — AI Vibecoding 三周实施计划（定稿版）

日期：2026-08-10（v2：已并入架构决策定稿，见 `2026-08-10-panorama-architecture-decisions.md`，拍板 D1A/D2A/D3A/D4A/D5A/D6A + C 全确认）
模式：AI Vibecoding 为主 + 人工审核
工期：3 周（含 1 周缓冲；若资源充足可压到 2.5 周）
权威设计：`specs/2026-08-02-panorama-platform-schema-simplified-v1.md`（最新 schema）、`specs/2026-07-24-normalization-engine-design-v1.md`（归一化引擎）、`specs/2026-08-10-entity-category-management-v1.md`（分类树）、`docs/` 4 份产品文档、`prototype/` 8 页原型、`docs/superpowers/plans/2026-08-10-panorama-architecture-decisions.md`（架构决策定稿）

## 1. 交付范围（8 模块全量可用）

| # | 模块 | 原型 | 数据层 | 后端 API | 前端页面 |
|---|------|------|--------|----------|----------|
| 1 | 业务系统管理 | business-system.html | business_systems | business-systems | BusinessSystems |
| 2 | 录制工作台（Chrome 插件手动采集 + 导入） | manual-recording.html | recording_instances / recording_nodes / recording_media | recordings (import/list/detail) | ManualRecording |
| 3 | 录制管理（归一化预览 + 审核落库） | recording-management.html | + pages/actions/apis/flows（审核落库） | recordings/{id}/normalize, /apply | RecordingManagement |
| 4 | 业务资产（实体库 + 分类树） | entity-library.html | + category_nodes / entity_category_links | entities (pages/actions/apis/flows), categories | EntityLibrary |
| 5 | 发布单 | change-set.html | change_sets / change_set_items / change_set_flows | change-sets (commit/publish/rollback) | ChangeSet |
| 6 | 关系图谱 | relationship-graph.html | graph_edges | graph | RelationshipGraph |
| 7 | 业务影响评估 | impact-analysis.html | 派生查询（flow_versions 基线对比） | impact | ImpactAnalysis |
| 8 | 审计日志 | audit-log.html | audit_logs | audit-logs | AuditLog |

红线（V1 不做）：Action/Api/Page 版本追踪、needs_update 实时推导、3-way merge、navigate/system 主动作、view_signature、断言模型、Component、测试数据模型。

## 2. 开发模式约定：AI Vibecoding + 人工审核

### 2.1 每周节奏
- 每周一：定当周目标（从本计划勾选任务，AI 列出依赖与拆解）。
- 周一~周五：AI 按任务逐项 vibecode，每完成一个任务自测（运行服务 + 调用 API + 前端可点），**小步提交 git**（一个任务一个 commit）。
- 周五：人工审核日（checkpoint）。按 §2.3 清单人工过一遍，发现问题下周一排入。

### 2.2 AI 自测守则（每个任务完成后必做）
1. 后端任务：`uvicorn` 起服务 → curl/httpx 调新端点 → 断言返回结构符合预期。
2. 数据任务：Alembic upgrade → MySQL 建表成功 → 手工插入 1 行验证约束。
3. 前端任务：`npm run dev` → 浏览器点通页面主流程 → 与原型对比交互。
4. 引擎任务：用 `data/` 录制样本跑归一化，人工看输出合理性。
5. 全量：`pytest` 回归（后端）+ `tsc --noEmit`（前端）不新增报错。
6. **测试强制（架构决策 C6）**：发布单并发/回滚/忽略软删/图谱重导等复杂事务任务，**当天必须提交对应 pytest 用例**（TestClient + 独立 MySQL 测试库），不允许"先实现后补测"。

### 2.3 人工审核清单（每周五）
- [ ] 数据库迁移 diff 审查（表结构是否偏离 schema-simplified-v1）。
- [ ] 发布单事务逻辑审查：并发单闸（based_on 校验）、回滚、软删「忽略」三条路径。
- [ ] 归一化规则口径审查：Action 命名、Page 去重（route_pattern）、噪声过滤规则是否合理。
- [ ] 前端页面与 8 页原型逐页对比，交互偏差记录。
- [ ] git log 每任务一个 commit，message 语义清晰。
- [ ] 更新 `docs/superpowers/plans/2026-08-10-*.md`：勾选完成项、记录偏差与决策。

### 2.4 范围保护
- 8 模块全量为目标；若第 3 周中段发现进度落后，**砍单优先级**：审计日志（模块8，仅列表可后置）> 关系图谱增强（模块6 的过滤/布局）> 影响评估对比视图（模块7 的可视化细节）。核心闭环（导入→归一化→资产→发布单→影响评估数据）绝不砍。

## 3. 工程基线（架构决策已定稿，2026-08-10）

| 层 | 选型 | 说明 |
|----|------|------|
| 后端 | Python 3.11+ / FastAPI / SQLAlchemy 2.0 同步 / Alembic / PyMySQL / MySQL 8.0 | **新增**（历史 panorama-station 无此栈，见 D1） |
| 前端 | React 18 / Vite 5 / TS 5 / Tailwind 3.4 / react-router 7 / Zustand / TanStack Query 5 / ECharts | Zustand / TanStack Query / ECharts 为**新增依赖**（D6） |
| 采集 | Chrome 插件（Manifest V3），输出对齐 `data/` 录制样本 JSON 结构 | `extension/` 新建 |
| 归一化 | 规则 + 人工审核（输出 PreviewPackage JSON，不赌全自动） | `app/modules/normalization/` |
| 目录 | 后端 `app/modules/{模块}/`（models→schemas→service→api，新路由前缀 `/api/v1`）；旧 `app/api|core`（browser-use AI 链路）**冻结保留**、移出默认启动路径；前端 `frontend/src/pages` 新增 8 页（旧 Home/Recorder 标记 legacy）；新建 `extension/` | D1A |

**已定稿架构决策（详见 `2026-08-10-panorama-architecture-decisions.md`）**：
- D1A 并行改造 + 旧链路冻结；D2A 纯 REST + 全局统一异常（`{code,message,detail?}`，分页 `{items,total,page,page_size}`）；D3A SQLAlchemy `before_insert/update` 事件自动注入 `business_system_id` + BaseRepository 强制 bs 过滤（禁裸查询）；D4A 发布单事务单事务内完成（FOR UPDATE 锁基线 → 单闸校验 → 基线切换 → 同事务内按基线并集重导 graph_edges）；D5A 配置用 `.env`/pydantic-settings（settings 抽 Provider 接口），**Nacos 后置**（V1 上线前或 V1.1 接入，需排期）；D6A 前端顶部全局业务选择器（Zustand store `businessSystemId`）+ TanStack Query 数据层。

> 决策：采集走 **Chrome 插件手动采集**（非 browser-use AI 录制）。插件采集页与后端导入 API 为 V1 事实源；`panorama-station` 已有的 browser-use Agent 冻结保留（不影响新链路），本期不扩展（D1A）。

## 4. 周计划

### 第 0 阶段：架构与工程基线落地（0.5~1 天，开工前置）

| 任务 | 产出 | AI 做 | 人工审 | 验收 |
|------|------|-------|--------|------|
| 0.1 目录重组落地 | `app/modules/` 骨架 + 旧路由移出默认启动路径 + 前端 8 页目录 + `extension/` 初始化 | 按 D1A 建目录、改 main.py 挂载 `/api/v1`、旧 ws/prompt 路由移出/加开关 | 确认旧链路可冻结、新链路可独立启动 | 新路由 `/api/v1/health` 通，旧路由不阻塞启动 |
| 0.2 工程契约代码化 | settings Provider 接口、统一异常 handler、分页/响应封装、BaseRepository、bs 注入事件 | 按 D2A/D3A/C1-C3 落地基建 | 契约结构 review | 一个示例模块跑通"注入+过滤+统一响应" |

> 说明：本阶段不开发业务功能，只把 D1-D6/C1-C6 变成可执行脚手架。若团队已有脚手架偏好可跳过 0.1，但 0.2 不建议省。

### 第 1 周：数据地基 + 后端骨架 + 采集导入（模块 1、2）

| 任务 | 产出 | AI 做 | 人工审 | 验收 |
|------|------|-------|--------|------|
| 1.1 工程初始化 | MySQL 8.0 本地/容器实例；pyproject 依赖；.env | 写依赖、连接配置、docker-compose（可选） | 确认 MySQL 实例可用 | 后端能连 MySQL，`/health` 通过（配置走 .env Provider，Nacos 后置 D5A） |
| 1.2 数据模型 + 首版迁移 | app/modules/*/models.py（全表）；alembic 首个迁移 | 按 schema-simplified-v1 映射全部表（含生成列唯一索引 route_key/api_key/baseline_key、graph_edges、change_set_flows 复合外键；C2 口径） | 迁移 diff 审查（§2.3） | alembic upgrade 成功，表清单与 §2 schema 一致 |
| 1.3 后端骨架 | main.py 路由挂载、统一响应/错误/分页、deps 注入 Session、BaseRepository | 写骨架 + 通用 CRUD 基类（get_or_404 / soft-delete 过滤 / bs 强制过滤 D3A） | 骨架结构 review | 任一模块 CRUD 端点跑通（纯 REST + 统一异常 D2A） |
| 1.4 业务系统管理（模块1） | business_systems CRUD + 业务选择接口 | 实现 + 测试 | 字段是否含 biz_domain/relation | 创建/编辑/软删/列表通过 |
| 1.5 Chrome 插件 V1 | extension/manifest.json + content script + background | 采集 input/click/select、路由变化（PAGE）、网络请求/响应（API）、导出 JSON（对齐 data/ 样本）；含录制启停 UI | 插件加载测试、导出样本与 data/ 结构对比 | 手工录制一段操作，导出 JSON 字段结构正确 |
| 1.6 录制导入层 | recordings 导入/列表/详情 API；插件 JSON → recording_nodes 解析器 | 写解析器（node_type 映射、htmlSource/V_STORAGE 丢弃、source_node_id 生成；C4 契约先行） | 解析映射表审查 | 导入 data/ 样本成功，节点数=38（样本），API 可查 |
| 1.7 前端壳 | 路由 8 页骨架、Layout（侧边栏 + **全局业务选择器**）、Zustand store、TanStack Query client、Tailwind 主题 | 搭骨架（D6A：顶部业务选择器入全局 store） | 与原型视觉基调对比 | 8 个路由可跳转，布局对齐原型，业务选择器切换全局生效 |
| 1.8 周审 | — | — | §2.3 清单全过 | checkpoint 通过 |

### 第 2 周：核心业务闭环 —— 归一化 + 资产 + 发布单（模块 3、4、5）

| 任务 | 产出 | AI 做 | 人工审 | 验收 |
|------|------|-------|--------|------|
| 2.1 归一化引擎 | app/modules/normalization/（S1-S6 纯函数 + PreviewPackage 内存模型，C5） | 按 normalization-design-v1 实现：噪声过滤 → 上下文绑定 → 实体抽取 → Flow 装配 → 审核标记 → 预览包装配 | 规则口径审查（§2.3） | 用 data/ 样本跑通，PreviewPackage 含候选 pages/actions/apis/flow_candidates |
| 2.2 录制管理后端 | `/api/v1/recordings/{id}/normalize`、`/preview`、`/apply`（审核落库：页面去重 route_pattern、Action 命名 input-xxx/click-xxx、写 pages/actions/apis/flows + source_node_id） | 实现审核落库事务 | 页面去重与 Action 命名审查 | 审核 1 个录制后，资产库出现对应实体 |
| 2.3 录制管理前端 | RecordingManagement 页：节点列表、保留/忽略/改名、预览包渲染、覆盖已有 Flow 交互 | 实现 | 与 recording-management.html 逐项对比 | 可完整走完审核落库流程 |
| 2.4 业务资产后端 | `/api/v1/entities` 四类 CRUD + 分类树 API（category_nodes / entity_category_links，多级 + 多对多挂接） | 实现 | 分类是否不参与版本/发布/图谱（按设计边界） | 实体库列表/详情/分类树联动通过 |
| 2.5 业务资产前端 | EntityLibrary 页：左侧分类树、实体列表、筛选、溯源回链 | 实现 | 与 entity-library.html 对比 | 分类选中联动过滤、实体详情可用 |
| 2.6 发布单后端 | `/api/v1/change-sets` CRUD + change_set_items + change_set_flows；commit / publish / rollback | 实现发布三动作事务：**单事务内完成（D4A）**——FOR UPDATE 锁基线版本行 → 单闸 based_on 校验 → 快照 baseline_before → is_baseline 切换 → audit_logs → **同事务内按全部已发布基线步骤并集重导 graph_edges**；**当天提交并发/回滚/忽略软删专项 pytest（C6）** | **事务与并发路径审查（重点）** | 两发布单并发场景：先发者成功、后发者被拦并提示「作废-重选」；测试用例入库 |
| 2.7 发布单前端 | ChangeSet 页：流程编排、选 Flow 版本、忽略/恢复、发布评审对比、发布/回滚 | 实现 | 与 change-set.html 对比 | 创建→选版本→提交→发布→回滚全链路可点 |
| 2.8 周审 | — | — | §2.3 清单全过 | checkpoint 通过（核心闭环 demo 可走） |

### 第 3 周：可视化 + 影响评估 + 审计 + 集成收口（模块 6、7、8）

| 任务 | 产出 | AI 做 | 人工审 | 验收 |
|------|------|-------|--------|------|
| 3.1 关系图谱后端 | `/api/v1/graph`：任意实体为中心的子图查询（graph_edges 双向索引）、按 context/业务过滤 | 实现查询 | 查询口径审查 | 资产中心节点能返回周边关系 |
| 3.2 关系图谱前端 | RelationshipGraph 页：ECharts 拓扑、节点/关系筛选、双击钻取 | 实现 | 与 relationship-graph.html 对比 | 图渲染、筛选、钻取可用 |
| 3.3 影响评估 | `/api/v1/impact`：Flow 基线 vs 选定版本 diff（§8.3 对比）、受影响 Flow 列表；ImpactAnalysis 页 | 实现 | 对比口径审查 | 发布后能列出受影响 Flow 与差异 |
| 3.4 审计日志 | audit_logs 写入收敛（commit/publish/rollback/实体变更）、列表查询；AuditLog 页 | 实现 | 审计事件覆盖检查 | 全部关键操作有日志、可查 |
| 3.5 集成联调 | 8 页全链路串通：业务选择→录制→导入→归一化→审核落库→资产/图谱/影响→发布单→审计；演示种子数据 | 联调 + 种子脚本 | 端到端 demo 人工走查 | 一个完整业务链路端到端可用 |
| 3.6 质量收口 | pytest 回归（后端关键路径）、tsc --noEmit、README 启动文档、AGENTS.md 更新技术栈段 | 补测试与文档 | 启动文档可行性 | 新人按 README 能起全套 |
| 3.7 周审 + 总结 | — | 写验收报告（对照 8 模块清单 + 架构决策落实核对 D1-D6/C1-C6；**排期 Nacos 接入**（D5A 遗留项）与文档清理（旧模型残留）） | 最终验收 | 8 模块全量可用，偏差与遗留清单存档 |

## 5. 风险与依赖

| 风险 | 影响 | 对策 |
|------|------|------|
| 8 模块 3 周偏紧 | 进度落后 | 按 §2.4 砍单顺序保核心闭环；每周五 checkpoint 实时校准 |
| Chrome 插件采集与样本结构偏差 | 导入解析反复 | 1.5/1.6 任务当天对拍 data/ 样本字段；以样本为契约先行 |
| 发布单并发事务复杂（单闸/回滚/软删） | 数据一致性 bug | 2.6 单独任务 + 人工重点审查 + **当天专项 pytest（C6）** |
| graph_edges 基线重导时机易错 | 图谱残留脏边 | 仅发布动作写 hosts/triggers/initiates（schema §4.7.3），D4A 单事务内重导，测试覆盖「移除实体后发布不再残留」 |
| 依赖的 MySQL / 插件环境缺失 | 卡住 1.1/1.5 | 第 1 周头两天必须把 MySQL 与插件加载跑通，作为硬性 checkpoint |
| 目录并行改造兼容性（新旧链路共存 D1A） | 启动/依赖冲突 | 第 0 阶段 0.1 落地后立即验证新旧路由互不阻塞；browser-use 依赖保留不删 |
| Nacos 接入（D5A 后置） | 上线前配置迁移工作量 | 3.7 排期 V1 上线前或 V1.1 接入；settings 已抽象 Provider 接口，迁移成本可控 |

## 6. 里程碑检查清单

- [ ] 第 0 阶段结束：目录重组 + 工程契约（统一异常/分页/bs 注入/BaseRepository）落地，新旧链路可独立启动
- [ ] 第 1 周结束：MySQL + 全表迁移 + 插件采集 + 导入 API + 8 页前端壳（含全局业务选择器）+ 业务系统管理可用
- [ ] 第 2 周结束：录制→归一化→审核落库→资产/分类→发布单（提交/发布/回滚/并发单闸）核心闭环可 demo
- [ ] 第 3 周结束：关系图谱 + 影响评估 + 审计日志 + 端到端联调 + 验收报告（含架构决策落实核对 + Nacos/文档清理排期），8 模块全量可用
