# 业务全景平台 — 数据库表结构设计

> 版本 V2.5 | 最后更新 2026-07-31
> V2.5：apis 主表移除 name；api_versions 移除 request_schema / response_schema / headers，新增 method / path / response，query_params 重命名为 request；版本比对按 (method, path, request, response) 四字段

---

## 1. 设计原则

### 1.1 分层隔离

- **原始录制层**：`recording_instances` / `recording_nodes` / `recording_media` — 独立于图谱主表，不直接参与图谱查询。V1 只实现截图，媒体直接关联到事件节点。
- **图谱主层**：`actions` / `action_versions` / `pages` / `page_versions` / `apis` / `api_versions` / `flows` / `flow_versions` — 清洗后的标准实体，每个实体采用**版本中心**模型：主表保存身份和元数据，版本表保存不可变快照；Flow 版本的步骤由 `flow_step_entities` 权威存储，`flow_versions` 只保存版本元数据与溯源信息
- **关系层（§4，V2.8 起实现）**：由 `page_relations` / `action_relations` / `api_relations` 三张主体中心关系表承载实体间因果/关联，关系由录制时序自动派生、直接生效

> **落库时机与去重**：标准实体（`actions` / `pages` / `apis`）**不**在归一化阶段单独持久化「候选」，而是随业务 Flow 的保存一并落库——归一化引擎先产出「实体 + Flow 步骤」的预览包，用户在录制管理中心确认后保存 Flow 时，实体、Flow 及首版快照原子写入；保存时按 `action_key` / `page_key` / `api_key` 去重，已存在则复用、不存在则新建。仅 `flows` 表拥有 `baseline_version_id`（基线概览）；Action / Page / Api 无基线概念；实体间关系（见 §4）由关系表承载，V1 实现。

### 1.2 主键策略

- 所有表使用 `BIGINT AUTO_INCREMENT` 作为内部主键 `id`
- 关键业务对象同时保留可读业务键（`action_key`、`page_key`、`api_key`、`flow_key`）用于外部引用
- 关系表不额外设业务键，仅通过 `id + foreign keys` 定位

### 1.3 枚举值管理

- 所有枚举字段使用 `VARCHAR(32)`，注释中列出允许值
- 新增枚举值需评估向后兼容性

### 1.4 关系表通用字段

> 关系表通用字段（`evidence_type` / `evidence_detail`）随 §4 关系表一并启用，标注每条实体间关系的来源证据（V2.8 起生效；V2.12 去除审核字段）。

### 1.5 版本中心模型

本设计采用**版本中心（version-centric）**模型，去除原子业务概念：

- 所有标准实体（Action / Page / API / Flow）都分为**主表**（保存身份和元数据）和**版本表**（保存不可变快照）
- 标准实体主表通过 `current_version_id` 指向当前最新版本
- 业务 Flow 主表额外通过 `baseline_version_id` 指向**基线版本**：基线版本用于执行、回归测试和变更比对
- 所有版本表均包含 `change_description`、`change_type`、`operator`，记录版本变更信息
- **当前版本以 `current_version_id` 指针为权威字段**：默认指向最新一条版本记录，回滚或手动指定版本时可指向非最新版本（此时「当前版本」与「最新记录」可不一致）
- Flow 是否需要更新（`needs_update`），通过比对 `baseline_version_id` 指向的 `flow_step_entities` 中引用的实体版本与标准实体当前版本**实时推导**得出，**不落库、不在 `flows` 表中维护派生字段**；V2.14 起 `flow_step_entities` 即 Flow 版本的权威步骤存储

- 为提升查询性能，允许从主表权威数据物化**派生索引表**。`flow_step_entities` 虽为权威步骤存储，但属于可从事务中重新生成的派生数据，由主表变更（Flow 版本保存/覆盖/删除）同步维护；**不作为独立权威数据源**（与 `flow_versions` 版本元数据行共同构成 Flow 版本快照）。

Flow 版本快照中的每个步骤必须携带 `entity_version`，确保基线版本稳定复现：

```json
{"step_order": 1, "entity_type": "action", "entity_id": 201, "entity_key": "click-login", "entity_version": "V1.1"}
```

这种设计的好处：

1. Action / Page / API / Flow 都有完整版本历史
2. Flow 基线版本与标准实体版本强关联，可追溯、可复现
3. 变更传播路径清晰：实体版本变更 → 影响哪些 Flow 基线版本 → 推导 needs_update
4. 避免在 `flows` 表中维护派生状态，减少数据不一致风险

代价：

1. 标准实体查询需要 Join 版本表
2. Flow 版本 steps 以 JSON 存储，需要 JSON 索引或辅助查询表优化
3. `needs_update` 需要实时计算或引入物化视图/缓存

---

### 1.6 业务流组合（flow-in-flow）

业务 Flow 的步骤可引用其他业务 Flow（子流），实现流程复用与分层编排：

- `flow_step_entities` 中支持 `entity_type = 'flow'` 的步骤，并携带 `entity_key` + `entity_version` 指向被引用子流的某个版本
- `flows` 增加 `flow_type`（`atomic` = 仅实体步骤 / `composite` = 含子流步骤）
- **嵌套展开**：拓扑图、版本对比、影响面分析、执行时，通过递归查询子流版本的 `flow_step_entities` 展开为扁平的 Action/Page/Api 步骤（每个锁定 `entity_version`），保证可视化与变更传播不遗漏
- **环检测**：编排与保存时禁止循环依赖（A⊃B⊃A）
- **变更传播递归**：子流版本变更时，引用它的父 Flow 同步推导 `needs_update`（向上递归）

## 2. 录制层表

### 2.1 `recording_instances` — 录制实例

用途：保存一次完整录制会话的元信息，是归一化的数据源。**纯事实表**：不含业务归属（biz_code/version 在保存为 Flow 时确认，归属 `flows` 表）、不含状态字段（是否已结束看 `ended_at`；是否已归一化通过 `flow_versions.source_instance_id` 推导）。

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | BIGINT PK AUTO_INCREMENT | 是 | 内部主键 |
| `instance_key` | VARCHAR(64) UNIQUE | 是 | 实例业务键，格式 `rec_{date}_{seq}` |
| `recording_mode` | VARCHAR(16) | 是 | 录制模式：`ai` / `manual` |
| `remark` | VARCHAR(512) | 否 | 录制备注，新建录制时由用户输入，用于说明本次录制目的/场景 |
| `entry_url` | VARCHAR(512) | 否 | 入口 URL，**程序自动识别**：录制开始时自动捕获首个页面完整 URL，无需人工输入，仅作元数据 |
| `noise_count` | INT | 是 | 过滤的噪声事件数量 |
| `operator` | VARCHAR(128) | 是 | 录制操作人 |
| `session_id` | VARCHAR(128) | 是 | 浏览器会话 ID |
| `ended_at` | DATETIME | 否 | 终止/自动封存时间；NULL = 录制中或未结束。超时自动封存：会话断开或 30 分钟无新事件时由后端写入 |
| `duration_ms` | BIGINT | 否 | 录制总时长（毫秒），终止/自动封存时写入 |
| `total_input_tokens` | BIGINT | 否 | AI 录制模式下 LLM 输入 Token 消耗，仅 `recording_mode=ai` 时有值 |
| `total_output_tokens` | BIGINT | 否 | AI 录制模式下 LLM 输出 Token 消耗，仅 `recording_mode=ai` 时有值 |
| `ai_task` | TEXT | 否 | AI 录制模式下用户输入的自然语言任务指令，仅 `recording_mode=ai` 时有值 |
| `ai_optimized_task` | TEXT | 否 | AI 录制模式下 LLM 润色后的可执行指令，仅 `recording_mode=ai` 时有值 |
| `ai_errors` | JSON | 否 | AI 录制模式下的执行错误列表，仅 `recording_mode=ai` 时有值 |
| `created_at` | DATETIME | 是 | 创建时间（点击「开始」即创建实例行） |
| `updated_at` | DATETIME | 是 | 更新时间 |

索引：

- `UNIQUE KEY uk_instance_key (instance_key)`
- `KEY idx_operator (operator)`
- `KEY idx_created_at (created_at)`

### 2.2 `recording_nodes` — 录制事件节点

用途：保存一次录制中的所有事件节点，归一化后此表数据不删除，作为审计追溯。

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | BIGINT PK AUTO_INCREMENT | 是 | 内部主键 |
| `instance_id` | BIGINT | 是 | 所属录制实例 ID，引用 `recording_instances.id` |
| `node_order` | INT | 是 | 节点在录制时间线中的顺序，从 1 递增 |
| `node_type` | VARCHAR(16) | 是 | 节点类型：`api` / `route` / `click` / `input` / `select` / `noise` |
| `http_method` | VARCHAR(16) | 否 | HTTP 方法，仅 node_type=api 时有值 |
| `path` | VARCHAR(512) | 否 | 请求路径或路由路径（相对 `base_url`） |
| `base_url` | VARCHAR(512) | 否 | 事件发生时页面/API 的基础 URL（协议+主机），程序自动捕获；用于推导 `page_versions.base_url` 与 API 完整 URL |
| `element_selector` | VARCHAR(512) | 否 | CSS 选择器，仅 click/input/select 时有值 |
| `element_text` | VARCHAR(512) | 否 | 元素文本内容 |
| `element_tag` | VARCHAR(64) | 否 | 元素标签名（div/button/input 等） |
| `element_title` | VARCHAR(512) | 否 | 元素 title 属性 |
| `label_text` | VARCHAR(512) | 否 | 关联 label 文本，仅 input/select 时有值，辅助生成 `input_binding` |
| `locator_candidates` | JSON | 否 | 元素定位器候选列表（如 data-trace-id / data-testid / css / text），用于生成 `action_versions.fallback_locators` 与 `locator_strategy` |
| `page_title` | VARCHAR(512) | 否 | 页面跳转节点的页面标题（`node_type=route/page`），用于生成 `page_versions.name` |
| `trace_id` | VARCHAR(128) | 否 | data-trace-id 属性值 |
| `timestamp_ms` | BIGINT | 是 | 事件时间戳（毫秒） |
| `is_excluded` | TINYINT(1) DEFAULT 0 | 是 | 是否被流水修正排除（1=已剔除，不参与归一化） |
| `created_at` | DATETIME | 是 | 创建时间 |

索引：

- `KEY idx_instance_id (instance_id)`
- `KEY idx_node_order (instance_id, node_order)`
- `KEY idx_timestamp (instance_id, timestamp_ms)`
- `KEY idx_node_type (node_type)`

### 2.3 `recording_media` — 截图媒体

用途：保存录制过程中与事件节点关联的截图文件元信息。V1 只实现截图，媒体即截图。

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | BIGINT PK AUTO_INCREMENT | 是 | 内部主键 |
| `node_id` | BIGINT | 是 | 关联的录制事件节点 ID，引用 `recording_nodes.id` |
| `instance_id` | BIGINT | 是 | 所属录制实例 ID（冗余，用于快速过滤） |
| `media_type` | VARCHAR(16) | 是 | 媒体类型：`screenshot` |
| `file_path` | VARCHAR(1024) | 是 | 截图文件存储路径 |
| `timestamp_ms` | BIGINT | 是 | 截图时间戳，与录制事件时间戳对齐 |
| `trigger_type` | VARCHAR(32) | 是 | 截图触发类型：`route_change` / `click_complete`（V1 仅两档，不采集 `page_load`） |
| `annotation` | VARCHAR(512) | 否 | 自动生成的截图标注描述 |
| `file_size` | BIGINT | 是 | 截图文件大小（字节） |
| `created_at` | DATETIME | 是 | 创建时间 |

