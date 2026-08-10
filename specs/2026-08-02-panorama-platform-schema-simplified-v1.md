# 业务全景平台 — 简化表结构设计 V1

日期：2026-08-02（最后更新 2026-08-07）
版本：V1（基于简化版本策略 + graph_edges 统一关系表 + 发布单 + 多业务系统隔离）

---

## 0. 设计决策

| 决策 | 说明 |
|------|------|
| Action / Api / Page 无版本 | 无法精准对比变化，原地更新；page 构成由 `graph_edges` 按 `pages.id` 承载 |
| Flow 保留版本 | `flow_versions.is_baseline` 标记已发布执行版本（同一 Flow 至多一个）；最新编辑版本 = `flow_versions` 中最新一行（版本号递增）。Flow 版本在编辑/保存时创建，发布单只把用户选定的版本晋升为基线（见 §5 / §7） |
| `flow_step_entities` 中 Page 直接引用 | 对 `entity_type=page`，`entity_id` 指向 `pages.id`（与 action/api 一致，当前状态） |
| `graph_edges` 统一关系表 | hosts/initiates/triggers 为权威源（context = `pages.id`，**以 Flow 基线版本为准**：发布新基线时按基线步骤重导受影响 Page 的构成边、删旧写新，杜绝"实体已从 Flow 移除但关系残留"）；contains/next 从 `flow_step_entities` 派生（context = `flow_versions.id`） |
| 发布单 = 批量晋升 Flow 基线 | 用户 **主动选择** 要纳入的 Flow 及其版本记入 `change_set_flows`（不再由实体变更自动派生；page/action/api 无版本、未必有变动，无法据此自动建版本）。可选捆绑实体变更。发布时把选定版本推进为基线（见 §5.3 / §5.4 / §5.5） |
| 取消 needs_update 推导 | 不实时推导 Flow 是否过期；改为发布单提交建候选版本、发布推进基线（支持回滚与版本对比，见 §5 / §7） |
| 多业务系统隔离 | 平台无用户/租户体系，`business_system_id` 是顶层隔离维度。所有业务数据表均通过 `business_system_id` 做数据隔离，查询强制过滤，写入自动注入（见 §2.5） |
| 并发发布 = 单闸 based_on 校验（作废-重选） | 修改 Flow **必须先关联到发布单**（版本在发布单上下文中创建，无游离版本）。版本创建时快照分叉基线 `flow_versions.based_on_baseline_version_id`；发布仅一个校验：`based_on == 当前基线`？相等 → 直接发布；不等 → 本次版本**不采用**（留作历史），用户二选一：① 选择其他版本（选择器仅展示 `based_on == 当前基线` 的版本）② 基于最新基线重建新版本。不做 3-way merge、不做内容比对。`change_set_flows` 删除 `expected_baseline_version_id`。详见 §4.5 / §5.3 / §5.5 / §5.7 |
| 版本记录分叉基线 | `flow_versions.based_on_baseline_version_id`：创建版本时快照当时该 Flow 基线版本（`is_baseline=1`），标识"该版本从哪个基线分叉"。**录制覆盖已有 Flow 时直接取覆盖动作时刻的最新基线**（不回溯录制开始时刻，简化处理；若录制中途他人发布，发布时由单闸校验拦下）。`change_set_flows.baseline_before_version_id`（发布时快照、供回滚）与之职责不同。见 §4.5 / §5.5 |
| 覆盖已有 Flow 必须先关联发布单 | 录制管理「覆盖已有 Flow」在生成新版本前，必须先选择/创建发布单把该 Flow 纳入（`change_set_flows` 行），版本在发布单上下文中创建。覆盖交互：选择发布单后，左右分栏展示「录制流水节点 | Flow 步骤」，Flow 节点可增删，支持把录制流水节点拖入 Flow 步骤序列。见 §5.3 / §5.4 / §5.7 |
| 编辑发布单可软删除忽略 Flow | `change_set_flows` 加 `deleted_at`：编辑时「忽略」某 Flow 仅置 `deleted_at=NOW()`（行保留、可恢复），不计入提交/发布范围。与 §5.7 的"选版本/重建"不同——后者 Flow 仍纳入、仅换发布目标版本，本特性是直接把 Flow 移出本发布单。见 §5.3 / §5.4 / §5.5 / §8 |
| 实体溯源锚点（两级 source_node_id） | 实体表 `pages/actions/apis` 加 `source_node_id` = **首次识别来源**（创建时写入、原地更新不覆盖），用于业务资产浏览时溯源/回链截图；`flow_step_entities.source_node_id` = **步骤级观测锚点**（每个版本各自的来源节点），用于回查该版本观测到的实体实际内容（如 api 的 request/response 明细），实体内部逻辑变动在此留痕。两者职责不同、不可混用。见 §4.1 / §4.2 / §4.3 / §4.6 / §8.3 |

---

## 1. 设计原则

- **原始录制与图谱分层**：`recording_instances` / `recording_nodes` 独立于图谱主表
- **主键**：所有表使用 `BIGINT AUTO_INCREMENT` 内部主键，无业务键字段
- **枚举值**：`VARCHAR(32)`，注释中列出允许值
- **关系存储**：实体间关系统一由 `graph_edges` 表承载，不用 JSON 数组存关系
- **Action 唯一性**：同一 `page_id` 下，`action_type` + `target_locator` 不重复
- **Page / Action / Api 均为单表、原地更新**：三者都不保留版本，属性变更直接 UPDATE 主表；Flow 是唯一带版本的实体（见 §0 / §4）
- **多业务系统隔离**：所有业务数据表通过 `business_system_id` 隔离，查询强制带 `WHERE business_system_id = ?`，写入自动注入

---

## 2. 表清单总览

```
业务系统层：
  business_systems         — 被测业务系统（多业务系统隔离）

录制层：
  recording_instances      — 录制会话元信息
  recording_nodes          — 录制事件明细行
  recording_media          — 截图/附件

图谱层：
  pages                    — 页面主表（单表，无版本）
  actions                  — 标准动作（单表，无版本）
  apis                     — 标准接口（单表，无版本）
  flows                    — 业务流程主表
  flow_versions            — 流程版本快照
  flow_step_entities       — 流程版本的步骤序列（contains/next 的权威源）
  graph_edges              — 图谱关系表（hosts/triggers/initiates 权威源 + contains/next 派生）

分类层：
  category_nodes           — 分类树节点（多级树形，parent_id 自引用）
  entity_category_links    — 实体 ↔ 分类多对多挂接（纯整理视图，不参与版本/图谱）

发布层：
  change_sets              — 发布单
  change_set_items         — 发布单条目（被变更的实体）
  change_set_flows         — 发布单选定的 Flow 及其版本

审计层：
  audit_logs               — 操作审计日志
```

---

## 2.5 `business_systems` — 被测业务系统

用途：**业务系统是多业务系统隔离的顶层实体**。平台没有用户/租户体系，所有业务数据（recording、page、action、api、flow、发布单、审计日志）均通过 `business_system_id` 归属到具体业务系统。不同业务系统之间的数据完全隔离。

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
| `name` | VARCHAR(255) | 业务系统名称，如 "基金交易系统" |
| `biz_domain` | VARCHAR(128) | 业务域名，如 "fund-trading"，用于路由、API 域名拼接 |
| `deleted_at` | DATETIME | 软删除标记，NULL = 正常；非 NULL = 已假删除 |
| `created_at` | DATETIME | |
| `updated_at` | DATETIME | |

索引：

- `KEY idx_bs_deleted (deleted_at)`

> **数据隔离规则**：所有业务数据表均通过 `business_system_id` FK → `business_systems.id` 做数据隔离。
> - **查询时强制过滤**：所有查询必须带 `WHERE business_system_id = :current_bs_id`，防止跨业务系统数据泄漏
> - **写入时自动注入**：新增记录时由应用层自动填充 `business_system_id`，不允许前端指定
> - **唯一约束包含**：所有跨业务系统不重复的唯一约束均包含 `business_system_id` 前缀

---

## 3. 录制层

### 3.1 `recording_instances`