索引：

- `KEY idx_node_id (node_id)`
- `KEY idx_instance_id (instance_id)`
- `KEY idx_timestamp (instance_id, timestamp_ms)`

---

## 3. 图谱主层表

### 3.1 `actions` — 标准动作

用途：保存标准动作元数据，并指向当前版本。

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | BIGINT PK AUTO_INCREMENT | 是 | 内部主键 |
| `biz_code` | VARCHAR(64) | 否 | 主属业务标识，用于实体库按业务筛选（治理域 PRD-F-091） |
| `module` | VARCHAR(64) | 否 | 所属业务模块，用于实体库按模块归类 |
| `tags` | JSON | 否 | 标签数组，如 `["登录","核心流程"]`，用于实体库标签筛选与全局搜索 |
| `source_instance_ids` | JSON | 是 | 来源录制实例 ID 列表 |
| `created_at` | DATETIME | 是 | 创建时间 |
| `updated_at` | DATETIME | 是 | 更新时间 |

索引：

- `KEY idx_biz_module (biz_code, module)`

### 3.2 `action_versions` — 标准动作版本

用途：保存标准动作的每个版本，每行是一个不可变快照，包含定位器、描述、所属页面等可变更属性。

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | BIGINT PK AUTO_INCREMENT | 是 | 内部主键 |
| `action_id` | BIGINT | 是 | 所属动作 ID |
| `version` | VARCHAR(32) | 是 | 版本号，格式 `V{major}.{minor}` |
| `action_type` | VARCHAR(16) | 是 | 动作类型：`input` / `click` / `select` |
| `description` | TEXT | 否 | 动作业务含义和前置条件说明 |
| `input_binding` | VARCHAR(128) | 否 | 语义输入槽位名，仅 `input` / `select` 类型有值，如 `asset_code`、`asset_status`，支撑 Robot Framework 测试数据绑定 |
| `locator_strategy` | VARCHAR(32) | 是 | 元素定位策略：`data-trace-id` / `css` / `xpath` / `mixed` |
| `locator_value` | VARCHAR(1024) | 是 | 定位器值 |
| `fallback_locators` | JSON | 否 | 降级定位器列表 |
| `page_id` | BIGINT | 否 | 所属标准页面 ID，引用 `pages.id`，可空（跨页面动作） |
| `example_media_ids` | JSON | 否 | 代表性截图 ID 列表，引用 `recording_media.id`，用于实体库展示 |
| `change_description` | TEXT | 否 | 变更说明 |
| `operator` | VARCHAR(128) | 是 | 操作人 |
| `created_at` | DATETIME | 是 | 创建时间 |

索引：

- `KEY idx_action_id (action_id)`
- `UNIQUE KEY uk_action_version (action_id, version)`

### 3.3 `pages` — 标准页面

用途：保存标准页面元数据，并指向当前版本。

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | BIGINT PK AUTO_INCREMENT | 是 | 内部主键 |
| `biz_code` | VARCHAR(64) | 否 | 主属业务标识，用于实体库按业务筛选（治理域 PRD-F-091） |
| `module` | VARCHAR(64) | 否 | 所属业务模块，用于实体库按模块归类 |
| `tags` | JSON | 否 | 标签数组，用于实体库标签筛选与全局搜索 |
| `source_instance_ids` | JSON | 是 | 来源录制实例 ID 列表 |
| `created_at` | DATETIME | 是 | 创建时间 |
| `updated_at` | DATETIME | 是 | 更新时间 |

> 关联字段说明：页面与 Action/API 的触发、承载、发起关系不再内嵌于版本表，统一由 §4 的 `page_relations` / `action_relations` / `api_relations` 关系表存储（以 page 为 `page_relations` 主体）。查询当前关联时直接扫描关系表，无需审核过滤。

索引：

- `UNIQUE KEY uk_page_key (page_key)`
- `KEY idx_current_version_id (current_version_id)`
- `KEY idx_biz_module (biz_code, module)`

### 3.4 `page_versions` — 标准页面版本

用途：保存标准页面的每个版本，每行是一个不可变快照，包含 base_url、route_pattern、title 等可变更属性。

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | BIGINT PK AUTO_INCREMENT | 是 | 内部主键 |
| `page_id` | BIGINT | 是 | 所属页面 ID |
| `version` | VARCHAR(32) | 是 | 版本号，格式 `V{major}.{minor}` |
| `base_url` | VARCHAR(512) | 是 | 页面所属系统的基础 URL，如 `https://asset.example.com` |
| `route_pattern` | VARCHAR(512) | 是 | 路由模式（相对 base_url 的路径），支持通配符 |
| `title` | VARCHAR(512) | 否 | HTML 页面标题（document.title），录制时自动采集，用于辅助识别和回归验证 |
| `example_media_ids` | JSON | 否 | 代表性截图 ID 列表，引用 `recording_media.id`，用于实体库展示 |
| `change_description` | TEXT | 否 | 变更说明 |
| `operator` | VARCHAR(128) | 是 | 操作人 |
| `created_at` | DATETIME | 是 | 创建时间 |

索引：

- `KEY idx_page_id (page_id)`
- `UNIQUE KEY uk_page_version (page_id, version)`

说明：

- `base_url` + `route_pattern` 拼接成页面的完整 URL
- 由于一次录制可能跨多个业务系统，每个页面有自己的 `base_url`
- V1 直接记录录制时观察到的 `base_url`；多环境映射可在后续通过环境配置增强

### 3.5 `apis` — 标准 API

用途：保存标准 API 身份与元数据，并指向当前版本。`method` + `path_pattern` 作为 API 身份指纹保留在主表，可变更属性（request / response 等）存入 `api_versions`。

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | BIGINT PK AUTO_INCREMENT | 是 | 内部主键 |
| `api_key` | VARCHAR(128) UNIQUE | 是 | 稳定接口业务键 |
| `method` | VARCHAR(16) | 是 | HTTP 请求方法 |
| `path_pattern` | VARCHAR(512) | 是 | API 路径模式，支持路径参数占位符 `{param}` |
| `current_version_id` | BIGINT | 否 | 当前版本 ID，引用 `api_versions.id` |
| `biz_code` | VARCHAR(64) | 否 | 主属业务标识，用于实体库按业务筛选（治理域 PRD-F-091） |
| `module` | VARCHAR(64) | 否 | 所属业务模块，用于实体库按模块归类 |
| `tags` | JSON | 否 | 标签数组，用于实体库标签筛选与全局搜索 |
| `source_instance_ids` | JSON | 是 | 来源录制实例 ID 列表 |
| `created_at` | DATETIME | 是 | 创建时间 |
| `updated_at` | DATETIME | 是 | 更新时间 |

> 关联字段说明：API 与 Action/Page 的触发、发起关系不再内嵌于版本表，统一由 §4 的 `page_relations` / `action_relations` / `api_relations` 关系表存储（以 api 为 `api_relations` 主体）。查询当前关联时直接扫描关系表，无需审核过滤。

索引：

- `UNIQUE KEY uk_api_key (api_key)`
- `KEY idx_method_path (method, path_pattern(255))`
- `KEY idx_current_version_id (current_version_id)`
- `KEY idx_biz_module (biz_code, module)`

### 3.6 `api_versions` — 标准 API 版本

用途：保存标准 API 的每个版本，每行是一个不可变快照，包含 method、path、request、response 等可变更属性。版本比对按 `(method, path, request, response)` 四个字段判断是否发生实质性变更。

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | BIGINT PK AUTO_INCREMENT | 是 | 内部主键 |
| `api_id` | BIGINT | 是 | 所属 API ID |
| `version` | VARCHAR(32) | 是 | 版本号，格式 `V{major}.{minor}` |
| `method` | VARCHAR(16) | 是 | HTTP 请求方法（GET / POST / PUT / DELETE 等） |
| `path` | VARCHAR(512) | 是 | API 请求路径（原始观测路径，不支持路径参数占位符） |
| `description` | TEXT | 否 | API 业务描述 |
| `request` | JSON | 否 | 请求定义：含 query 参数、请求体结构等 |
| `response` | JSON | 否 | 响应体结构描述 |
| `example_media_ids` | JSON | 否 | 代表性截图 ID 列表，引用 `recording_media.id`，用于实体库展示 |
| `change_description` | TEXT | 否 | 变更说明 |
| `operator` | VARCHAR(128) | 是 | 操作人 |
| `created_at` | DATETIME | 是 | 创建时间 |

> **版本比对规则**：API 版本是否发生实质性变更，仅比较 `(method, path, request, response)` 四个字段。其他字段（`description`、`example_media_ids` 等）变化不视为版本变更。`path` 为原始观测路径，不做参数化/占位符处理。

索引：

- `KEY idx_api_id (api_id)`
- `UNIQUE KEY uk_api_version (api_id, version)`
- `KEY idx_method_path (method, path(255))`

### 3.7 `flows` — 业务 Flow

用途：保存业务 Flow 元数据，指向当前版本和基线版本。

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | BIGINT PK AUTO_INCREMENT | 是 | 内部主键 |
| `name` | VARCHAR(255) | 是 | 业务 Flow 名称 |
| `biz_code` | VARCHAR(64) | 是 | 所属业务标识 |
| `description` | TEXT | 否 | 业务 Flow 说明 |
| `flow_type` | VARCHAR(16) | 是 | 流类型：`atomic`（仅含 action/page/api 步骤）/ `composite`（含子 flow 步骤） |
| `current_version_id` | BIGINT | 否 | 当前版本 ID，引用 `flow_versions.id` |
| `baseline_version_id` | BIGINT | 否 | 基线版本 ID，引用 `flow_versions.id`，执行和回归测试以基线版本为准 |
| `source_instance_id` | BIGINT | 是 | 来源录制实例 ID |
| `created_at` | DATETIME | 是 | 创建时间 |
| `updated_at` | DATETIME | 是 | 更新时间 |

索引：

- `KEY idx_biz_code (biz_code)`
- `KEY idx_current_version_id (current_version_id)`
- `KEY idx_baseline_version_id (baseline_version_id)`

### 3.8 `flow_versions` — 业务 Flow 版本

用途：保存业务 Flow 的每个版本，每行是版本元数据与溯源信息的不可变快照。Flow 版本的实际步骤序列由 `flow_step_entities` 表权威存储，二者共同构成完整的 Flow 版本快照。

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | BIGINT PK AUTO_INCREMENT | 是 | 内部主键 |
| `flow_id` | BIGINT | 是 | 所属业务 Flow ID |
| `version` | VARCHAR(32) | 是 | 版本号，格式 `V{major}.{minor}` |
| `change_description` | TEXT | 否 | 变更说明 |
| `source_instance_id` | BIGINT | 否 | 来源录制实例 ID，引用 `recording_instances.id`；由录制实例编排保存（新增 Flow 或覆盖现有 Flow）生成版本时记录，用于溯源该版本来自哪次录制；手动编排产生的版本可为空 |
| `operator` | VARCHAR(128) | 是 | 操作人 |
| `created_at` | DATETIME | 是 | 创建时间 |

索引：

- `KEY idx_flow_id (flow_id)`
- `UNIQUE KEY uk_flow_version (flow_id, version)`

说明：

- 版本行不保存步骤 JSON；读取步骤序列时，按 `flow_version_id` 查询 `flow_step_entities` 并按 `step_order` 排序。
- 子流引用步骤在 `flow_step_entities` 中以 `entity_type='flow'` 存储；需要完整执行序列时，通过递归查询子流版本的 `flow_step_entities` 展开。
- 需避免循环引用（如 Flow A → Flow B → Flow A），在创建版本时校验。

---

### 3.9 `flow_step_entities` — Flow 步骤表（权威存储）

用途：保存业务 Flow 每个版本的直接步骤序列。每行代表一个步骤，按 `step_order` 排序后即为该 Flow 版本的权威步骤快照。需要展示或执行时，从本表读取顶层步骤；遇到 `entity_type='flow'` 的子流引用步骤时，递归查询子流版本的 `flow_step_entities` 展开内部步骤。

本表支撑：

- Flow 详情页/执行平台读取步骤序列
- 某个实体被哪些 Flow / 哪些版本使用
- 某个基线 Flow 版本是否引用了非最新版本的实体（`needs_update` 推导）
- 实体引用计数（`ref_count` 实时计算）
- 按业务/模块筛选 Flow 时快速过滤包含指定实体的 Flow

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | BIGINT PK AUTO_INCREMENT | 是 | 内部主键 |
| `flow_version_id` | BIGINT | 是 | 所属 Flow 版本 ID，引用 `flow_versions.id` |
| `flow_id` | BIGINT | 是 | 所属 Flow 主表 ID，引用 `flows.id`，冗余用于快速按 Flow 聚合 |
| `step_order` | INT | 是 | 步骤在 Flow 版本中的顺序，从 1 递增 |
| `entity_type` | VARCHAR(16) | 是 | 实体类型：`action` / `page` / `api` / `flow` |
| `entity_id` | BIGINT | 是 | 实体 ID，引用 `actions.id` / `pages.id` / `apis.id` / `flows.id` |
| `entity_key` | VARCHAR(128) | 是 | 实体业务键，如 `login-page` / `input-username`，便于展示和 API 返回 |
| `entity_version` | VARCHAR(32) | 是 | 实体版本号，如 `V1.0` |
| `source_node_id` | BIGINT | 否 | 来源录制节点 ID，引用 `recording_nodes.id`；用于关联截图（`recording_media.node_id`）和回查录制时序 |
| `created_at` | DATETIME | 是 | 创建时间 |

索引：

- `KEY idx_flow_version (flow_version_id, step_order)` — 按 Flow 版本快速列出步骤
- `KEY idx_entity (entity_type, entity_id, entity_version)` — 按实体快速反查被哪些 Flow 使用
- `KEY idx_flow_entity (flow_id, entity_type, entity_id)` — 按 Flow 聚合统计实体引用
- `UNIQUE KEY uk_flow_step_entity (flow_version_id, step_order, entity_type, entity_id)` — 防止同一版本内步骤重复

维护规则：

1. **保存/覆盖 Flow 版本**：在事务内先 `DELETE FROM flow_step_entities WHERE flow_version_id = ?`，再按编排顺序写入新的步骤行。
2. **子流引用**：`entity_type='flow'` 的步骤作为普通步骤写入；不预先展开子流内部步骤。
3. **循环引用检测**：保存含子流引用的复合流时，递归检测循环依赖（A→B→A），禁止保存含环的 Flow 版本。
4. **子流版本变更**：子流版本更新后，引用该子流的父 Flow 版本在下次读取或 `needs_update` 推导时，通过递归查询自动感知；无需级联刷新父 Flow 的 `flow_step_entities` 行。
5. **删除 Flow 版本**：同步删除 `flow_step_entities` 中所有 `flow_version_id = ?` 的行。

典型查询示例：

```sql
-- 查询 Flow 版本的步骤序列（顶层步骤，按 step_order 排序）
SELECT step_order, entity_type, entity_id, entity_key, entity_version, source_node_id
FROM flow_step_entities
WHERE flow_version_id = 1001
ORDER BY step_order;

-- 查询哪些 Flow 使用了 action_id = 201
SELECT DISTINCT f.flow_key, f.biz_code
FROM flow_step_entities fse
JOIN flow_versions fv ON fv.id = fse.flow_version_id
JOIN flows f ON f.id = fv.flow_id
WHERE fse.entity_type = 'action'
  AND fse.entity_id = 201;

-- 查询基线 Flow 版本中引用了 action 201 但版本不是当前版本的 Flow（needs_update 推导）
SELECT DISTINCT f.flow_key
FROM flow_step_entities fse
JOIN flow_versions fv ON fv.id = fse.flow_version_id
JOIN flows f ON f.id = fv.flow_id
WHERE f.baseline_version_id = fv.id
  AND fse.entity_type = 'action'
  AND fse.entity_id = 201
  AND fse.entity_version != (
      SELECT av.version
      FROM action_versions av
      JOIN actions a ON a.current_version_id = av.id
      WHERE a.id = 201
  );

-- 统计 action 201 被多少个 Flow 引用（去重 Flow）
SELECT COUNT(DISTINCT fse.flow_id) AS ref_count
FROM flow_step_entities fse
WHERE fse.entity_type = 'action'
  AND fse.entity_id = 201;
```

---

## 4. 关系层表（实体间关联，V2.8 起实现）

> **V2.8 调整（2026-07-27）**：实体间关联不再内嵌于 `page_versions` / `action_versions` / `api_versions`（见 §3.2/3.4/3.6 字段移除），改为由下列三张**主体中心（subject-centric）**关系表统一承载。原 §4 规划的 6 张关系表（`page_api_relations` / `action_api_relations` / `action_page_relations` / `api_page_trigger_relations` / `page_action_host_relations` / `api_call_chains`）整合为 3 张，以主体实体为中心存储多行关系。
>
> **设计动机**：
> 1. 内嵌关联字段是录制时序的派生量，违反 §1.5「派生状态不落库」；
> 2. 单值字段（如 `triggered_by_action_id`）对跨 Flow 复用的共享实体语义错误，列表字段（如 `contains_action_ids`）会随复用无限膨胀；
> 3. 关系表多行结构天然支持「一实体对多关系」，并携带来源溯源（录制实例 / Flow 版本）与审核状态（§1.4 通用字段），解决原 §4「置信度易误导」的顾虑。

### 4.1 关系类型与归属

每条关系以**主体（subject）实体**为中心存一行，逆关系由查询得出，不重复存储：

| 关系表 | 主体外键 | relation_type | 客体（object_entity_type / id） | 对应原内嵌字段 |
|--------|----------|---------------|-------------------------------|----------------|
| `page_relations` | `page_id` | `hosts` | action | `page_versions.contains_action_ids` |
| `page_relations` | `page_id` | `initiates` | api | `page_versions.initiates_api_ids` |
| `action_relations` | `action_id` | `enters_page` | page | `page_versions.triggered_by_action_id` |
| `action_relations` | `action_id` | `triggers` | api | `action_versions.triggered_api_ids` / `api_versions.triggered_by_action_id` |
| `api_relations` | `api_id` | `api_redirect` | page | `page_versions.triggered_by_api_id` / `api_versions.initiated_by_page_id` |

> 例：`action_relations` 一行 `{action_id:203, relation_type:triggers, object_entity_type:api, object_entity_id:301}` 同时涵盖「action 触发 api」与「api 由 action 触发」两个视角，逆关系通过交换主体/客体查询得到。

### 4.2 关系表通用字段（三表共用）

除各表自身主体外键（`page_id` / `action_id` / `api_id`）外，三张表共用以下字段（含 §1.4 通用字段）：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | BIGINT PK AUTO_INCREMENT | 是 | 内部主键 |
| `relation_type` | VARCHAR(32) | 是 | 关系类型：`hosts` / `initiates` / `enters_page` / `triggers` / `api_redirect` |
| `subject_version_id` | BIGINT | 否 | 主体版本 ID，引用主体对应版本表主键（`page_relations`→`page_versions.id`、`action_relations`→`action_versions.id`、`api_relations`→`api_versions.id`），可设 FK 约束；查询当前关系时按主体 `current_version_id` 过滤 |
| `object_entity_type` | VARCHAR(16) | 是 | 客体实体类型：`page` / `action` / `api` |
| `object_entity_id` | BIGINT | 是 | 客体实体 ID |
| `object_version_id` | BIGINT | 否 | 客体版本 ID，按 `object_entity_type` 多态引用对应版本表主键（`page`→`page_versions.id`、`action`→`action_versions.id`、`api`→`api_versions.id`），多态引用不设 FK 约束 |
| `source_flow_version_id` | BIGINT | 否 | 观测来源 Flow 版本，引用 `flow_versions.id`；手动标注可为空 |
| `source_instance_id` | BIGINT | 否 | 观测来源录制实例，引用 `recording_instances.id`；手动标注可为空 |
| `evidence_type` | VARCHAR(32) | 是 | 证据类型：`auto_recorded`（录制时序自动派生）/ `manual`（UI 手动标注） |
| `evidence_detail` | TEXT | 否 | 证据详情，如自动派生的时序上下文描述 |
| `operator` | VARCHAR(128) | 是 | 操作人 |
| `created_at` | DATETIME | 是 | 创建时间 |

### 4.3 `page_relations` — 页面关系

用途：以 page 为主体存储其与 Action（承载/hosts）、API（发起/initiates）的关系。

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `page_id` | BIGINT | 是 | 主体页面 ID，引用 `pages.id` |
| （通用字段） | — | — | 同 §4.2 |

索引：

- `KEY idx_pr_subject (page_id, relation_type)`
- `KEY idx_pr_object (object_entity_type, object_entity_id)`

- `UNIQUE KEY uk_pr_versioned (page_id, subject_version_id, relation_type, object_entity_type, object_entity_id, source_flow_version_id)`

### 4.4 `action_relations` — 动作关系

用途：以 action 为主体存储其与 Page（进入/enters_page）、API（触发/triggers）的关系。

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `action_id` | BIGINT | 是 | 主体动作 ID，引用 `actions.id` |
| （通用字段） | — | — | 同 §4.2 |

索引：

- `KEY idx_ar_subject (action_id, relation_type)`
- `KEY idx_ar_object (object_entity_type, object_entity_id)`
- `UNIQUE KEY uk_ar_versioned (action_id, subject_version_id, relation_type, object_entity_type, object_entity_id, source_flow_version_id)`

### 4.5 `api_relations` — 接口关系

用途：以 api 为主体存储其与 Page（重定向/api_redirect）的关系。

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `api_id` | BIGINT | 是 | 主体接口 ID，引用 `apis.id` |
| （通用字段） | — | — | 同 §4.2 |