用途：保存一次完整录制会话的元信息，是归一化的数据源。**纯事实表**：不含业务归属（biz_code/version 在保存为 Flow 时确认，归属 `flows` 表）。V1 仅支持浏览器插件录制（`source_type` 固定 `chrome_extension`），不引入 AI 录制模式。

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | 内部主键 |
| `business_system_id` | BIGINT FK | → `business_systems.id`，所属业务系统 |
| `name` | VARCHAR(255) | 录制名称 |
| `source_type` | VARCHAR(32) | 来源，V1 固定 `chrome_extension`（对齐原文档 `recording_mode`，V1 不引入 `ai` 模式） |
| `operator` | VARCHAR(128) | 录制操作人（原名 `operator_name`，统一为 `operator` 以与 `change_sets` / `audit_logs` 一致） |
| `remark` | VARCHAR(512) | 录制备注，说明本次录制目的/场景（恢复自原文档） |
| `status` | VARCHAR(16) | 录制状态：`pending`（录制中）/ `success`（已完成）/ `deleted`（已删除）。默认 `pending` |
| `started_at` | DATETIME | 录制开始时间 |
| `ended_at` | DATETIME | 录制结束时间；NULL = 录制中。超时自动封存：会话断开或 30 分钟无新事件时由后端写入（对齐原文档 `ended_at` 语义） |
| `deleted_at` | DATETIME | 软删除标记，NULL = 正常；非 NULL = 已假删除。与 `status='deleted'` 联动，查询时优先使用 `deleted_at` 判断可见性 |
| `created_at` | DATETIME | |
| `updated_at` | DATETIME | |

索引：

- `KEY idx_bs_operator (business_system_id, operator)`
- `KEY idx_bs_created_at (business_system_id, created_at)`
- `KEY idx_bs_status (business_system_id, status)`

### 3.2 `recording_nodes`

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | 内部主键 |
| `business_system_id` | BIGINT FK | → `business_systems.id`，所属业务系统（冗余，加速查询） |
| `instance_id` | BIGINT FK | → `recording_instances.id` |
| `node_type` | VARCHAR(16) | `api / route / click / input / select / noise` |
| `timestamp_ms` | BIGINT | 事件时间戳 |
| `page_title` | VARCHAR(255) | |
| `trace_id` | VARCHAR(128) | 同一页面上下文的分组标识 |

**API 节点**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `http_method` | VARCHAR(8) | GET / POST / PUT / DELETE |
| `path` | VARCHAR(1024) | 请求路径 |
| `base_url` | VARCHAR(512) | 请求域名 |
| `request_headers` | JSON | |
| `request_body` | JSON | |
| `response_status` | INT | HTTP 状态码 |
| `response_headers` | JSON | |
| `response_body` | JSON | |
| `cost_time_ms` | INT | |

**ACTION 节点**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `action_type` | VARCHAR(16) | `click / input / select` |
| `element_selector` | VARCHAR(512) | CSS 选择器 |
| `element_text` | VARCHAR(255) | 元素文本 |
| `element_title` | VARCHAR(255) | |
| `element_tag` | VARCHAR(64) | |
| `label_text` | VARCHAR(255) | 关联 label 文案 |
| `locator_candidates` | JSON | 多候选定位器 |
| `input_value` | TEXT | 仅 input/select，存原始值供上下文参考 |

**PAGE 节点**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `page_path` | VARCHAR(512) | 原始路由，如 `#/fundList` |

> **不持久化的事件类型（2026-08-04 确认）**：`htmlSource`（元素/页面 HTML 快照）与 `V_STORAGE`（本地存储变化）**不写入 `recording_nodes`**。
> - `htmlSource` 体积大、且 Robot Framework 执行阶段可重新采集，明细表无需沉淀；
> - `V_STORAGE` 属页面内部状态、与业务图谱（Flow/Page/Action/Api）无关。
> 原始插件仍可能产出此类事件，归一化层直接丢弃；若后续确需保留某次录制元素的 HTML 快照，改存 `recording_media` 附件，而非塞入明细行。

索引：

- `KEY idx_nodes_bs_instance (business_system_id, instance_id)`
- `KEY idx_nodes_bs_type (business_system_id, node_type)`
- `KEY idx_nodes_bs_timestamp (business_system_id, timestamp_ms)`

### 3.3 `recording_media`

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
| `business_system_id` | BIGINT FK | → `business_systems.id`，所属业务系统（冗余，加速查询） |
| `node_id` | BIGINT FK | → `recording_nodes.id` |
| `media_type` | VARCHAR(16) | `screenshot / attachment` |
| `file_path` | VARCHAR(1024) | |
| `created_at` | DATETIME | |

---

## 4. 图谱层

### 4.1 `pages` — 页面主表

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
| `business_system_id` | BIGINT FK | → `business_systems.id`，所属业务系统 |
| `name` | VARCHAR(255) | 页面名称 |
| `route_pattern` | VARCHAR(255) | 路由模式，如 `#/fundList` |
| `title` | VARCHAR(512) | 页面标题（录制自动采集 `document.title`） |
| `base_url` | VARCHAR(512) | 页面基础 URL，如 `https://fund.example.com`，用于跨环境回放拼接完整 URL |
| `source_node_id` | BIGINT | **首次识别来源**：实体身份首次被识别时对应的 `recording_nodes.id`（创建时写入），用于业务资产浏览时溯源 / 回链截图（`recording_media` 挂在该节点下）。录制被软删除后可能悬空，UI 显示"来源录制已删除"，逻辑引用，无 FK。 |
| `deleted_at` | DATETIME | 软删除标记，NULL = 正常；非 NULL = 已假删除（见 §5.4 step 5） |
| `created_at` | DATETIME | |
| `updated_at` | DATETIME | |

说明：页面为单表实体，与 `actions` / `apis` 一致，属性（`name` / `route_pattern` / `title`）**原地更新、无版本**。`pages` 无 `status` 字段，实体生命周期仅通过软删除（假删除）表达：删除仅置 `deleted_at`，不物理移除行；常规图谱/业务资产查询以 `deleted_at IS NULL` 过滤（见 §8.1 / §8.2）。页面承载哪些 Action、发起 / 触发哪些 Api 的关系由 `graph_edges` 按 `pages.id` 上下文承载，不在此表内冗余。所有页面数据按 `business_system_id` 隔离。**业务唯一性**：同一业务系统内未删除页面的 `route_pattern` 唯一（去重规则见 §9），可用生成列唯一索引兜底：`route_key` `GENERATED ALWAYS AS (IF(\`deleted_at\` IS NULL, \`route_pattern\`, NULL)) STORED` + `UNIQUE (business_system_id, route_key)`（NULL 不参与唯一约束，软删行自动豁免）。

### 4.2 `actions` — 标准动作

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
| `business_system_id` | BIGINT FK | → `business_systems.id`，所属业务系统 |
| `name` | VARCHAR(255) | 动作名称，推荐 `<type>-<target>` 格式 |
| `action_type` | VARCHAR(16) | `input / click / select` |
| `page_id` | BIGINT FK | → `pages.id`，Action 单归属 |
| `target_name` | VARCHAR(255) | 目标元素业务名称，如 "登录按钮" |
| `target_locator` | JSON | 定位规则（主定位器 + 备用，见下方结构） |
| `source_node_id` | BIGINT | **首次识别来源**：实体身份首次被识别时对应的 `recording_nodes.id`（创建时写入），用于业务资产浏览时溯源 / 回链截图。录制被软删除后可能悬空，逻辑引用，无 FK。 |
| `deleted_at` | DATETIME | 软删除标记，NULL = 正常；非 NULL = 已假删除（见 §5.4 step 5） |
| `created_at` | DATETIME | |
| `updated_at` | DATETIME | |

`target_locator` 结构：

```json
{
  "primary": { "type": "css", "value": "[data-testid='asset-row']" },
  "fallbacks": [
    { "type": "text", "value": "查询" }
  ]
}
```

locator 策略优先级：`data-trace-id > data-testid > id > css > text`

约束：

- `action_type` 仅允许 `input / click / select`
- 同一 `page_id` 下 `action_type + target_locator` 尽量不重复
- Action 修改后 **原地更新**（不产生版本行），`updated_at` 记录最后修改时间
- Action 触发哪些 Api 的关系由 `graph_edges` 承载，不在 actions 表内存 `api_ids`

### 4.3 `apis` — 标准接口

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
| `business_system_id` | BIGINT FK | → `business_systems.id`，所属业务系统 |
| `name` | VARCHAR(255) | 接口名称 |
| `method` | VARCHAR(8) | HTTP 方法 |
| `path_pattern` | VARCHAR(255) | 路径模式，如 `/api/trade/getFundDetail/{id}` |
| `source_node_id` | BIGINT | **首次识别来源**：实体身份首次被识别时对应的 `recording_nodes.id`（创建时写入），用于业务资产浏览时溯源 / 回链截图。录制被软删除后可能悬空，逻辑引用，无 FK。 |
| `deleted_at` | DATETIME | 软删除标记，NULL = 正常；非 NULL = 已假删除（见 §5.4 step 5） |
| `created_at` | DATETIME | |
| `updated_at` | DATETIME | |