索引：

- `KEY idx_apr_subject (api_id, relation_type)`
- `KEY idx_apr_object (object_entity_type, object_entity_id)`
- `UNIQUE KEY uk_apr_versioned (api_id, subject_version_id, relation_type, object_entity_type, object_entity_id, source_flow_version_id)`

### 4.6 关系派生与去重

- **自动派生**：归一化保存 Flow 时，依据 `recording_nodes` 时序（`node_order` / `timestamp_ms`）与 `flow_step_entities.source_node_id` 推导实体间关系，批量写入三张关系表，`evidence_type=auto_recorded`，并回填 `source_instance_id` / `source_flow_version_id`、`subject_version_id` / `object_version_id`。
- **手动标注**：用户在图谱 UI 手动添加/修正的关系，`evidence_type=manual`，`source_flow_version_id` / `source_instance_id` 为空。
- **去重**：相同 `(主体外键, subject_version_id, relation_type, object_entity_type, object_entity_id, source_flow_version_id)` 不重复插入；同一 Flow 版本多次观测到同一关系不会重复写入，但不同 Flow 版本观测到同一关系时**各存一行**，保留观测来源追溯。`source_flow_version_id` 为空的记录（手动标注）与有来源的记录互不覆盖。
- **实时查询**：拓扑可视化与影响面分析直接取 `subject_version_id` 等于主体 `current_version_id` 的行，如需去重按实体关系字段加 `DISTINCT`；历史版本关系通过 `subject_version_id` 保留，用于 Flow 版本回滚与审计。
- **关系更新**：当新 Flow 版本引入新观测到同一关系时，按 `source_flow_version_id` 写入新行，不覆盖旧版本的行。旧版本关系行保留，用于还原历史 Flow 版本的快照。若某版本关系未再被任何 Flow 版本引用，可异步标记为 `archived`（后续扩展），V1 通过版本过滤即可忽略。
- **变更传播**：实体版本变更（§1.5 needs_update）通过 `flow_step_entities` 中引用的实体版本比对推导，关系表不维护派生状态。

#### 4.6.1 关系表写入时机

关系表不是每次实体变更都写入，只在以下场景产生/更新：

1. **业务 Flow 首次保存（归一化落库）**
   - 归一化引擎根据 `recording_nodes` 时序与 `flow_step_entities.source_node_id` 推导 Page ↔ Action / Page ↔ Api / Action ↔ Api 关系，批量写入三张关系表。
   - `evidence_type = 'auto_recorded'`；`source_flow_version_id` / `source_instance_id` 记录来源。
   - 同一事务内与 Flow 版本、实体版本、`flow_step_entities` 原子写入。

2. **业务 Flow 版本覆盖/更新**
   - 新 Flow 版本保存时，若引入主体实体新版本，按新 `subject_version_id` upsert 关系行。
   - 旧版本关系行不删除，保留历史快照语义。
   - 已有关系在新录制中再次被观测到，仅更新 `source_*` 和 `evidence_detail`。

3. **用户在图谱 UI 手动标注/修正**
   - 用户手动添加、修改或删除关系时写入，`evidence_type = 'manual'`。
   - `source_flow_version_id` / `source_instance_id` 为空；由 `operator` 记录操作人。

4. **不需要写入的情况**
   - Action / Page / Api 单独创建或更新版本，但无对应录制时序/Flow 步骤时，不自动产生关系。
   - 实体当前版本切换（如回滚）只改变 `current_version_id`，不触发关系表写入；查询时按当前版本过滤即可。
   - `needs_update` 等派生状态由 `flow_step_entities` 实时推导，不落库到关系表。

> 一句话：关系表只写“观测/标注到的关系事实”，不写“实体单独变更”或“派生状态”。

### 4.7 关系表查询模式与版本变化示例

三张关系表以主体实体版本为中心，所有查询都需带上 `subject_version_id` / `object_version_id`，以区分同一实体不同版本的关系。

**表关联图**

```text
┌──────────────────┐
│ recording_nodes  │  ← 只采事实，不记录 request/response/input value
│  id              │
│  instance_id     │
│  node_order      │
│  timestamp_ms    │
│  base_url        │
│  path            │
│  element_*       │
│  label_text      │
│  locator_candidates │
│  page_title      │
└────────┬─────────┘
         │
         ▼
┌──────────────────────────────────────────────────────────────┐
│  pages / actions / apis（主表：身份 + current_version_id）     │
│  page_versions / action_versions / api_versions（版本表）        │
└────────┬─────────────────┬─────────────────┬─────────────────┘
         │                 │                 │
         ▼                 ▼                 ▼
   ┌──────────────┐  ┌──────────────┐  ┌──────────────┐
   │page_relations│  │action_relations│  │ api_relations│
   │  page_id     │  │  action_id    │  │  api_id      │
   │  relation_type│  │  relation_type│  │  relation_type│
   │  object_*    │  │  object_*     │  │  object_*    │
   │  subject_version_id │  subject_version_id │  subject_version_id │
   └──────────────┘  └──────────────┘  └──────────────┘
```

**典型查询（自然语言描述）**


- **查询 Page 当前版本**：在 `pages` 表按 `page_key` 找到页面，用其 `current_version_id` 关联 `page_versions` 表，读取 `version` 字段即可得到当前版本号。

- **查询 Page 内有哪些 Action**：在 `page_relations` 表中筛选 `page_id = :page_id`、`subject_version_id = pages.current_version_id`、`relation_type = 'hosts'` 且 `object_entity_type = 'action'` 的行；再关联 `actions` 表取得这些 Action 的 `action_key`。

- **查询 Page 自动发起哪些 Api**：在 `page_relations` 表中筛选 `page_id = :page_id`、`subject_version_id = pages.current_version_id`、`relation_type = 'initiates'` 且 `object_entity_type = 'api'` 的行；再关联 `apis` 表取得这些 Api 的 `api_key`。

- **查询哪个 Action 触发了 Api**：在 `action_relations` 表中筛选 `relation_type = 'triggers'`、`object_entity_type = 'api'`、`object_entity_id = :api_id` 的行；要求 `subject_version_id = actions.current_version_id`；再关联 `actions` 表取得触发 Action 的 `action_key`。

- **查询哪个 Action 进入了 Page**：在 `action_relations` 表中筛选 `relation_type = 'enters_page'`、`object_entity_type = 'page'`、`object_entity_id = :page_id` 且 `object_version_id = :page_version_id` 的行；要求 `subject_version_id = actions.current_version_id`；再关联 `actions` 表取得触发进入的 Action 的 `action_key`。

- **查询哪个 Api 触发了 Page 跳转**：在 `api_relations` 表中筛选 `relation_type = 'api_redirect'`、`object_entity_type = 'page'`、`object_entity_id = :page_id` 且 `object_version_id = :page_version_id` 的行；要求 `subject_version_id = apis.current_version_id`；再关联 `apis` 表取得触发跳转的 Api 的 `api_key`。

**SQL 示例：查询 Page 下的所有 Action 与 Api**

```sql
-- 查询某 Page 当前版本下承载的 Action（hosts）
SELECT DISTINCT a.action_key, a.name AS action_name, pv.version, av.action_type, av.input_binding, av.locator_strategy, av.locator_value
FROM page_relations pr
JOIN pages p ON p.id = pr.page_id
JOIN page_versions pv ON pv.id = p.current_version_id
JOIN actions a ON a.id = pr.object_entity_id
JOIN action_versions av ON av.id = a.current_version_id
WHERE p.id = 101
  AND pr.subject_version_id = p.current_version_id
  AND pr.relation_type = 'hosts'
  AND pr.object_entity_type = 'action';

-- 查询某 Page 当前版本下自动发起的 Api（initiates）
SELECT DISTINCT api.api_key, api.method, api.path_pattern, pv.version
FROM page_relations pr
JOIN pages p ON p.id = pr.page_id
JOIN page_versions pv ON pv.id = p.current_version_id
JOIN apis api ON api.id = pr.object_entity_id
JOIN api_versions av ON av.id = api.current_version_id
WHERE p.id = 101
  AND pr.subject_version_id = p.current_version_id
  AND pr.relation_type = 'initiates'
  AND pr.object_entity_type = 'api';

-- 合并查询：某 Page 当前版本下的所有 Action 与 Api
SELECT DISTINCT 'action' AS entity_type, a.action_key AS entity_key, a.name AS entity_name, pv.version, av.action_type AS extra
FROM page_relations pr
JOIN pages p ON p.id = pr.page_id
JOIN page_versions pv ON pv.id = p.current_version_id
JOIN actions a ON a.id = pr.object_entity_id
JOIN action_versions av ON av.id = a.current_version_id
WHERE p.id = 101
  AND pr.subject_version_id = p.current_version_id
  AND pr.relation_type = 'hosts'
  AND pr.object_entity_type = 'action'

UNION ALL

SELECT DISTINCT 'api' AS entity_type, api.api_key AS entity_key, api.api_key AS entity_name, pv.version, api.method AS extra
FROM page_relations pr
JOIN pages p ON p.id = pr.page_id
JOIN page_versions pv ON pv.id = p.current_version_id
JOIN apis api ON api.id = pr.object_entity_id
JOIN api_versions av ON av.id = api.current_version_id
WHERE p.id = 101
  AND pr.subject_version_id = p.current_version_id
  AND pr.relation_type = 'initiates'
  AND pr.object_entity_type = 'api'

ORDER BY entity_type, entity_key;
```

> 查询要点：
> 1. 通过 `pages.current_version_id` 关联 `page_versions` 取得当前版本号；
> 2. 用 `pr.subject_version_id = p.current_version_id` 限定只取当前版本下的关系（`subject_version_id` 直接引用版本表主键，与 `current_version_id` 一致）；
> 3. 同一关系可能被多个 Flow 版本观测到（`source_flow_version_id` 不同），查询实体关系时用 `DISTINCT` 去重；如需按 Flow 版本过滤，加 `AND pr.source_flow_version_id = :flow_version_id`；
> 4. 客体实体（Action / Api）的当前版本通过 `actions.current_version_id` / `apis.current_version_id` 关联对应版本表；
> 5. 如需查询历史版本，只需把 `p.current_version_id` 替换为指定版本 ID `pv.id = :指定版本_id` 即可；历史关系行仍保留在关系表中，不会被覆盖。

**SQL 示例：影响面分析 — 从 Flow 查到 Page，再查到 Action / Api，再反查 Api 被哪些 Flow 引用**

```sql
-- 1) 从 Flow 基线版本递归展开子流，查出所有关联的 Page
WITH RECURSIVE flow_tree AS (
    -- 起始 Flow 的基线版本
    SELECT fv.id AS flow_version_id, fv.flow_id, f.flow_key, 1 AS depth
    FROM flows f
    JOIN flow_versions fv ON fv.id = f.baseline_version_id
    WHERE f.id = 1001
    UNION ALL
    -- 递归展开子流步骤（entity_type='flow'）
    SELECT fv2.id AS flow_version_id, fv2.flow_id, f2.flow_key, ft.depth + 1 AS depth
    FROM flow_tree ft
    JOIN flow_step_entities fse ON fse.flow_version_id = ft.flow_version_id AND fse.entity_type = 'flow'
    JOIN flows f2 ON f2.id = fse.entity_id
    JOIN flow_versions fv2 ON fv2.flow_id = f2.id AND fv2.version = fse.entity_version
    WHERE ft.depth < 10
)
SELECT DISTINCT p.id AS page_id, p.page_key, p.name, pv.version, pv.route_pattern
FROM flow_tree ft
JOIN flow_step_entities fse ON fse.flow_version_id = ft.flow_version_id AND fse.entity_type = 'page'
JOIN pages p ON p.id = fse.entity_id
JOIN page_versions pv ON pv.id = p.current_version_id
ORDER BY p.page_key;

-- 2) 根据第 1 步得到的 Page 列表，查出每个 Page 下的 Action 与 Api
-- 使用 page_relations 获取全局实体关系；同一关系可能被多个 Flow 版本观测到，用 DISTINCT 去重
SELECT DISTINCT p.page_key,
       'action' AS entity_type,
       pr.relation_type,
       a.action_key AS entity_key,
       a.name AS entity_name,
       av.version AS entity_version
FROM pages p
JOIN page_relations pr ON pr.page_id = p.id AND pr.subject_version_id = p.current_version_id
JOIN actions a ON a.id = pr.object_entity_id
JOIN action_versions av ON av.id = a.current_version_id
WHERE p.id IN (101, 102, 103)
  AND pr.relation_type = 'hosts'
  AND pr.object_entity_type = 'action'

UNION ALL

SELECT DISTINCT p.page_key,
       'api' AS entity_type,
       pr.relation_type,
       api.api_key AS entity_key,
       api.api_key AS entity_name,
       av.version AS entity_version
FROM pages p
JOIN page_relations pr ON pr.page_id = p.id AND pr.subject_version_id = p.current_version_id
JOIN apis api ON api.id = pr.object_entity_id
JOIN api_versions av ON av.id = api.current_version_id
WHERE p.id IN (101, 102, 103)
  AND pr.relation_type = 'initiates'
  AND pr.object_entity_type = 'api'

ORDER BY page_key, entity_type, relation_type, entity_key;

-- 3) 点击某个 Api，反查所有直接引用该 Api 的 Flow（含是否被基线版本引用）
SELECT DISTINCT f.flow_key,
       f.name AS flow_name,
       f.biz_code,
       fv.version,
       f.baseline_version_id = fv.id AS is_baseline
FROM flow_step_entities fse
JOIN flow_versions fv ON fv.id = fse.flow_version_id
JOIN flows f ON f.id = fv.flow_id
WHERE fse.entity_type = 'api'
  AND fse.entity_id = 301
ORDER BY f.flow_key, fv.version;
```

> 说明：
> 1. 第 1 步以 `flows.baseline_version_id` 为入口，使用递归 CTE 展开 `entity_type = 'flow'` 的子流步骤；子流通过 `flow_step_entities.entity_id` + `entity_version` 定位到具体 `flow_versions.id`。
> 2. 第 2 步把第 1 步得到的 Page ID 集合作为条件，查询 `page_relations` 中 `relation_type = 'hosts'` 的 Action 和 `relation_type = 'initiates'` 的 Api，用 `UNION ALL` 合并结果。同一关系可能被多个 Flow 版本观测到（`source_flow_version_id` 不同），用 `DISTINCT` 去重。如需按具体 Flow 版本过滤，加 `AND pr.source_flow_version_id = :flow_version_id` 条件。
> 3. 第 3 步从 `flow_step_entities` 反查 `entity_type = 'api'` 且 `entity_id = :api_id` 的 Flow 版本；`is_baseline` 标记该版本是否为 Flow 的基线版本，便于判断当前生效的用例范围。
> 4. 完整影响面分析链：Flow → Page → Action / Api → 受影响的 Flow 列表，可用于评估实体变更后的回归范围与用例维护优先级。

**版本变化示例：page01 v1 与 v2 的关系不同**

- 检查 `page01` 的 `v1` 版本是否由 Api 触发：在 `api_relations` 表中按 `relation_type = 'api_redirect'`、客体类型为 `page`、客体 ID 为 `101`、`object_version_id = :page01_v1_version_id` 进行筛选；若结果为空，表示 `v1` 没有 Api 触发它。

- 当新录制或新编排推导出 `page01` 的 `v2` 由 `api-301` 触发时，向 `api_relations` 表插入一行：`api_id = 301`、`relation_type = 'api_redirect'`、`object_entity_type = 'page'`、`object_entity_id = 101`、`object_version_id = :page01_v2_version_id`、`subject_version_id = :api301_then_version_id`；同时记录来源 Flow 版本、来源录制实例、证据类型（`auto_recorded`）、操作人与创建时间。

- 查询 `v2`（`object_version_id = :page01_v2_version_id`）时才看到这条关系；`v1` 仍保持原样，互不覆盖。

**Page 内 Api 时序**

关系表不记录时序，时序由以下两层提供：

1. **Flow 版本权威时序**：`flow_step_entities` 已按 `step_order` 排序，同一 Page 内 Api 的先后直接按本表步骤顺序看；子流内部步骤通过递归展开后参与排序。
2. **原始录制时序**：需要毫秒级时序时，按 `recording_nodes.timestamp_ms` 排序，并结合 `flow_step_entities.source_node_id` 关联回原始节点。

---

### 4.8 关系图谱查询模式（模块 7）

关系图谱（模块 7）分为两个子页面：**步骤序列**（Flow 步骤合并去重 + 路径覆盖）和**关系网络**（实体关系力导向图）。以下给出两个子页面的核心查询 SQL。

#### 4.8.1 子页面 1：步骤序列

**场景 1：查询多个 Flow 的步骤序列，合并去重**

用户选择了 `fund-purchase-flow`（flow_id=1, version=V2.3.1）和 `fund-list-search-flow`（flow_id=2, version=V1.2.0），需要展示合并去重后的步骤序列。

```sql
-- 先获取每个 Flow 当前版本的步骤序列
WITH selected_flows AS (
    SELECT f.id AS flow_id, f.flow_key, fv.id AS flow_version_id, fv.version
    FROM flows f
    JOIN flow_versions fv ON fv.id = f.current_version_id
    WHERE f.flow_key IN ('fund-purchase-flow', 'fund-list-search-flow')
),
-- 每个 Flow 的步骤序列（含 step_order）
flow_steps AS (
    SELECT
        sf.flow_key,
        sf.flow_version_id,
        fse.step_order,
        fse.entity_type,
        fse.entity_id,
        fse.entity_key,
        fse.entity_version,
        fse.source_node_id
    FROM selected_flows sf
    JOIN flow_step_entities fse ON fse.flow_version_id = sf.flow_version_id
)
-- 合并去重：按 entity_key 合并，取最早出现的 step_order 为全局排序依据
SELECT
    fs.entity_key,
    fs.entity_type,
    fs.entity_id,
    fs.entity_version,
    MIN(fs.step_order) AS global_step_order,  -- 全局排序：取最早出现的位置
    -- 收集每个 Flow 是否包含该步骤（用于路径覆盖着色）
    GROUP_CONCAT(
        DISTINCT CONCAT(fs.flow_key, ':', fs.step_order)
        ORDER BY fs.flow_key
        SEPARATOR ';'
    ) AS flow_coverage,
    COUNT(DISTINCT fs.flow_key) AS ref_count    -- 共享计数 Ⓝ
FROM flow_steps fs
GROUP BY fs.entity_key, fs.entity_type, fs.entity_id, fs.entity_version
ORDER BY global_step_order;
```

**预期输出示例**：

| entity_key | entity_type | entity_id | entity_version | global_step_order | flow_coverage | ref_count |
|---|---|---|---|---|---|---|
| homepage-products-page | page | 101 | V2.0 | 1 | fund-purchase-flow:1 | 1 |
| click-all-funds | action | 201 | V1.1 | 2 | fund-purchase-flow:2 | 1 |
| post-query-hold-fund-list | api | 301 | V1.0 | 3 | fund-purchase-flow:3;fund-list-search-flow:2 | **2** |
| fund-list-page | page | 102 | V2.0 | 4 | fund-purchase-flow:4;fund-list-search-flow:3 | **2** |
| click-fund-row | action | 202 | V1.2 | 5 | fund-purchase-flow:5;fund-list-search-flow:4 | **2** |
| input-search-keyword | action | 203 | V1.0 | 6 | fund-list-search-flow:1 | 1 |

> 说明：`ref_count >= 2` 的行即为共享节点，前端据此显示 `②` badge。`flow_coverage` 字段告诉前端哪个 Flow 覆盖了哪个步骤，用于路径覆盖条着色。

---

**场景 2：悬停共享节点时，查询引用该节点的所有 Flow 详情**

用户悬停 `post-query-hold-fund-list`（entity_key, entity_type='api', entity_id=301），需要高亮所有引用它的 Flow 路径。

```sql
-- 查询引用该实体的所有 Flow 版本及其步骤位置
SELECT DISTINCT
    f.flow_key,
    f.name AS flow_name,
    fv.version AS flow_version,
    fse.step_order,
    fse.entity_version AS referenced_entity_version,
    -- 判断该实体版本是否与当前版本一致（needs_update 推导）
    CASE
        WHEN fse.entity_version = (
            SELECT av.version
            FROM api_versions av
            JOIN apis a ON a.current_version_id = av.id
            WHERE a.id = fse.entity_id
        ) THEN 'up_to_date'
        ELSE 'needs_update'
    END AS version_status
FROM flow_step_entities fse
JOIN flow_versions fv ON fv.id = fse.flow_version_id
JOIN flows f ON f.id = fv.flow_id
WHERE fse.entity_type = 'api'
  AND fse.entity_id = 301
  AND fse.entity_key = 'post-query-hold-fund-list'
ORDER BY f.flow_key, fse.step_order;
```

---

**场景 3：点击步骤节点，查询实体详情（含版本历史）**

用户点击 `fund-list-page` 节点，需要展示当前版本信息、版本列表、以及引用该实体的 Flow 列表。

```sql
-- 3a. 实体当前版本信息
SELECT
    p.id, p.page_key, p.name, p.biz_code, p.module,
    pv.version, pv.base_url, pv.route_pattern, pv.title
FROM pages p
JOIN page_versions pv ON pv.id = p.current_version_id
WHERE p.page_key = 'fund-list-page';

-- 3b. 版本历史列表
SELECT id, version, change_description, change_type, operator, created_at
FROM page_versions
WHERE page_id = (SELECT id FROM pages WHERE page_key = 'fund-list-page')
ORDER BY created_at DESC;

-- 3c. 引用该实体的 Flow 列表
SELECT DISTINCT f.flow_key, f.name, fv.version, fse.step_order
FROM flow_step_entities fse
JOIN flow_versions fv ON fv.id = fse.flow_version_id
JOIN flows f ON f.id = fv.flow_id
WHERE fse.entity_type = 'page'
  AND fse.entity_id = (SELECT id FROM pages WHERE page_key = 'fund-list-page')
ORDER BY f.flow_key, fse.step_order;
```

---