说明：

- 不以实例 URL 为身份，以 `method + path_pattern` 为准
- **业务唯一性**：同一业务系统内未删除 Api 的 `method + path_pattern` 唯一（去重规则见 §9），可用生成列唯一索引兜底：`api_key` `GENERATED ALWAYS AS (IF(\`deleted_at\` IS NULL, CONCAT(\`method\`, ' ', \`path_pattern\`), NULL)) STORED` + `UNIQUE (business_system_id, api_key)`（NULL 不参与唯一约束，软删行自动豁免）
- Api 修改后 **原地更新**（不产生版本行）
- Api 与 Action/Page 的触发关系由 `graph_edges` 承载，不在 apis 表内存 `action_id` / `page_id`

### 4.4 `flows` — 业务流程主表

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
| `business_system_id` | BIGINT FK | → `business_systems.id`，所属业务系统 |
| `created_at` | DATETIME | |
| `updated_at` | DATETIME | |

说明：主表仅保留实体身份和生命周期：`id` / `business_system_id` / 时间戳。**不存版本指针**——基线版本由 `flow_versions.is_baseline=1` 标记，最新编辑版本 = `flow_versions` 中最新一行（按自增 `id` / `created_at` 判定，`version` 仅作展示）。`name`、`description` 等版本化字段在 `flow_versions` 中；`biz_domain` 属 `business_systems`，`entry_page_id` / `flow_type` / `status` 为旧版（V1.3）字段，简化版不保留。Flow 是否组合（Composite：原子 / 组合）由版本步骤中是否含 `entity_type='flow'` 子业务步骤推导（见 §4.6 / §4.7.1），不单独落 `flow_type` 字段。`flows` 无 `status` 字段，且 V1 不支持删除 Flow（业务资产只读 + 通过发布单演进），不设 `deleted_at`。**关联方向唯一**：仅 `flow_versions.flow_id → flows.id` 一个外键，无循环外键。

约束：

- Flow 不再通过实体版本比对推导 `needs_update`。版本推进分两段：**编辑 / 保存（edit / save）** 时生成新版本（新行即最新编辑版本，无指针推进）；**发布（publish）** 时才把基线标记 `is_baseline` 切换到用户在发布单中选定的版本。提交（commit）**不新建 Flow 版本**（发布单只记录"要把哪个已有版本晋升为基线"，见 §5.4 step 6）。基线版本（`is_baseline=1`）表示当前已发布的执行版本，与最新编辑版本可在「有未发布改动」时短暂不一致。

### 4.5 `flow_versions` — 流程版本快照

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
| `business_system_id` | BIGINT FK | → `business_systems.id`，所属业务系统（冗余，加速查询） |
| `flow_id` | BIGINT FK | → `flows.id` |
| `version` | VARCHAR(32) | 版本号 |
| `name` | VARCHAR(255) | 版本时的流程名称 |
| `description` | TEXT | 版本时的说明 |
| `operator` | VARCHAR(128) | 操作人 |
| `source_instance_id` | BIGINT | 来源录制实例 ID |
| `based_on_baseline_version_id` | BIGINT | **分叉基线**：创建该版本时该 Flow 基线版本（`is_baseline=1`）的 id 快照，标识"此版本从哪个基线分叉"。编辑/保存 Flow 时快照当时基线；**录制覆盖已有 Flow 时直接取覆盖动作时刻的最新基线**。发布校验的唯一裁决依据（见 §5.5 / §5.7）。NULL = 无分叉记录：新建 Flow 首版为 NULL（首次发布直接放行并设为基线，见 §5.5）；已有基线的 Flow 版本却为 NULL 属早期数据，按"基于旧基线"保守处理（发布时视为不通过） |
| `is_baseline` | TINYINT(1) | 基线标记：`1` = 该 Flow 当前已发布的执行版本（**同一 Flow 至多一个**），`0` = 候选 / 历史版本。发布时切换（见 §5.5 step 3），回滚时还原（见 §5.6）。默认 `0` |
| `created_at` | DATETIME | |

约束：

- `UNIQUE (business_system_id, flow_id, version)`
- `UNIQUE (flow_id, id)` — 候选键，仅服务 `change_set_flows` 的复合外键 `(flow_id, flow_version_id) → flow_versions (flow_id, id)`（见 §5.3），不参与业务查询
- `FOREIGN KEY (flow_id, based_on_baseline_version_id) REFERENCES flow_versions (flow_id, id)` — 分叉基线必须属于同一 Flow；NULL 允许（新建 Flow 首版，见字段说明）
- **同一 Flow 至多一个 `is_baseline=1` 的版本**：发布 / 回滚在事务内先置 0 再置 1（见 §5.5 step 3 / §5.6）；可配合生成列唯一索引兜底：`baseline_key` `GENERATED ALWAYS AS (IF(\`is_baseline\`=1, \`flow_id\`, NULL)) STORED` + `UNIQUE (business_system_id, baseline_key)`（NULL 不参与唯一约束）

说明：Flow 版本的步骤序列由 `flow_step_entities` 权威存储，`flow_versions` 只存版本元数据。`based_on_baseline_version_id` 记录版本血统，发布时校验"所选版本是否基于当前基线（`is_baseline=1`）"——**创建时间戳不可作为判据**（覆盖动作可能晚于录制开始，见 §5.7）。基线版本即 `is_baseline=1` 的版本，最新编辑版本即 `flow_versions` 中最新一行（按自增 `id` / `created_at` 判定，不依赖 `version` 字符串排序，`version` 仅作展示）。

### 4.6 `flow_step_entities` — 流程步骤

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
| `business_system_id` | BIGINT FK | → `business_systems.id`，所属业务系统（冗余，加速查询） |
| `flow_version_id` | BIGINT FK | → `flow_versions.id` |
| `step_order` | INT | 步骤顺序 |
| `entity_type` | VARCHAR(16) | `action / page / api / flow` |
| `entity_id` | BIGINT | 实体 ID，**引用规则见下方** |
| `source_node_id` | BIGINT | **步骤级观测锚点**：该步骤在对应录制中的实际节点 ID（`recording_nodes.id`）——如 api 步骤指向记录了 request/response 明细的 api 节点，action 步骤指向记录了元素信息的操作节点。用于：① 回查该版本观测到的实体**实际内容**（api 的请求/响应/耗时、元素的原始 selector），实体内部逻辑变动（身份未变、内容已变）即在此留痕；② 截图回链（`recording_media` 挂在该节点下）。**每个版本各自指向自己的节点**，区别于实体表 `source_node_id`（首次识别来源，见 §4.1 / §4.2 / §4.3 / §0）。库中手工添加的步骤可空 |
| `created_at` | DATETIME | |

**`entity_id` 引用规则**：

| `entity_type` | 指向 | 说明 |
|---------------|------|------|
| `page` | `pages.id` | 无版本，直接引用 |
| `action` | `actions.id` | 无版本，直接引用 |
| `api` | `apis.id` | 无版本，直接引用 |
| `flow` | `flow_versions.id` | 子 Flow 的具体版本 |

说明：`entity_id` 指向**具体版本**（子 Flow 引用到版本级）；派生 contains / next 边（见 §4.7.3）时，`graph_edges.from_id / to_id` 统一使用实体主表 id（子 Flow 用该版本所属的 `flows.id`）——graph_edges 表达实体级关系，版本细节仅保留在 `flow_step_entities` 行内，避免同一实体引用在两张表中 id 语义不一致。

约束：

- `UNIQUE (business_system_id, flow_version_id, step_order)`

说明：`flow_step_entities` 是 contains/next 关系的权威源。保存 Flow 版本时，派生写入 `graph_edges` 的 contains 和 next 边。

### 4.7 `graph_edges` — 图谱关系表

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
| `business_system_id` | BIGINT FK | → `business_systems.id`，所属业务系统（冗余，加速查询） |
| `from_type` | VARCHAR(16) | `page / action / api / flow` |
| `from_id` | BIGINT | 实体主表 ID（`pages.id` / `actions.id` / `apis.id` / `flows.id`） |
| `to_type` | VARCHAR(16) | `page / action / api / flow` |
| `to_id` | BIGINT | 实体主表 ID |
| `relation` | VARCHAR(32) | `hosts / triggers / initiates / contains / next` |
| `context_version_type` | VARCHAR(16) | `flow / page`，关系所属的版本上下文类型 |
| `context_version_id` | BIGINT | `flow_versions.id` 或 `pages.id` |
| `weight` | INT DEFAULT 0 | 步骤顺序或展示优先级 |
| `created_at` | DATETIME | |

约束：

- `UNIQUE KEY uk_edge (business_system_id, from_type, from_id, to_type, to_id, relation, context_version_type, context_version_id)`

索引：

- `KEY idx_ge_bs_from (business_system_id, from_type, from_id)` — 按业务系统 + 起点查
- `KEY idx_ge_bs_to (business_system_id, to_type, to_id)` — 按业务系统 + 终点查
- `KEY idx_ge_bs_context (business_system_id, context_version_type, context_version_id)` — 按业务系统 + 版本上下文查
- `KEY idx_ge_bs_relation (business_system_id, relation)` — 按业务系统 + 关系类型查

#### 4.7.1 关系矩阵

| relation | from → to | context_version_type | 权威源 | 写入时机 |
|----------|-----------|---------------------|--------|----------|
| `hosts` | page → action | page | graph_edges | 发布 Flow 基线时（按基线步骤重导） |
| `triggers` | action → api | page | graph_edges | 发布 Flow 基线时（按基线步骤重导） |
| `initiates` | page → api | page | graph_edges | 发布 Flow 基线时（按基线步骤重导） |
| `contains` | flow → entity | flow | flow_step_entities（派生） | 保存 Flow 版本时 |
| `next` | entity → entity | flow | flow_step_entities（派生） | 保存 Flow 版本时 |

> **导航关系不单列 relation**：`action → page` 与 `api → page`（即某动作 / 接口导致跳转到某页面）不新增独立 relation，而是从 `next` 在 Flow 有序步骤链中推导——当某个 `page` 步骤紧跟在 `action` / `api` 步骤之后时，该 `next` 边即表示这次导航 / 跳转。原 V2.4 的 `page_versions.triggered_by_action_id` / `triggered_by_api_id` 字段在简化版中由 `next` 推导替代，不再作为实体字段保留。

#### 4.7.2 `context_version_id` 语义

- `hosts` / `triggers` / `initiates`：`context_version_id` = `pages.id`，表示这条关系属于哪个 Page（当前状态）。**以 Flow 基线版本为准**：Page 的构成（承载的 action / 发起或触发的 api）由各 Flow 的基线步骤观察而来——发布任一 Flow 新基线时，按**全部已发布 Flow 基线步骤的并集**重算受影响 Page 的边（删旧写新），不保留历史版本行。**重算扫描范围 = 全部已发布 Flow 的基线步骤，不限于本次发布单涉及的 Flow**：某实体（如 Api X）从 Flow F 新基线中移除后，只要仍被任一其他 Flow（如 Flow G）的基线步骤引用，其"在 Page 中"的边依然保留；只有当全部已发布基线都不再引用它时，旧边才随重算清除，不残留"X 在 Page 中"的过期事实。
- `contains` / `next`：`context_version_id` = `flow_versions.id`，表示这条关系属于哪个 Flow 版本快照。Flow 版本变化时生成新行，旧行保留。

#### 4.7.3 写入时机

| 事件 | 写入 graph_edges |
|------|-----------------|
| 保存 Flow 版本 | 派生 contains + next 边（context = flow_versions.id） |
| 发布 Flow 基线（见 §5.5） | 重导受影响 Page 的 hosts + initiates + triggers 边（context = pages.id，按新基线步骤并集删旧写新）；contains / next 边见上一行 |

### 4.8 `category_nodes` — 分类树节点

用途：**按业务系统隔离的多级树形分类目录**，用于对 Flow / Page / Action / Api 四类实体做整理归类（如「某 Api 属于 XX 业务域的登录模块」）。分类是**纯整理视图**，不参与版本管理、不进入发布单流程、不参与 `graph_edges` 图谱查询与业务影响评估（见 `specs/2026-08-10-entity-category-management-v1.md`）。

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
| `business_system_id` | BIGINT FK | → `business_systems.id`，所属业务系统 |
| `parent_id` | BIGINT | 自引用 → `category_nodes.id`；NULL = 根节点 |
| `name` | VARCHAR(128) | 节点名称 |
| `sort_order` | INT | 同级排序，拖拽调整用 |
| `deleted_at` | DATETIME | 软删除标记，NULL = 正常；非 NULL = 已删除（删除含子节点时级联删除子孙节点及挂接行） |
| `created_at` | DATETIME | |
| `updated_at` | DATETIME | |

约束：

- `parent_id` 不能等于自身 `id`（禁止自嵌套）
- 同级下 `(business_system_id, parent_id, name)` 唯一（`deleted_at IS NULL` 时生效，软删行豁免，策略同 `pages.route_key` / `apis.api_key`）

索引：

- `KEY idx_cn_bs_parent (business_system_id, parent_id)` — 按业务系统 + 父节点查子树
- `KEY idx_cn_deleted (deleted_at)`

> **删除语义**：删除父节点时弹框确认「将同时删除 N 个子分类」，确认后**级联删除**该节点全部子孙节点，并清除其所有 `entity_category_links` 挂接行（实体本身不受影响，仅移除分类挂接）。

### 4.9 `entity_category_links` — 实体 ↔ 分类多对多挂接

用途：四类标准实体（flow / page / action / api）与分类节点的多对多挂接。同一实体可挂接多个分类（跨模块复用实体，如登录接口被多个业务引用）；一个分类节点可挂接多个实体。

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
| `business_system_id` | BIGINT FK | → `business_systems.id`，所属业务系统（冗余，加速查询） |
| `category_node_id` | BIGINT FK | → `category_nodes.id` |
| `entity_type` | VARCHAR(16) | `flow / page / action / api` |
| `entity_id` | BIGINT | 对应主表 id（与 `graph_edges` 同策略：不设 FK，避免跨表多态 FK） |
| `created_at` | DATETIME | |

索引 / 唯一键：

- `UNIQUE KEY uk_ecl (business_system_id, category_node_id, entity_type, entity_id)` — 同一实体在同一分类下不重复挂接
- `KEY idx_ecl_entity (business_system_id, entity_type, entity_id)` — 按实体反查其全部分类

> **查询规则**：所有查询强制带 `WHERE business_system_id = :current_bs_id`。实体详情编辑分类为树形多选，保存后增删挂接行（diff 增量）。查询某分类下实体时含**全部子孙分类**（MySQL 8 用 `WITH RECURSIVE`，V1 可在应用层按 `parent_id` 树遍历展开）。

---

## 5. 发布层

### 5.1 `change_sets` — 发布单

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
| `business_system_id` | BIGINT FK | → `business_systems.id`，所属业务系统 |
| `name` | VARCHAR(255) | 发布单名称，如 "修复资产查询页登录按钮定位" |
| `description` | TEXT | 变更说明 |
| `status` | VARCHAR(32) | `draft / committed / published`（可加 `rolled_back`） |
| `operator` | VARCHAR(128) | 操作人 |
| `published_at` | DATETIME | 发布时间（发布时填充，基线随之推进） |
| `deleted_at` | DATETIME | 软删除标记（作废发布单），NULL = 正常；非 NULL = 已作废。仅 `draft` 状态可作废，`committed / published` 后不可删 |
| `created_at` | DATETIME | |
| `updated_at` | DATETIME | |

### 5.2 `change_set_items` — 发布单条目（被变更的实体）

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
| `business_system_id` | BIGINT FK | → `business_systems.id`，所属业务系统（冗余，加速查询） |
| `change_set_id` | BIGINT FK | → `change_sets.id` |
| `entity_type` | VARCHAR(16) | `action / api / page`（被变更的实体，**不含 flow**） |
| `entity_id` | BIGINT | → `actions.id` / `apis.id` / `pages.id` |
| `change_type` | VARCHAR(32) | `create / update / delete` |
| `note` | VARCHAR(512) | 该条目的具体说明，如 "locator 从 css 改为 text" |
| `created_at` | DATETIME | 条目创建时间（条目创建后不可变，无 `updated_at`） |

约束：