#### 4.8.2 子页面 2：关系网络

**场景 4：查询所选 Flow 范围内的所有实体及其关系**

用户选择了 `fund-purchase-flow`（flow_id=1, version=V2.3.1），需要获取该 Flow 内所有实体及其之间的 5 种关系。

```sql
-- 4a. 第一步：确定所选 Flow 范围内的实体 ID 集合
WITH flow_entities AS (
    SELECT DISTINCT entity_type, entity_id, entity_key
    FROM flow_step_entities
    WHERE flow_version_id = (
        SELECT fv.id FROM flow_versions fv
        JOIN flows f ON f.id = fv.flow_id
        WHERE f.flow_key = 'fund-purchase-flow' AND fv.id = f.current_version_id
    )
      AND entity_type IN ('page', 'action', 'api')
),
-- 将实体 ID 按类型分离，便于后续查询
page_ids AS (
    SELECT entity_id AS id FROM flow_entities WHERE entity_type = 'page'
),
action_ids AS (
    SELECT entity_id AS id FROM flow_entities WHERE entity_type = 'action'
),
api_ids AS (
    SELECT entity_id AS id FROM flow_entities WHERE entity_type = 'api'
)

-- 4b. 查询 Page 关系：hosts（Page→Action）和 initiates（Page→Api）
SELECT
    'page_relations' AS relation_source,
    pr.relation_type,
    p.page_key AS subject_key,
    pv.version AS subject_version,
    pr.object_entity_type,
    CASE pr.object_entity_type
        WHEN 'action' THEN a.action_key
        WHEN 'api' THEN api.api_key
    END AS object_key,
    pr.evidence_type,
    pr.source_flow_version_id,
    pr.created_at
FROM page_relations pr
JOIN pages p ON p.id = pr.page_id
JOIN page_versions pv ON pv.id = p.current_version_id
LEFT JOIN actions a ON a.id = pr.object_entity_id AND pr.object_entity_type = 'action'
LEFT JOIN apis api ON api.id = pr.object_entity_id AND pr.object_entity_type = 'api'
WHERE pr.page_id IN (SELECT id FROM page_ids)
  AND pr.subject_version_id = p.current_version_id  -- 只取当前版本的关系
  AND pr.relation_type IN ('hosts', 'initiates')

UNION ALL

-- 4c. 查询 Action 关系：enters_page（Action→Page）和 triggers（Action→Api）
SELECT
    'action_relations' AS relation_source,
    ar.relation_type,
    a.action_key AS subject_key,
    av.version AS subject_version,
    ar.object_entity_type,
    CASE ar.object_entity_type
        WHEN 'page' THEN p.page_key
        WHEN 'api' THEN api.api_key
    END AS object_key,
    ar.evidence_type,
    ar.source_flow_version_id,
    ar.created_at
FROM action_relations ar
JOIN actions a ON a.id = ar.action_id
JOIN action_versions av ON av.id = a.current_version_id
LEFT JOIN pages p ON p.id = ar.object_entity_id AND ar.object_entity_type = 'page'
LEFT JOIN apis api ON api.id = ar.object_entity_id AND ar.object_entity_type = 'api'
WHERE ar.action_id IN (SELECT id FROM action_ids)
  AND ar.subject_version_id = a.current_version_id
  AND ar.relation_type IN ('enters_page', 'triggers')

UNION ALL

-- 4d. 查询 Api 关系：api_redirect（Api→Page）
SELECT
    'api_relations' AS relation_source,
    ar.relation_type,
    api.api_key AS subject_key,
    av.version AS subject_version,
    ar.object_entity_type,
    p.page_key AS object_key,
    ar.evidence_type,
    ar.source_flow_version_id,
    ar.created_at
FROM api_relations ar
JOIN apis api ON api.id = ar.api_id
JOIN api_versions av ON av.id = api.current_version_id
LEFT JOIN pages p ON p.id = ar.object_entity_id AND ar.object_entity_type = 'page'
WHERE ar.api_id IN (SELECT id FROM api_ids)
  AND ar.subject_version_id = api.current_version_id
  AND ar.relation_type = 'api_redirect'

ORDER BY relation_source, relation_type, subject_key;
```

**预期输出示例**：

| relation_source | relation_type | subject_key | subject_version | object_entity_type | object_key | evidence_type | source_flow_version_id |
|---|---|---|---|---|---|---|---|
| page_relations | hosts | homepage-products-page | V2.0 | action | click-all-funds | auto_recorded | 1001 |
| page_relations | initiates | homepage-products-page | V2.0 | api | post-query-hold-fund-list | auto_recorded | 1001 |
| page_relations | hosts | fund-list-page | V2.0 | action | click-fund-row | auto_recorded | 1001 |
| action_relations | enters_page | click-all-funds | V1.1 | page | fund-list-page | auto_recorded | 1001 |
| action_relations | triggers | click-fund-row | V1.2 | api | post-get-fund-list | auto_recorded | 1001 |

> 说明：前端收到这些数据后，按 `subject_key` 和 `object_key` 构建节点，按 `relation_type` 和 `relation_source` 构建边，即可渲染力导向图。`source_flow_version_id` 用于多 Flow 选择时按来源着色。

---

**场景 5：多 Flow 选择时，查询关系并标记来源 Flow 用于着色**

用户选择了 `fund-purchase-flow`（flow_id=1）和 `fund-list-search-flow`（flow_id=2），共享实体需合并，边按来源 Flow 着色。

```sql
-- 5a. 获取两个 Flow 的实体范围
WITH multi_flow_entities AS (
    SELECT DISTINCT fse.entity_type, fse.entity_id, fse.entity_key,
           f.flow_key AS source_flow
    FROM flow_step_entities fse
    JOIN flow_versions fv ON fv.id = fse.flow_version_id
    JOIN flows f ON f.id = fv.flow_id
    WHERE f.flow_key IN ('fund-purchase-flow', 'fund-list-search-flow')
      AND fv.id = f.current_version_id
      AND fse.entity_type IN ('page', 'action', 'api')
),
page_ids AS (
    SELECT entity_id AS id FROM multi_flow_entities WHERE entity_type = 'page'
),
action_ids AS (
    SELECT entity_id AS id FROM multi_flow_entities WHERE entity_type = 'action'
),
api_ids AS (
    SELECT entity_id AS id FROM multi_flow_entities WHERE entity_type = 'api'
)

-- 5b. 查询所有关系，带上来源 Flow 标记
-- 以 page_relations 为例（action_relations 和 api_relations 同理）
SELECT
    pr.relation_type,
    p.page_key AS subject_key,
    pv.version AS subject_version,
    pr.object_entity_type,
    CASE pr.object_entity_type
        WHEN 'action' THEN a.action_key
        WHEN 'api' THEN api.api_key
    END AS object_key,
    -- 来源 Flow 标记：通过 source_flow_version_id 反查 Flow 名称
    f.flow_key AS source_flow_key,
    f.name AS source_flow_name,
    pr.evidence_type
FROM page_relations pr
JOIN pages p ON p.id = pr.page_id
JOIN page_versions pv ON pv.id = p.current_version_id
LEFT JOIN actions a ON a.id = pr.object_entity_id AND pr.object_entity_type = 'action'
LEFT JOIN apis api ON api.id = pr.object_entity_id AND pr.object_entity_type = 'api'
LEFT JOIN flow_versions fv ON fv.id = pr.source_flow_version_id
LEFT JOIN flows f ON f.id = fv.flow_id
WHERE pr.page_id IN (SELECT id FROM page_ids)
  AND pr.subject_version_id = p.current_version_id
  AND pr.relation_type IN ('hosts', 'initiates')
  -- 只取来源 Flow 属于用户所选范围的边
  AND (pr.source_flow_version_id IS NULL
       OR f.flow_key IN ('fund-purchase-flow', 'fund-list-search-flow'))
ORDER BY subject_key, relation_type, object_key;
```

**预期输出示例**：

| relation_type | subject_key | subject_version | object_entity_type | object_key | source_flow_key |
|---|---|---|---|---|---|
| hosts | fund-list-page | V2.0 | action | click-fund-row | **fund-purchase-flow** |
| hosts | fund-list-page | V2.0 | action | click-fund-row | **fund-list-search-flow** |
| hosts | homepage-products-page | V2.0 | action | click-all-funds | fund-purchase-flow |
| initiates | homepage-products-page | V2.0 | api | post-query-hold-fund-list | fund-purchase-flow |

> 说明：`fund-list-page` → `hosts` → `click-fund-row` 这条关系被两个 Flow 观测到，因此出现两行，`source_flow_key` 分别是 `fund-purchase-flow` 和 `fund-list-search-flow`。前端据此将这条边渲染为两种颜色的叠加色带。

---

**场景 6：关系过滤——只显示指定类型的关系**

用户只勾选了 `hosts` 和 `triggers`，需要过滤关系网络视图。

```sql
-- 在场景 4 或场景 5 的查询基础上，增加 WHERE 条件：
AND pr.relation_type IN ('hosts')       -- 只保留 Page→Action 的承载关系
-- 以及
AND ar.relation_type IN ('triggers')    -- 只保留 Action→Api 的触发关系
```

> 前端实现：将用户勾选的关系类型列表作为参数传入 SQL 的 `IN (...)` 子句，或在前端对已加载的数据做客户端过滤（数据量不大时推荐客户端过滤，避免频繁请求后端）。

---

**场景 7：点击实体节点，查询该节点的所有进出关系（用于详情面板）**

用户点击 `fund-list-page` 节点，需要在详情面板展示它承载了哪些 Action、发起了哪些 Api、被谁进入、被谁触发。

```sql
-- 7a. 查询该 Page 当前版本的基本信息
SELECT p.id, p.page_key, p.name, pv.version, pv.base_url, pv.route_pattern
FROM pages p
JOIN page_versions pv ON pv.id = p.current_version_id
WHERE p.page_key = 'fund-list-page';

-- 7b. 查询该 Page 承载的 Action（出边：hosts）
SELECT 'hosts' AS relation_direction, 'page→action' AS direction,
       a.action_key AS related_entity_key, av.action_type, av.input_binding
FROM page_relations pr
JOIN actions a ON a.id = pr.object_entity_id
JOIN action_versions av ON av.id = a.current_version_id
WHERE pr.page_id = (SELECT id FROM pages WHERE page_key = 'fund-list-page')
  AND pr.subject_version_id = (SELECT current_version_id FROM pages WHERE page_key = 'fund-list-page')
  AND pr.relation_type = 'hosts'
  AND pr.object_entity_type = 'action';

-- 7c. 查询该 Page 发起的 Api（出边：initiates）
SELECT 'initiates' AS relation_direction, 'page→api' AS direction,
       api.api_key AS related_entity_key, api.method, api.path_pattern
FROM page_relations pr
JOIN apis api ON api.id = pr.object_entity_id
JOIN api_versions av ON av.id = api.current_version_id
WHERE pr.page_id = (SELECT id FROM pages WHERE page_key = 'fund-list-page')
  AND pr.subject_version_id = (SELECT current_version_id FROM pages WHERE page_key = 'fund-list-page')
  AND pr.relation_type = 'initiates'
  AND pr.object_entity_type = 'api';

-- 7d. 查询哪个 Action 进入该 Page（入边：enters_page）
SELECT 'enters_page' AS relation_direction, 'action→page' AS direction,
       a.action_key AS related_entity_key, av.action_type, av.input_binding
FROM action_relations ar
JOIN actions a ON a.id = ar.action_id
JOIN action_versions av ON av.id = a.current_version_id
WHERE ar.object_entity_type = 'page'
  AND ar.object_entity_id = (SELECT id FROM pages WHERE page_key = 'fund-list-page')
  AND ar.object_version_id = (SELECT current_version_id FROM pages WHERE page_key = 'fund-list-page')
  AND ar.relation_type = 'enters_page'
  AND ar.subject_version_id = a.current_version_id;

-- 7e. 查询哪个 Api 重定向到该 Page（入边：api_redirect）
SELECT 'api_redirect' AS relation_direction, 'api→page' AS direction,
       api.api_key AS related_entity_key, api.method, api.path_pattern
FROM api_relations ar
JOIN apis api ON api.id = ar.api_id
JOIN api_versions av ON av.id = api.current_version_id
WHERE ar.object_entity_type = 'page'
  AND ar.object_entity_id = (SELECT id FROM pages WHERE page_key = 'fund-list-page')
  AND ar.object_version_id = (SELECT current_version_id FROM pages WHERE page_key = 'fund-list-page')
  AND ar.relation_type = 'api_redirect'
  AND ar.subject_version_id = api.current_version_id;
```