- `UNIQUE (business_system_id, change_set_id, entity_type, entity_id)` — 同一发布单内同一实体不重复

> 实体变更为 **可选**：发布单的核心职责是批量晋升 Flow 基线（§5.3 / §5.5），实体变更仅在确有修改时捆绑提交，且不驱动 Flow 版本创建（见 §5.4）。

> `change_type='delete'` 表示 **软删除（假删除）** 被变更实体：提交时不物理删除行，仅置该实体的 `deleted_at`（见 §5.4 step 5 与 §4.1/§4.2/§4.3）。业务资产的硬删除在 V1 不做。

### 5.3 `change_set_flows` — 发布单选定的 Flow 及其版本

发布单 **不再** 由实体变更自动派生受影响 Flow。Flow 由用户 **主动选择** 纳入：对每个选定的 Flow，用户同时选择要晋升为基线的具体 `flow_version_id`（即 "这个发布单要把哪些 Flow 的哪个版本推上线"）。

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
| `business_system_id` | BIGINT FK | → `business_systems.id`，所属业务系统（冗余，加速查询） |
| `change_set_id` | BIGINT FK | → `change_sets.id` |
| `flow_id` | BIGINT FK | → `flows.id`（与 `flow_version_id` 组成复合 FK，见下） |
| `flow_version_id` | BIGINT FK | **复合外键** `(flow_id, flow_version_id) → flow_versions (flow_id, id)`：用户 **主动选定** 要晋升为该 Flow 基线的版本，数据库层保证该版本属于 `flow_id` 对应的 Flow |
| `baseline_before_version_id` | BIGINT | **快照字段，逻辑引用**（无 FK）：发布前该 Flow 的基线版本（`is_baseline=1`）快照（发布时填充，**仅作发布回滚锚点**，见 §5.6，不参与并发判定）。flow_versions 不可变不删除，故不会悬空；快照语义上不参与引用完整性 |
| `created_at` | DATETIME | |
| `deleted_at` | DATETIME | 软删除标记，NULL = 正常；非 NULL = 编辑发布单时「忽略」该 Flow（行保留、可恢复，不参与提交/发布与图谱计算，见 §5.4/§5.5/§8） |

约束：

- `UNIQUE (business_system_id, change_set_id, flow_id)` — 同一发布单内同一 Flow 不重复（已「忽略」的 Flow 仍占此唯一位，恢复后不重复）
- **复合外键** `FOREIGN KEY (flow_id, flow_version_id) REFERENCES flow_versions (flow_id, id)` — 引用列与被引用候选键 `UNIQUE (flow_id, id)`（见 §4.5），数据库层保证选定的版本属于该 Flow
- 两个版本快照字段职责分明、不可混用：`flow_versions.based_on_baseline_version_id`（版本创建时，版本血统 / 发布校验唯一裁决）、`baseline_before_version_id`（发布时，回滚锚点）
- `deleted_at` 非 NULL = 该 Flow 已在编辑时「忽略」：提交/发布仅处理 `deleted_at IS NULL` 的行；恢复（置 NULL）即重新纳入本发布单范围

### 5.4 发布单提交（commit）

```
1. 用户创建发布单（status='draft'）
2. （可选）用户添加实体变更到 change_set_items（page/action/api，change_type=create/update/delete）
3. 用户**主动选择**要纳入的 Flow 及其版本，写入 change_set_flows
   （flow_id + 主动选定的 flow_version_id；可借助 §8.2 查"引用某实体的 Flow"作为候选建议，
    但最终由用户逐条确认选择，系统不再自动派生）。
   **强口径：修改/覆盖 Flow 必须先关联到本发布单**——Flow 的新版本只在发布单上下文中创建
   （编辑 Flow 从发布单详情进入；录制「覆盖已有 Flow」必须先选择/创建发布单把该 Flow 纳入）。
   版本创建时其 `based_on_baseline_version_id` 由创建动作写入（见 §4.5 / §5.7）
   - 编辑时若用户「忽略」某 Flow：不物理删除行，仅置该 `change_set_flows` 行的 `deleted_at=NOW()`（软删除）；
     恢复时置回 NULL 即重新纳入。被忽略的 Flow 不参与提交/发布范围计算（见 §5.5）
4. 用户确认后提交（status→'committed'，updated_at 刷新）
5. 应用实体变更（仅当存在 change_set_items，按 change_type）：
   - create：新建实体行（deleted_at 保持 NULL）
   - update：action / api / page 原地更新主表字段，刷新 updated_at（三者均无版本）
   - delete（软删除 / 假删除）：不物理删除行，仅置 deleted_at=NOW()：
       · action / api：UPDATE actions/apis SET deleted_at=NOW()
       · page：UPDATE pages SET deleted_at=NOW()
     软删除后实体在常规图谱/业务资产查询中不可见（过滤 deleted_at IS NULL）
6. Flow 版本**不在此创建**：各 Flow 的版本由用户编辑/保存 Flow 时生成
   （新行即最新编辑版本，见 §7）；本发布单仅记录"要把哪个已有版本晋升为基线"
7. 写 audit_logs（action='commit'，detail 含变更的实体列表与选定的 Flow/版本列表；
   delete 类条目记 action='delete'）
```

> 设计要点：发布单的本质是 "批量晋升 Flow 基线"，而非 "侦测实体变化后自动建版本"。
> 因为 page/action/api 均为单表、无版本、也未必有实际改动，无法据其自动推导受影响 Flow 或自动创建 Flow 版本；
> 故改为由用户主动选择 Flow 版本。§8.2 仅作候选建议，不再自动绑定。实体变更若填写，则在提交时应用（含软删除）。

### 5.5 发布（publish）

提交仅确认 "要晋升哪些 Flow 版本"；发布才把选定版本真正推进为基线——这是发布单 "批量更改 Flow 基线" 的职责落点。

```
1. （可选，发布评审）用 §8.3 对比每个选定 Flow 的 baseline 版 vs 选定版本（flow_version_id）差异
2. 并发校验（单闸，详见 §5.7）：对每个 change_set_flows 中**未忽略**的 Flow（deleted_at IS NULL），
   比对 flow_versions(flow_version_id).based_on_baseline_version_id 与当前基线版本 id（该 Flow `is_baseline=1` 的 flow_versions）：
   - 相等 → 所选版本基于当前基线，✅ 通过，正常发布
   - 不等 → 所选版本基于旧基线，本次版本**不采用**（留作历史），该 Flow 发布受阻
     · 用户二选一：① 选择其他版本（选择器仅展示 based_on == 当前基线的版本）② 基于最新基线重建新版本
   - 若存在任一受阻项 → 整次发布失败，要求解决后再发（保证原子性）
   - **新建 Flow 特殊处理**：尚无基线版本（该 Flow 不存在 `is_baseline=1` 的 flow_versions）的新 Flow，其首版 `based_on_baseline_version_id` 亦为 NULL——首次发布**直接放行并设为基线**（无并发竞争者，这是"新建业务"与"覆盖/修改"在单闸校验下的唯一例外）；仅"已有基线的 Flow 版本 based_on 为 NULL（早期数据）"按保守拦截
3. 对每个未忽略且通过校验的 Flow（deleted_at IS NULL）：
   - 先快照 baseline_before_version_id = 当前基线版本 id（该 Flow `is_baseline=1` 的 flow_versions）
   - 再事务内切换基线标记：该 Flow 原 `is_baseline=1` 版本置 0，change_set_flows.flow_version_id 置 1
     （将用户选定的版本晋升为执行基线）
4. 同步图谱构成关系：按**全部**已发布 Flow 基线步骤的**并集**（不限于本次发布单涉及的 Flow），重导受影响 Page 的 hosts + initiates + triggers 边
   （删旧写新，context = pages.id，见 §4.7.3）——确保"实体在 Page 中"的关系以基线版本为准，
   基线中已移除的实体（如某 Api 从 Page 中删除）其旧关系边同步清除，不残留过期事实；
   反之，若该 Api 仍被其他 Flow 基线引用（如 Flow G 的基线），其边保留（扫描范围口径见 §4.7.2）
5. change_sets.status → 'published'，published_at 填充
6. 写 audit_logs（action='publish'，detail 含受影响 Flow 列表及其 baseline 前后版本）
```

### 5.6 回滚（rollback）