> 说明：7b~7e 的查询结果可以通过 `UNION ALL` 合并为一个结果集，前端按 `relation_direction` 分类展示。`hosts` 和 `initiates` 是出边（该 Page 指向其他实体），`enters_page` 和 `api_redirect` 是入边（其他实体指向该 Page）。

---

#### 4.8.3 关系图谱查询模式总结

| 子页面 | 场景 | 核心表 | 关键过滤条件 |
|--------|------|--------|-------------|
| 步骤序列 | 合并去重 | `flow_step_entities` | `flow_version_id IN (:selected)` → `GROUP BY entity_key` |
| 步骤序列 | 共享节点悬停 | `flow_step_entities` + `flows` | `entity_type + entity_id = :target` |
| 步骤序列 | 节点详情 | `pages/actions/apis` + 版本表 | `page_key = :target` |
| 关系网络 | 范围内实体关系 | 三张关系表 + `flow_step_entities` | `entity_id IN (:flow_entities)` + `subject_version_id = current_version_id` |
| 关系网络 | 多 Flow 着色 | 关系表 + `source_flow_version_id` → `flows` | `source_flow_version_id` 关联 Flow 名称 |
| 关系网络 | 关系过滤 | 三张关系表 | `relation_type IN (:checked_types)` |
| 关系网络 | 节点进出关系 | 三张关系表 | `page_id = :target`（出边）或 `object_entity_id = :target`（入边） |

---

## 5. 治理层表

治理层表承载业务治理域的审计追溯与发布治理能力，独立于图谱主层，记录对实体、版本、录制实例、需求变更集的变更历史，是「可信、可发现、可追溯」的数据底座。

### 5.1 `audit_logs` — 审计日志

用途：记录谁、何时、对哪个实体/版本做了什么操作，支撑审计追溯（PRD-F-092）。覆盖标准实体创建、版本变更、基线设置/回滚、录制实例编排保存、关系手动标注等关键操作。

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | BIGINT PK AUTO_INCREMENT | 是 | 内部主键 |
| `actor` | VARCHAR(128) | 是 | 操作人，由外部认证体系透传 |
| `operation` | VARCHAR(64) | 是 | 操作类型：`create` / `update` / `delete` / `version_change` / `baseline_set` / `rollback` / `review` / `publish` / `normalize` |
| `entity_type` | VARCHAR(32) | 是 | 操作对象类型：`flow` / `action` / `page` / `api` / `recording_instance` / `change_set` |
| `entity_id` | BIGINT | 否 | 操作对象内部 ID |
| `entity_key` | VARCHAR(128) | 否 | 操作对象业务键，便于跨环境检索 |
| `from_version` | VARCHAR(32) | 否 | 变更前版本号，仅版本类操作填写 |
| `to_version` | VARCHAR(32) | 否 | 变更后版本号，仅版本类操作填写 |
| `change_summary` | TEXT | 否 | 变更摘要，人类可读 |
| `ip` | VARCHAR(64) | 否 | 操作来源 IP |
| `user_agent` | VARCHAR(256) | 否 | 操作来源 UA |
| `created_at` | DATETIME | 是 | 操作时间 |

索引：

- `KEY idx_entity (entity_type, entity_id)`
- `KEY idx_entity_key (entity_type, entity_key)`
- `KEY idx_actor (actor)`
- `KEY idx_created_at (created_at)`

说明：

- 审计日志为**只追加**表，不修改、不删除（合规追溯要求）
- V1 不做用户权限/角色表，`actor` 由外部认证体系透传，本表仅记录标识

### 5.2 `change_sets` — 需求变更集

用途：保存一次发布治理的工作单元，用于绑定多个业务 Flow、统一分析影响面、预览版本差异并一键发布为基线。

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | BIGINT PK AUTO_INCREMENT | 是 | 内部主键 |
| `change_set_key` | VARCHAR(64) UNIQUE | 是 | 变更集业务键，建议格式 `cs_{date}_{seq}` |
| `name` | VARCHAR(255) | 是 | 变更集名称 |
| `remark` | VARCHAR(512) | 否 | 发布目的/场景说明 |
| `status` | VARCHAR(32) | 是 | 状态：`draft` / `publishing` / `published` / `archived` |
| `operator` | VARCHAR(128) | 是 | 创建人 |
| `published_at` | DATETIME | 否 | 发布时间 |
| `created_at` | DATETIME | 是 | 创建时间 |
| `updated_at` | DATETIME | 是 | 更新时间 |

索引：

- `UNIQUE KEY uk_change_set_key (change_set_key)`
- `KEY idx_status (status)`
- `KEY idx_operator (operator)`
- `KEY idx_created_at (created_at)`

### 5.3 `change_set_flows` — 变更集与 Flow 绑定关系

用途：记录变更集绑定的每个业务 Flow，保存绑定时的当前版本、目标发布版本、发布前基线版本及发布结果。

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | BIGINT PK AUTO_INCREMENT | 是 | 内部主键 |
| `change_set_id` | BIGINT | 是 | 所属变更集 ID，引用 `change_sets.id` |
| `flow_id` | BIGINT | 是 | 绑定 Flow ID，引用 `flows.id` |
| `current_version_id` | BIGINT | 否 | 绑定/创建变更集时的 `flows.current_version_id` 快照，用于发布预览对比 |
| `target_version_id` | BIGINT | 是 | 本次要发布为基线的目标 `flow_versions.id` |
| `baseline_version_id_before` | BIGINT | 否 | 发布前 `flows.baseline_version_id` 快照，用于回滚与审计 |
| `publish_status` | VARCHAR(32) | 是 | 发布状态：`pending` / `published` / `failed` |
| `sort_order` | INT | 是 | 变更集内 Flow 展示顺序 |
| `created_at` | DATETIME | 是 | 创建时间 |
| `updated_at` | DATETIME | 是 | 更新时间 |

索引：

- `UNIQUE KEY uk_change_set_flow (change_set_id, flow_id)`
- `KEY idx_flow_id (flow_id)`
- `KEY idx_target_version (target_version_id)`
- `KEY idx_publish_status (change_set_id, publish_status)`

说明：

- 发布预览通过对比 `current_version_id` 与 `target_version_id` 对应的 `flow_step_entities` 实现。
- 一键发布时，在事务内批量更新 `flows.baseline_version_id = target_version_id`，并将 `change_set_flows.publish_status` 置为 `published`。
- 影响面分析在变更集中实时扫描 `flow_step_entities` 推导，不单独落库。
- 发布操作会写入 `audit_logs`（`operation = 'publish'`，`entity_type = 'change_set'`）。

### 5.4 `change_set_entities` — 变更集与实体变更绑定

用途：记录变更集直接声明的实体级变更（Page/Action/Api），用于按实体反查变更集、补充变更集影响面分析。当用户明确知道"本次变更改了哪些实体"时，可直接录入，不必先通过 Flow 间接推导。

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | BIGINT PK AUTO_INCREMENT | 是 | 内部主键 |
| `change_set_id` | BIGINT | 是 | 所属变更集 ID，引用 `change_sets.id` |
| `entity_type` | VARCHAR(16) | 是 | 实体类型：`page` / `action` / `api` |
| `entity_id` | BIGINT | 是 | 实体 ID，引用对应实体主表（`pages.id` / `actions.id` / `apis.id`） |
| `version_id` | BIGINT | 否 | 变更后的版本 ID，多态引用对应版本表主键（`page`→`page_versions.id`、`action`→`action_versions.id`、`api`→`api_versions.id`） |
| `change_type` | VARCHAR(32) | 是 | 变更类型：`modified` / `added` / `removed` / `deprecated` |
| `change_summary` | TEXT | 否 | 变更摘要说明，人类可读 |
| `operator` | VARCHAR(128) | 是 | 操作人 |
| `created_at` | DATETIME | 是 | 创建时间 |

索引：

- `UNIQUE KEY uk_cse_entity (change_set_id, entity_type, entity_id)` — 同一变更集内同一实体不重复记录
- `KEY idx_cse_change_set (change_set_id)` — 按变更集查询实体变更
- `KEY idx_cse_entity (entity_type, entity_id)` — 按实体反查变更集

说明：

- 实体变更是**人工录入**，不自动派生。用户发布前在变更集 UI 中手动添加"本次变更了哪些实体"，系统据此反查引用这些实体的 Flow，辅助影响面评估。
- **一键绑定受影响 Flow**：系统按 `change_set_entities` 中的实体变更列表，在 `flow_step_entities` 中反查引用这些实体的 Flow 版本，批量写入 `change_set_flows`，实现"录入实体变更 → 自动绑定受影响 Flow"的闭环。
- `version_id` 为多态外键（同 `object_version_id` 模式），不设 FK 约束。
- 影响面查询：`change_set_entities` → `change_set_flows` → `flow_step_entities` 三步关联，即可从"一个实体变更"推导到"受影响的 Flow 列表"。
- 实体变更与 `change_set_flows` 的 Flow 绑定是**互补关系**：Flow 绑定描述"发布了哪些 Flow"，实体变更描述"为什么发布"（因为改了哪些实体）。两者可同时存在，也可单独使用。

---

## 7. 表间关系总览

### 7.1 分层架构