```
A. 回滚发布（publish rollback）：将本发布单关联的 Flow 的基线版本还原为
   change_set_flows.baseline_before_version_id（事务内：当前 `is_baseline=1` 版本置 0，
   快照版本置 1）；change_sets.status → 'rolled_back'。
   此操作只回退基线、不新建版本（Flow 回到发布前的执行版本）。
   回滚后同样按 §4.7.3 重导受影响 Page 的 hosts/initiates/triggers 边（以回退后的基线为准），
   使图谱构成关系与基线保持一致。

B. 版本回滚（version rollback）：针对单个 Flow，取其某一历史 flow_versions
   （如发布前基线或指定版本），新建一条 flow_versions（复制该历史版本步骤，
   版本号按递增规则生成，避免与 `UNIQUE (business_system_id, flow_id, version)` 冲突）。
   新行即最新编辑版本，无需指针更新；若回滚目标即执行版本，则将其 `is_baseline` 置 1
   （原基线版本置 0）。
   `flow_versions` 无 `change_type` 字段，回滚性质由 audit_logs（action='rollback'）标识。
```

> 设计要点：不再实时推导 `needs_update`。发布单是 "批量晋升 Flow 基线" 机制——用户主动选定 Flow 版本，
> 提交时记录、发布时推进基线；滞后态在写入时消除。§8.2 仅作候选建议（不再自动绑定），§8.3 用于发布前的版本对比。

### 5.7 并发冲突：基于分叉基线的"作废-重选"策略

**场景**：多人（如 Person1、Person2）基于相同 Flow 各自创建发布单并各自创建版本。若 Person1 率先发布，把基线标记切换到自己的版本（`is_baseline=1`），Person2 再发布时其选定版本的 `based_on_baseline_version_id` 已与当前基线不符——必须处理，否则会 **静默覆盖** Person1 的发布成果。

**机制**：