```
 ┌─────────────────────────────────────────────────────────────────────┐
 │ ① 录制层（Raw）—— 原始录制数据，只采事实不解释语义                     │
 │ recording_instances ←── recording_nodes ←── recording_media         │
 │     (一次录制)         (事件节点，1:N)      (截图，1:N)              │
 └──────────────────────┬──────────────────────────────────────────────┘
                        │ 归一化引擎清洗归并
                        ▼
 ┌─────────────────────────────────────────────────────────────────────┐
 │ ② 图谱层（Graph）—— 标准实体 + 版本 + 步骤                            │
 │                                                                     │
 │  实体主表（身份）          版本表（版本快照）         步骤表           │
 │  ┌────────────┐        ┌──────────────┐                            │
 │  │ flows      │───1:N──│ flow_versions │───1:N──┐                  │
 │  └────────────┘        └──────────────┘        │                   │
 │  ┌────────────┐        ┌──────────────┐        │                   │
 │  │ pages      │───1:N──│ page_versions │        │                   │
 │  └────────────┘        └──────────────┘        │                   │
 │  ┌────────────┐        ┌──────────────┐        │                   │
 │  │ actions    │───1:N──│ action_versions│       │                   │
 │  └────────────┘        └──────────────┘        │                   │
 │  ┌────────────┐        ┌──────────────┐        │                   │
 │  │ apis       │───1:N──│ api_versions  │       │                   │
 │  └────────────┘        └──────────────┘        │                   │
 │                                                ▼                   │
 │                           ┌──────────────────────────────┐         │
 │                           │ flow_step_entities            │         │
 │                           │ (Flow 版本的步骤序列，1:N)     │         │
 │                           │  entity_type + entity_id →    │         │
 │                           │  pages/actions/apis           │         │
 │                           │  source_node_id →             │         │
 │                           │  recording_nodes              │         │
 │                           └──────────────────────────────┘         │
 └──────────────────────────┬─────────────────────────────────────────┘
                            │ 关系派生
                            ▼
 ┌─────────────────────────────────────────────────────────────────────┐
 │ ③ 关系层（Relation）—— 实体间语义关系                                │
 │                                                                     │
 │  page_relations   (主体: page → 客体: action/api)                   │
 │  action_relations (主体: action → 客体: page/api)                   │
 │  api_relations    (主体: api → 客体: page)                          │
 │                                                                     │
 │  source_flow_version_id → flow_versions（观测来源）                  │
 └─────────────────────────────────────────────────────────────────────┘
 ┌─────────────────────────────────────────────────────────────────────┐
 │ ④ 治理层（Governance）—— 横切所有层                                 │
 │                                                                     │
 │  change_sets ───1:N─── change_set_flows   (绑定 Flow 发布)          │
 │  change_sets ───1:N─── change_set_entities (声明实体变更)            │
 │  audit_logs   (记录所有层的变更操作，entity_type + entity_id 多态)   │
 └─────────────────────────────────────────────────────────────────────┘
```

### 7.2 外键关系详解

#### 录制层

| 从表 | 外键 | → 主表 | 说明 |
|------|------|--------|------|
| `recording_nodes` | `instance_id` | `recording_instances.id` | 节点归属的录制实例 |
| `recording_media` | `node_id` | `recording_nodes.id` | 截图归属的录制节点 |
| `recording_media` | `instance_id` | `recording_instances.id` | 截图归属的录制实例 |

#### 图谱层 —— 实体与版本

| 从表 | 外键 | → 主表 | 说明 |
|------|------|--------|------|
| `page_versions` | `page_id` | `pages.id` | 版本归属的页面 |
| `action_versions` | `action_id` | `actions.id` | 版本归属的动作 |
| `action_versions` | `page_id` | `pages.id` | 轻量归属：动作所属页面（跨页面动作为空） |
| `api_versions` | `api_id` | `apis.id` | 版本归属的接口 |
| `flow_versions` | `flow_id` | `flows.id` | 版本归属的 Flow |
| `flows` | `current_version_id` | `flow_versions.id` | Flow 当前版本快照指针 |
| `flows` | `baseline_version_id` | `flow_versions.id` | Flow 基线版本指针（已发布版本） |
| `pages` | `current_version_id` | `page_versions.id` | Page 当前版本指针 |
| `actions` | `current_version_id` | `action_versions.id` | Action 当前版本指针 |
| `apis` | `current_version_id` | `api_versions.id` | Api 当前版本指针 |

#### 图谱层 —— Flow 步骤（核心枢纽）

| 从表 | 外键 | → 主表 | 说明 |
|------|------|--------|------|
| `flow_step_entities` | `flow_version_id` | `flow_versions.id` | 步骤归属的 Flow 版本 |
| `flow_step_entities` | `entity_id` + `entity_type` | `pages.id` / `actions.id` / `apis.id` / `flows.id` | 步骤引用的实体（多态） |
| `flow_step_entities` | `entity_version` | 各版本表的 `version` 字段 | 步骤引用实体时的版本号快照 |
| `flow_step_entities` | `source_node_id` | `recording_nodes.id` | 可选的原始录制节点追溯 |

> `flow_step_entities` 是图谱层的数据枢纽，它将 Flow 版本与 Page/Action/Api 实体串联起来，同时通过 `source_node_id` 桥接回录制层。所有"Flow 包含哪些步骤"、"实体被哪些 Flow 引用"、"Flow 之间的子流嵌套"都通过此表查询。

#### 关系层

| 从表 | 外键 | → 主表 | 说明 |
|------|------|--------|------|
| `page_relations` | `page_id` | `pages.id` | 主体页面 |
| `page_relations` | `subject_version_id` | `page_versions.id` | 主体版本 ID |
| `page_relations` | `object_entity_id` | `actions.id` / `apis.id` | 客体实体（多态） |
| `page_relations` | `object_version_id` | `action_versions.id` / `api_versions.id` | 客体版本 ID（多态） |
| `page_relations` | `source_flow_version_id` | `flow_versions.id` | 观测来源 Flow 版本 |
| `page_relations` | `source_instance_id` | `recording_instances.id` | 观测来源录制实例 |
| `action_relations` | `action_id` | `actions.id` | 主体动作 |
| `action_relations` | `subject_version_id` | `action_versions.id` | 主体版本 ID |
| `action_relations` | `object_entity_id` | `pages.id` / `apis.id` | 客体实体（多态） |
| `action_relations` | `object_version_id` | `page_versions.id` / `api_versions.id` | 客体版本 ID（多态） |
| `action_relations` | `source_flow_version_id` | `flow_versions.id` | 观测来源 Flow 版本 |
| `api_relations` | `api_id` | `apis.id` | 主体接口 |
| `api_relations` | `subject_version_id` | `api_versions.id` | 主体版本 ID |
| `api_relations` | `object_entity_id` | `pages.id` | 客体页面 |
| `api_relations` | `object_version_id` | `page_versions.id` | 客体版本 ID |
| `api_relations` | `source_flow_version_id` | `flow_versions.id` | 观测来源 Flow 版本 |

#### 治理层

| 从表 | 外键 | → 主表 | 说明 |
|------|------|--------|------|
| `change_set_flows` | `change_set_id` | `change_sets.id` | 所属变更集 |
| `change_set_flows` | `flow_id` | `flows.id` | 绑定的 Flow |
| `change_set_flows` | `target_version_id` | `flow_versions.id` | 目标发布版本 |
| `change_set_flows` | `current_version_id` | `flow_versions.id` | 快照：绑定时的当前版本 |
| `change_set_flows` | `baseline_version_id_before` | `flow_versions.id` | 快照：发布前的基线版本 |
| `change_set_entities` | `change_set_id` | `change_sets.id` | 所属变更集 |
| `change_set_entities` | `entity_id` | `pages.id` / `actions.id` / `apis.id` | 变更的实体（多态） |
| `change_set_entities` | `version_id` | `page_versions.id` / `action_versions.id` / `api_versions.id` | 变更后的版本 ID（多态） |
| `audit_logs` | `entity_id` + `entity_type` | 各主表（多态） | 操作对象 |

### 7.3 核心查询路径

```
① 按 Flow 查其步骤和实体
   flows → flow_versions (current/baseline_version_id)
        → flow_step_entities (flow_version_id)
        → pages / actions / apis (entity_type + entity_id)

② 按 Flow 查实体间关系
   flow_step_entities → 得到实体 ID 集合
        → page_relations / action_relations / api_relations
          (按 page_id/action_id/api_id 过滤，subject_version_id = current_version_id)

③ 按实体反查引用它的 Flow
   flow_step_entities (entity_type + entity_id)
        → flow_versions (flow_version_id)
        → flows (flow_id)

④ 按实体变更反查变更集和受影响 Flow
   change_set_entities (entity_type + entity_id)
        → change_sets (change_set_id)
        → change_set_flows (change_set_id)
        → flows (flow_id)

⑤ 按 Flow 版本还原快照（含关系）
   flow_step_entities (flow_version_id)  → 步骤序列
   + 关系表 (source_flow_version_id = flow_version_id)  → 关系快照
   + recording_nodes (通过 source_node_id)  → 原始录制节点

⑥ 实体版本历史
   pages → page_versions (page_id)  —— 按 version 排序
   actions → action_versions (action_id)  —— 同上
   apis → api_versions (api_id)  —— 同上
   flows → flow_versions (flow_id)  —— 同上
```

### 7.4 版本化机制核心思路

```
实体主表（pages / actions / apis / flows）
    │
    ├── id          —— 实体身份，永不改变
    ├── {entity}_key —— 业务键，跨环境稳定标识
    └── current_version_id —— 指向版本表，标识"当前生效的版本"
         │
         ▼
版本表（page_versions / action_versions / api_versions / flow_versions）
    │
    ├── id          —— 版本表主键
    ├── {entity}_id —— 引用实体主表
    └── version     —— 版本号（如 V1.0、V2.1），同一实体内自增

关系表（page_relations / action_relations / api_relations）
    │
    ├── subject_version_id —— 引用版本表主键，而非版本号字符串
    │                        （查询当前关系时直接 = 主体.current_version_id）
    ├── object_version_id  —— 客体版本 ID（多态引用）
    └── source_flow_version_id —— 观测来源，同一关系可被多个 Flow 版本观测到
```

## 索引策略总结

| 表 | 唯一索引 | 常规索引 |
|----|---------|---------|
| recording_instances | instance_key | operator, created_at |
| recording_nodes | — | instance_id+node_order, timestamp, node_type |
| recording_media | — | node_id, instance_id+timestamp |
| actions | action_key | current_version_id, biz_code+module |
| action_versions | action_id+version | action_id, page_id |
| pages | page_key | current_version_id, biz_code+module |
| page_versions | page_id+version | page_id, base_url |
| apis | api_key | current_version_id, method+path_pattern, biz_code+module |
| api_versions | api_id+version | api_id, method+path |
| page_relations | — | page_id+relation_type, object_entity_type+object_entity_id |
| action_relations | — | action_id+relation_type, object_entity_type+object_entity_id |
| api_relations | — | api_id+relation_type, object_entity_type+object_entity_id |
| flows | flow_key | biz_code, flow_type, current_version_id, baseline_version_id |
| flow_versions | flow_id+version | flow_id |
| flow_step_entities | flow_version_id+step_order+entity_type+entity_id | flow_version_id+step_order, entity_type+entity_id+entity_version, flow_id+entity_type+entity_id |
| change_sets | change_set_key | status, operator, created_at |
| change_set_flows | change_set_id+flow_id | flow_id, target_version_id, change_set_id+publish_status |
| audit_logs | — | entity_type+entity_id, entity_type+entity_key, actor, created_at |