1. **修改 Flow 必须先关联到发布单（强口径）**：Flow 版本只在发布单上下文中创建（编辑从发布单详情进入；录制「覆盖已有 Flow」必须先选择/创建发布单）。不存在游离版本。
2. **版本创建时快照分叉基线**：编辑/保存 Flow 时，`flow_versions.based_on_baseline_version_id` = 当时基线版本 id（该 Flow `is_baseline=1` 的 flow_versions）；录制覆盖已有 Flow 时，**直接取覆盖动作时刻的最新基线**（不回溯录制开始时刻；若录制中途他人发布，由发布时校验拦下）。
3. **发布时单闸校验**：对每个未忽略 Flow，比对 `flow_versions(flow_version_id).based_on_baseline_version_id == 当前基线版本 id`（该 Flow `is_baseline=1`）？
   - **相等 → 直接发布**，基线推进到选定版本，无需任何合并；
   - **不等 → 本次版本不采用**（留作历史，不发布），该 Flow 发布受阻，用户二选一：
     - **① 选择其他版本**：从版本选择器重选——选择器仅展示 `based_on == 当前基线` 的版本（其余置灰并标注"基于旧基线 X"），选好后重新发布；
     - **② 基于最新基线重建**：以当前基线为底，重新编辑或重录生成新版本 Z'（`based_on = 当前基线`），`change_set_flows.flow_version_id := Z'` 后再发布。
   - **取舍**：冲突时 Person2 自己的 Flow 步骤改动**默认不自动并入**（选择其他版本则丢弃、重建则需重做）；但 `change_set_items` 里的 api/action 内部改动始终保留。
4. **原子性**：只要发布单内有任一 Flow 发布受阻，整次发布失败，全部换成基于当前基线的版本后再发。
5. **不丢历史**：被放弃的版本仍在 `flow_versions`（不可变快照），仅无法成为基线；原分叉版本保留供审计。
6. **回退式发布**：用户仍可选历史版本（`based_on` 为更早基线）做"回退式发布"，发布时同样按 `based_on == 当前基线` 校验；若用户明确选择历史版本，视为有意回退，正常放行并写审计。

> 设计要点：并发裁决只看"版本从哪个基线分叉"，不比对内容、不合并意图。发布校验从"多层闸门"简化为一行 `based_on == 当前基线`，配合"作废-重选"交互，堵住"早分叉晚落库/晚提交"盲区（版本基于旧基线，无论何时提交都会因 `based_on ≠ 当前基线` 被拦）。

---

## 6. 审计层

### 6.1 `audit_logs`

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
| `business_system_id` | BIGINT FK | → `business_systems.id`，所属业务系统 |
| `entity_type` | VARCHAR(16) | `page / action / api / flow / change_set` |
| `entity_id` | BIGINT | 实体 ID |
| `action` | VARCHAR(32) | `create / update / delete / commit / publish / rollback / normalize`（各场景见 §5.4 / §5.5 / §5.6 / §6.1.1） |
| `operator` | VARCHAR(128) | 操作人 |
| `detail` | JSON | 变更详情，见下方 JSON 结构定义 |
| `created_at` | DATETIME | |

### 6.1.1 `detail` JSON 结构

核心原则：**detail 应包含阅读者理解"发生了什么"所需的全部信息，不依赖其他表关联查询**。

```json
{
  "summary": "变更摘要，用于列表页直接展示",
  "changes": [
    {
      "field": "字段标识（程序使用）",
      "label": "字段显示名（UI 展示）",
      "old": "旧值（无旧值时为空字符串）",
      "new": "新值（无新值时为空字符串）"
    }
  ],
  "snapshot": {
    "name": "实体名称（冗余，不依赖关联查询）",
    "identity": "实体标识信息（如 route_pattern / path_pattern / method+path）",
    "version": "版本号（仅版本实体或涉及版本变更时）",
    "baseline": "基线版本号（仅基线变更时）"
  },
  "related_flows": [
    {
      "name": "关联 Flow 名称",
      "version_from": "变更前版本",
      "version_to": "变更后版本"
    }
  ]
}
```

#### 各字段说明

| 字段路径 | 类型 | 必填 | 说明 |
|---------|------|------|------|
| `summary` | `string` | ✅ | 人类可读的摘要，如「修改 Action「click-login-btn」的定位器」。列表页 `变更摘要` 列直接展示此值 |
| `changes[]` | `array` | ❌ | 字段级变更明细。无变更或为不可细化的操作（如删除）时可省略。`old` / `new` 为字符串，用于展示 diff 对比 |
| `changes[].field` | `string` | ✅ | 程序使用的字段标识，如 `target_locator` / `version` / `step_order` |
| `changes[].label` | `string` | ✅ | UI 展示的字段名，如 `目标定位器` / `版本` / `步骤顺序` |
| `changes[].old` | `string` | ✅ | 旧值，无旧值时为空字符串 |
| `changes[].new` | `string` | ✅ | 新值，无新值时为空字符串 |
| `snapshot` | `object` | ❌ | 实体快照。**冗余存储**，避免列表页查询时 JOIN 其他表 |
| `snapshot.name` | `string` | ❌ | 实体名称，如 Flow 名称 / Page 标题 / Action 名称 / Api 标识 |
| `snapshot.identity` | `string` | ❌ | 实体标识信息，如 Page 的 `route_pattern`、Action 的 `target_locator`、Api 的 `method + path_pattern` |
| `snapshot.version` | `string` | ❌ | 版本号，仅涉及版本变更时填写（如 `v1.2`） |
| `snapshot.baseline` | `string` | ❌ | 基线版本号，仅涉及基线变更时填写 |
| `related_flows[]` | `array` | ❌ | 关联的 Flow 变更列表，仅 `publish` / `commit` / `rollback` 操作时使用 |
| `related_flows[].name` | `string` | ✅ | Flow 名称 |
| `related_flows[].version_from` | `string` | ✅ | 变更前版本 |
| `related_flows[].version_to` | `string` | ✅ | 变更后版本 |

#### 按 action 类型的典型示例

**create — 创建 Flow**
```json
{
  "summary": "创建 Flow「用户登录流程」",
  "changes": [
    { "field": "name", "label": "名称", "old": "", "new": "用户登录流程" },
    { "field": "steps", "label": "步骤数", "old": "", "new": "4" }
  ],
  "snapshot": { "name": "用户登录流程" }
}
```

**update — 修改 Action 定位器**
```json
{
  "summary": "修改 Action「click-login-btn」的定位器",
  "changes": [
    { "field": "target_locator", "label": "目标定位器", "old": "#login-btn", "new": "#login-submit" }
  ],
  "snapshot": { "name": "click-login-btn", "identity": "#login-btn" }
}
```

**delete — 软删除 Page**
```json
{
  "summary": "删除 Page「#/login」",
  "snapshot": { "name": "登录页", "identity": "#/login" }
}
```

**rollback — 回滚 Flow 版本**
```json
{
  "summary": "Flow「用户登录流程」回滚 v1.2 → v1.0",
  "changes": [
    { "field": "version", "label": "版本", "old": "v1.2", "new": "v1.0" }
  ],
  "snapshot": { "name": "用户登录流程", "version": "v1.2", "baseline": "v1.0" }
}
```

**publish — 发布（发布单上线）**
```json
{
  "summary": "发布「登录模块重构」，推进 3 个 Flow 基线",
  "changes": [
    { "field": "baseline_count", "label": "基线推进数", "old": "", "new": "3" }
  ],
  "snapshot": { "name": "登录模块重构" },
  "related_flows": [
    { "name": "用户登录流程", "version_from": "v1.0", "version_to": "v1.2" },
    { "name": "注册验证流程", "version_from": "v1.0", "version_to": "v1.1" }
  ]
}
```

**commit — 提交发布单**
```json
{
  "summary": "提交发布单「登录模块重构」",
  "changes": [
    { "field": "flows", "label": "关联 Flow", "old": "", "new": "3 个" },
    { "field": "entities", "label": "实体变更", "old": "", "new": "2 项" }
  ],
  "snapshot": { "name": "登录模块重构" }
}
```

**normalize — 归一化清洗**
```json
{
  "summary": "录制实例 REC-003 触发归一化，生成 Flow「用户登录流程 - 回归」（3 个 Action、2 个 Page、1 个 Api）",
  "changes": [
    { "field": "actions", "label": "生成 Action", "old": "", "new": "3" },
    { "field": "pages", "label": "生成 Page", "old": "", "new": "2" },
    { "field": "apis", "label": "生成 Api", "old": "", "new": "1" }
  ],
  "snapshot": { "name": "用户登录流程 - 回归", "version": "v1.0" }
}
```

> 审计对象（`entity_type` / `entity_id`）只能是 `page / action / api / flow / change_set` 五类实体；归一化的产出以 Flow 为对象记录（`entity_type='flow'`），录制实例本身不直接作为审计对象（其元数据见 §3.1）。`snapshot.identity` 为实体标识（route_pattern / path_pattern / method+path），Flow 无对应标识时省略。

索引：

- `KEY idx_bs_entity (business_system_id, entity_type, entity_id, created_at)`
- `KEY idx_bs_operator (business_system_id, operator, created_at)`

---

## 7. 版本推进与基线管理（取消 `needs_update` 推导）

简化 V1 **不再实时推导 Flow 是否过期**（`needs_update` 字段 / 计算均已移除）。改为 **主动推进** 更贴合发布单工作流。

**版本从哪来**：Flow 是平台唯一带版本的实体。**修改 Flow 必须先关联到发布单**（强口径，见 §5.4）——用户编辑/保存某个 Flow 时即生成新 `flow_versions` 行，该行即最新编辑版本（版本号递增）；录制「覆盖已有 Flow」同样必须先在发布单上下文中进行，生成新版本（`source_instance_id` 溯源、`based_on` = 覆盖时刻最新基线）。page / action / api 均为单表、无版本，其属性在编辑时原地更新。**每个版本生成时快照 `flow_versions.based_on_baseline_version_id` = 当时基线版本 id（该 Flow `is_baseline=1` 的 flow_versions）**（记录版本血统，发布时唯一裁决依据，见 §4.5 / §5.5 / §5.7）。

**发布单的职责（见 §5.3 / §5.4 / §5.5 / §5.6）**：发布单本质是 "批量晋升 Flow 基线"——用户主动选择若干 Flow 及其版本，发布时把这些版本标记为各 Flow 的基线版本（`is_baseline=1`）。它 **不创建 Flow 版本**（版本由编辑产生），也 **不自动推导受影响 Flow**（实体无版本、未必有变动，无法据此推导）。

- **提交（commit）**：可选应用实体变更（change_set_items）；记录选定的 Flow 版本到 `change_set_flows`；不新建 Flow 版本。
- **发布（publish）**：把各选定 Flow 的基线标记切换到用户选定的 `flow_version_id`（事务内先置 0 再置 1），完成 "批量更改 Flow 基线"。
- **回滚**：发布回滚把基线标记还原到发布前快照版本（`baseline_before_version_id`）；版本回滚为单个 Flow 新建版本（复制该历史版本步骤，回滚性质由 audit_logs 的 `action='rollback'` 标识，见 §5.6 B）。

最新编辑版本（`flow_versions` 最新一行）与基线版本（`is_baseline=1`）仅在 "选定了非最新版本" 时可能不一致；基线版本始终表示当前已发布的执行版本，该标记支持发布 / 回滚与执行版本管理。

---

## 8. 图谱查询路径

### 8.1 按任意节点查关系图谱

> 所有 `hosts` / `initiates` / `triggers` 关系都挂在 `pages.id` 上下文下（见 §4.7.2），**以 Flow 基线版本为准**：发布基线时已按基线步骤重导（删旧写新），graph_edges 即当前基线真值，不残留"实体已从 Flow 移除"的过期边。因此 page 与 api 的双向归属只需按 `context_version_type='page' AND context_version_id = 该 page 的 id` 过滤即可，`action` 触发的 api 因 `triggers` 边也带 page 上下文而自动纳入，**无需回查 `actions` / `apis` 主表推断**。

> 软删除过滤：§8 各查询默认排除已软删除实体，叠加 `AND a.deleted_at IS NULL` / `AND ap.deleted_at IS NULL` / `AND p.deleted_at IS NULL`（按所 JOIN 的实体表），使已假删除的 action/api/page 不出现在图谱与受影响 Flow 发现结果中。发布单提交/发布范围查询额外叠加 `AND csf.deleted_at IS NULL`（csf = change_set_flows 别名），排除编辑时已「忽略」的 Flow。

**选 Page X**：查该 page 包含的 action 与 api。从 `graph_edges` 中取 `context_version_type='page'` 且 `context_version_id` 等于该 page 的 id 的行，筛选 `relation` 为 `hosts`（→ action）或 `initiates`/`triggers`（→ api）的边，JOIN `actions` / `apis` 取实体名称，输出每条边的关系来源（page承载 / page直接发起 / action触发）。

**选 Flow X**：查指定 Flow 版本的完整步骤链路。从 `graph_edges` 中取 `context_version_type='flow'` 且 `context_version_id` 等于指定 `flow_version_id` 的行，筛选 `relation` 为 `contains` 或 `next` 的边。

**选 Action X**：查指定 Action 的触发关系。从 `graph_edges` 中取 `context_version_type='page'` 且 `context_version_id` 等于该 Action 所属 page 的 id 的行，筛选 `from_id` 或 `to_id` 等于该 Action id 的边。

**选 Api X**：反向查包含该 api 的所有 page。从 `graph_edges` 中取 `context_version_type='page'`、`to_type='api'`、`to_id` 等于指定 api id 且 `relation` 为 `initiates` 或 `triggers` 的行，关联 `pages` 表取 page 名称，同时标注来源是 page 直接发起还是 action 触发。若仅看仍包含该 api 的 page，额外过滤 page 未被软删除。

#### 8.1.1 以 Api 为中心画关系图谱

给定 api，既查「是谁（哪个 action）触发的」，也查「这个 api 出现在 / 被哪些 page 调用」：`initiates` 表示 page 直接发起该 api；`triggers` 表示 page 下的某个 action 触发了它，page 即该边的 `context_version_id`（page 上下文）。注意：模型中没有 `api → page` 的边，api 是被触发的目标端，不会反向触发 page。

从 `graph_edges` 中取 `to_type='api'`、`to_id` 等于指定 api id 且 `relation` 为 `initiates` 或 `triggers` 的行。返回每一行包含：调用方式（page直接发起 / action触发）、触发该 api 的 action id 和名称（若有）、以及对应的 page id 和名称。同一 page 下多个 action 触发该 api 会各占一行；若只需看 page 列表，去重即可。

#### 8.1.2 从 Flow 顺序推导导航（action / api → page）

`action → page` 与 `api → page` 两类导航关系 **不单列 relation**，而是从 Flow 的有序步骤链 `next` 推导：当某个 `page` 步骤在 Flow 序列中紧跟在 `action` / `api` 步骤之后，那条 `next` 边就表示「该 action / api 导致跳转到此 page」。这样既不必新增关系表字段，又能复用 `contains` / `next` 的既有索引。

**正向查 action X 跳转到的 page**：从 `graph_edges` 中取 `context_version_type='flow'`、`relation='next'`、`from_type='action'`、`from_id` 等于指定 action id 且 `to_type='page'` 的行，关联 `pages` 表取 page 名称，同时返回所属的 `flow_version_id`。

**正向查 api Y 跳转到的 page**：同上，`from_type='api'`、`from_id` 等于指定 api id。

**反查 page B 的来源**：从 `graph_edges` 中取 `context_version_type='flow'`、`relation='next'`、`to_type='page'`、`to_id` 等于指定 page id 且 `from_type` 为 `action` 或 `api` 的行，关联 `actions` / `apis` 取来源实体的名称。

注意两点前提：

1. **覆盖率**：`next` 只存在于「步骤属于某个 Flow 版本」的情况下。若某次归一化观测到一次导航、但该导航从未被收进任何 Flow，则无对应 `next` 边，无法由此推导。
2. **Flow 步骤组成**：`api Y → page B` 要成为一条直接的 `next` 边，前提是 **api 也是该 Flow 的步骤**（`flow_step_entities.entity_type = 'api'`）。若 Flow 只建模 `page + action`、把 api 当作 action 的衍生（不进步骤表），则需用「`action X` `triggers` `api Y`」+「`action X` `next` `page B`」两跳拼出该导航。

### 8.2 按实体查引用该实体的 Flow（发布单候选建议）

该查询帮助用户在组装发布单时 **发现候选 Flow**：选定某 page / action / api 后，列出引用它的 Flow，供用户参考 "哪些 Flow 可能要纳入发布单"。注意：查询结果 **仅供建议**，不再自动写入 `change_set_flows`——最终纳入哪些 Flow、选哪个版本，由用户逐条主动决定（见 §5.3 / §5.4）。统一以 Flow 最新编辑版本（`flow_versions` 中最新一行）为入口。

**按 Page 查引用该 Page 的 Flow**：从 `flows` 表关联 `flow_versions` 最新一行，再关联 `flow_step_entities`，筛选 `entity_type='page'` 且 `entity_id` 等于指定 page id 的行，返回去重后的 Flow id 和名称。

**按 Action 查关联 Flow**：同上，`entity_type='action'`、`entity_id` 等于指定 action id。

**按 Api 查关联 Flow**：同上，`entity_type='api'`、`entity_id` 等于指定 api id。

### 8.3 Flow 版本对比（发布评审用）

发布单发布前，对比受影响 Flow 的基线版本（`is_baseline=1`，已发布执行版）与用户在发布单中选定的 `flow_version_id`（候选晋升版）的步骤差异。由于 Page / Action / Api 均为当前状态实体（无版本），版本对比聚焦 **构成差异**：步骤的实体身份（`entity_id`）与顺序（`step_order`）是否变化；属性级漂移（如 page 的 route_pattern）不在 Flow 版本内冻结。

对指定 Flow，对比其基线版本（`is_baseline=1`）与候选版本（`flow_version_id`）在 `flow_step_entities` 中的步骤差异。以 `step_order` + `entity_type` 为匹配键，分三部分比对：

- **removed**：基线版本有、候选版本无的步骤（基线 LEFT JOIN 候选，候选侧为 NULL）
- **added**：候选版本有、基线版本无的步骤（候选 LEFT JOIN 基线，基线侧为 NULL）
- **entity_changed**：两个版本都存在但 `entity_id` 不同的步骤（INNER JOIN 后 `entity_id` 不相等）

输出每项变更的 `step_order`、`entity_type`、变更类型以及两个版本各自的 `entity_id`。

> 结构级差异（步骤新增 / 删除 / 顺序变化）即由上述 `added` / `removed` 得出；属性变化（如某 page 的 route_pattern）因实体为当前状态不在此比对范围内。

**内容级对比（可选）**：两个版本 `entity_id` 相同（实体身份未变）但内部逻辑可能已变（如某 api 的响应体字段变化）——实体无版本、`apis` 主表体现不出，此时按两版步骤各自的 `source_node_id` 回查 `recording_nodes` 的 `request_body` / `response_body` / `cost_time_ms` 做内容差异展示（步骤级观测锚点，见 §4.6）。基线版本与候选版本步骤的 `source_node_id` 分别指向各自录制中的节点，原始明细 append-only 不覆盖，因此历史内容可回溯。

---

## 9. 归一化引擎去重规则

归一化引擎不依赖业务键做唯一性判断。所有去重均在 `business_system_id` 范围内进行，不同业务系统的数据不参与去重比对。

| 实体 | 去重维度 | 策略 |
|------|----------|------|
| **Page** | `business_system_id` + `route_pattern` 相同 → 同一页面 | 已存在则复用 `id`，原地更新属性（无版本） |
| **Action** | `business_system_id` + `page_id` + `action_type` + `target_locator` 近似匹配 → 同一动作 | 已存在则更新字段，不存在则新建 |
| **Api** | `business_system_id` + `method` + `path_pattern` 相同 → 同一接口 | 已存在则更新字段，不存在则新建 |

---

## 10. 枚举值总览

| 字段 | 允许值 |
|------|--------|
| `action_type` | `input / click / select` |
| `node_type` | `api / route / click / input / select / noise` |
| `relation` | `hosts / triggers / initiates / contains / next` |
| `context_version_type` | `flow / page` |
| `entity_type`（实体引用） | `action / page / api / flow` |
| `status`（录制实例） | `pending / success / deleted` |
| `status`（发布单） | `draft / committed / published`（可 `rolled_back`） |
| `change_type`（发布单条目） | `create / update / delete` |
| `media_type` | `screenshot / attachment` |

---

## 11. 索引建议

- **business_systems**：`deleted_at` 索引（软删除过滤）
- **recording_nodes**：`(business_system_id, instance_id)` 复合索引（按录制实例查节点）；`(business_system_id, node_type)` 复合索引（按类型筛选）
- **pages**：`(business_system_id, deleted_at)` 复合索引（软删除过滤）
- **actions**：`(business_system_id, page_id)` 复合索引（按 page 查 action）；`(business_system_id, action_type, page_id)` 复合索引（按类型+page 筛选）
- **apis**：`(business_system_id, method, path_pattern)` 复合索引（去重与按路径查）
- **flow_versions**：`(business_system_id, flow_id, version)` 唯一索引（同一 Flow 下版本号不重复）；`UNIQUE (flow_id, id)` 候选键（服务 §5.3 复合外键）；`(business_system_id, based_on_baseline_version_id)` 复合索引（发布校验按分叉基线查）；`(business_system_id, flow_id, is_baseline)` 复合索引（基线版本查询）；如需兜底唯一性可加生成列唯一索引 `(business_system_id, baseline_key)`（见 §4.5 约束）
- **flow_step_entities**：`(business_system_id, flow_version_id, step_order)` 唯一索引（同一版本内步骤顺序不重复）；`(business_system_id, entity_type, entity_id)` 复合索引（按实体反向查引用的 Flow）
- **graph_edges**：`(business_system_id, from_type, from_id, to_type, to_id, relation, context_version_type, context_version_id)` 唯一索引（防重复边）；`(business_system_id, from_type, from_id)` 复合索引（按起点查）；`(business_system_id, to_type, to_id)` 复合索引（按终点查）；`(business_system_id, context_version_type, context_version_id)` 复合索引（按版本上下文查）；`(business_system_id, relation)` 复合索引（按关系类型筛选）
- **category_nodes**：`(business_system_id, parent_id)` 复合索引（按父节点查子树）；`deleted_at` 索引（软删除过滤）
- **entity_category_links**：`(business_system_id, category_node_id, entity_type, entity_id)` 唯一索引（同一实体同一分类不重复）；`(business_system_id, entity_type, entity_id)` 复合索引（按实体反查分类）
- **change_sets**：`(business_system_id, status)` 复合索引（按状态筛选发布单）
- **change_set_flows**：`(business_system_id, change_set_id, flow_id)` 唯一索引（同一发布单内同一 Flow 不重复）；`(business_system_id, flow_id)` 复合索引（按 Flow 反查发布单）
- **change_set_items**：`(business_system_id, change_set_id, entity_type, entity_id)` 唯一索引（同一发布单内同一实体不重复）；`(business_system_id, entity_type, entity_id)` 复合索引（按实体反查发布单）
