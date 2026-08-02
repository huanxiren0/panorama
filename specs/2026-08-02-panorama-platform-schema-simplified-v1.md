# 业务全景平台 — 简化表结构设计 V1

日期：2026-08-02（最后更新 2026-08-03）
版本：V1（基于简化版本策略 + graph_edges 统一关系表 + 变更集）

---

## 0. 设计决策

| 决策 | 说明 |
|------|------|
| Action / Api 无版本 | 无法精准对比变化，原地更新 |
| Page 保留版本 | 唯一有稳定变化信号的锚点 |
| Flow 保留版本 | 基线版本用于执行与回归 |
| `flow_step_entities` 中 Page 锁定版本 | 对 `entity_type=page`，`entity_id` 指向 `page_versions.id` |
| `graph_edges` 统一关系表 | hosts/initiates/triggers 为权威源；contains/next 从 `flow_step_entities` 派生 |
| 变更集驱动 Page 版本 | Action/Api 修改通过变更集提交，触发受影响 Page 生成新版本 |
| 影响面评估 | 仅通过 Page 版本变化驱动 `needs_update` |

---

## 1. 设计原则

- **原始录制与图谱分层**：`recording_instances` / `recording_nodes` 独立于图谱主表
- **主键**：所有表使用 `BIGINT AUTO_INCREMENT` 内部主键，无业务键字段
- **枚举值**：`VARCHAR(32)`，注释中列出允许值
- **关系存储**：实体间关系统一由 `graph_edges` 表承载，不用 JSON 数组存关系
- **Action 唯一性**：同一 `page_id` 下，`action_type` + `input_binding`（或 `target_locator`）不重复
- **版本快照**：`page_versions` 只保存页面自身属性（name、route_pattern），不冗余 action_ids/api_ids

---

## 2. 表清单总览

```
录制层：
  recording_instances      — 录制会话元信息
  recording_nodes          — 录制事件明细行
  recording_media          — 截图/附件

图谱层：
  pages                    — 页面主表
  page_versions            — 页面版本快照
  actions                  — 标准动作（单表，无版本）
  apis                     — 标准接口（单表，无版本）
  flows                    — 业务流程主表
  flow_versions            — 流程版本快照
  flow_step_entities       — 流程版本的步骤序列（contains/next 的权威源）
  graph_edges              — 图谱关系表（hosts/triggers/initiates 权威源 + contains/next 派生）

变更层：
  change_sets              — 变更集
  change_set_items         — 变更集条目

审计层：
  audit_logs               — 操作审计日志
```

---

## 3. 录制层

### 3.1 `recording_instances`

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | 内部主键 |
| `name` | VARCHAR(255) | 录制名称 |
| `source_type` | VARCHAR(32) | 来源，V1 固定 `chrome_extension` |
| `operator_name` | VARCHAR(128) | 录制人 |
| `started_at` | DATETIME | 录制开始时间 |
| `ended_at` | DATETIME | 录制结束时间 |
| `status` | VARCHAR(32) | `draft / active / deprecated` |
| `noise_count` | INT DEFAULT 0 | 噪声事件数 |
| `raw_payload` | JSON | 原始录制摘要 |
| `created_at` | DATETIME | |
| `updated_at` | DATETIME | |

### 3.2 `recording_nodes`

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | 内部主键 |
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

索引：

- `KEY idx_instance_id (instance_id)`
- `KEY idx_node_type (node_type)`
- `KEY idx_timestamp (timestamp_ms)`

### 3.3 `recording_media`

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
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
| `current_version_id` | BIGINT FK | → `page_versions.id`，当前生效版本 |
| `created_at` | DATETIME | |
| `updated_at` | DATETIME | |

说明：主表仅保留实体身份和生命周期。`name`、`route_pattern` 等属性字段在 `page_versions` 中，通过 `current_version_id` 间接获取。`status` 是实体级操作（如废弃整个页面），不依赖版本。

### 4.2 `page_versions` — 页面版本快照

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
| `page_id` | BIGINT FK | → `pages.id` |
| `version` | VARCHAR(32) | 版本号，如 `V1.0`、`V1.1` |
| `name` | VARCHAR(255) | 版本时的页面名称 |
| `route_pattern` | VARCHAR(255) | 版本时的路由模式 |
| `change_description` | TEXT | 变更说明（来自变更集） |
| `change_type` | VARCHAR(32) | `create / update / rollback` |
| `operator` | VARCHAR(128) | 操作人 |
| `created_at` | DATETIME | |

约束：

- `UNIQUE (page_id, version)`

说明：`page_versions` 保存不可变快照。当页面的 `route_pattern` 变化，或该页面关联的 Action/Api 发生变化时，通过变更集提交触发新版本行；`pages.current_version_id` 随之更新。

### 4.3 `actions` — 标准动作

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
| `name` | VARCHAR(255) | 动作名称，推荐 `<type>-<target>` 格式 |
| `action_type` | VARCHAR(16) | `input / click / select` |
| `page_id` | BIGINT FK | → `pages.id`，Action 单归属 |
| `target_name` | VARCHAR(255) | 目标元素业务名称，如"登录按钮" |
| `target_locator` | JSON | 定位规则，见下方结构 |
| `fallback_locators` | JSON | 备用定位器列表 |
| `input_binding` | VARCHAR(128) | 输入绑定槽位（仅 input/select），如 `asset_code` |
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
- 同一 `page_id` 下 `action_type + input_binding`（或 `target_locator`）尽量不重复
- Action 修改后**原地更新**（不产生版本行），`updated_at` 记录最后修改时间
- Action 触发哪些 Api 的关系由 `graph_edges` 承载，不在 actions 表内存 `api_ids`

### 4.4 `apis` — 标准接口

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
| `name` | VARCHAR(255) | 接口名称 |
| `method` | VARCHAR(8) | HTTP 方法 |
| `path_pattern` | VARCHAR(255) | 路径模式，如 `/api/trade/getFundDetail/{id}` |
| `created_at` | DATETIME | |
| `updated_at` | DATETIME | |

说明：

- 不以实例 URL 为身份，以 `method + path_pattern` 为准
- Api 修改后**原地更新**（不产生版本行）
- Api 与 Action/Page 的触发关系由 `graph_edges` 承载，不在 apis 表内存 `action_id` / `page_id`

### 4.5 `flows` — 业务流程主表

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
| `baseline_version_id` | BIGINT FK | → `flow_versions.id`，基线版本 |
| `current_version_id` | BIGINT FK | → `flow_versions.id`，当前最新版本 |
| `created_at` | DATETIME | |
| `updated_at` | DATETIME | |

说明：主表仅保留实体身份和生命周期。`name`、`flow_type`、`biz_domain`、`description`、`entry_page_id` 等字段在 `flow_versions` 中，通过 `current_version_id` 间接获取。`status` 是实体级操作（如废弃整个 Flow），不依赖版本。

约束：

- `flow_type` 仅允许 `atomic / composite`（该字段在 `flow_versions` 中）
- Composite Flow 通过 `flow_step_entities` 中 `entity_type=flow` 引用子 Flow
- `needs_update` **不落库**，实时推导（见 §7）

### 4.6 `flow_versions` — 流程版本快照

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
| `flow_id` | BIGINT FK | → `flows.id` |
| `version` | VARCHAR(32) | 版本号 |
| `name` | VARCHAR(255) | 版本时的流程名称 |
| `flow_type` | VARCHAR(16) | `atomic / composite` |
| `description` | TEXT | 版本时的说明 |
| `change_type` | VARCHAR(32) | `create / update / rollback` |
| `operator` | VARCHAR(128) | 操作人 |
| `source_instance_id` | BIGINT | 来源录制实例 ID |
| `created_at` | DATETIME | |

约束：

- `UNIQUE (flow_id, version)`

说明：Flow 版本的步骤序列由 `flow_step_entities` 权威存储，`flow_versions` 只存版本元数据。

### 4.7 `flow_step_entities` — 流程步骤

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
| `flow_version_id` | BIGINT FK | → `flow_versions.id` |
| `step_order` | INT | 步骤顺序 |
| `entity_type` | VARCHAR(16) | `action / page / api / flow` |
| `entity_id` | BIGINT | 实体 ID，**引用规则见下方** |
| `source_node_id` | BIGINT | 来源录制节点 ID，用于截图回链 |
| `created_at` | DATETIME | |

**`entity_id` 引用规则**：

| `entity_type` | 指向 | 说明 |
|---------------|------|------|
| `page` | `page_versions.id` | 锁定版本，用于 `needs_update` 比对 |
| `action` | `actions.id` | 无版本，直接引用 |
| `api` | `apis.id` | 无版本，直接引用 |
| `flow` | `flow_versions.id` | 子 Flow 的版本，用于 Composite Flow |

约束：

- `UNIQUE (flow_version_id, step_order)`

说明：`flow_step_entities` 是 contains/next 关系的权威源。保存 Flow 版本时，派生写入 `graph_edges` 的 contains 和 next 边。

### 4.8 `graph_edges` — 图谱关系表

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
| `from_type` | VARCHAR(16) | `page / action / api / flow` |
| `from_id` | BIGINT | 实体主表 ID（`pages.id` / `actions.id` / `apis.id` / `flows.id`） |
| `to_type` | VARCHAR(16) | `page / action / api / flow` |
| `to_id` | BIGINT | 实体主表 ID |
| `relation` | VARCHAR(32) | `hosts / triggers / initiates / contains / next` |
| `context_version_type` | VARCHAR(16) | `flow / page`，关系所属的版本上下文类型 |
| `context_version_id` | BIGINT | `flow_versions.id` 或 `page_versions.id` |
| `weight` | INT DEFAULT 0 | 步骤顺序或展示优先级 |
| `created_at` | DATETIME | |

约束：

- `UNIQUE KEY uk_edge (from_type, from_id, to_type, to_id, relation, context_version_type, context_version_id)`

索引：

- `KEY idx_from (from_type, from_id)` — 按起点查
- `KEY idx_to (to_type, to_id)` — 按终点查
- `KEY idx_context (context_version_type, context_version_id)` — 按版本上下文查
- `KEY idx_relation (relation)` — 按关系类型查

#### 4.8.1 关系矩阵

| relation | from → to | context_version_type | 权威源 | 写入时机 |
|----------|-----------|---------------------|--------|----------|
| `hosts` | page → action | page | graph_edges | 创建 Page 新版本时 |
| `triggers` | action → api | page | graph_edges | 创建 Page 新版本时 |
| `initiates` | page → api | page | graph_edges | 创建 Page 新版本时 |
| `contains` | flow → entity | flow | flow_step_entities（派生） | 保存 Flow 版本时 |
| `next` | entity → entity | flow | flow_step_entities（派生） | 保存 Flow 版本时 |

#### 4.8.2 `context_version_id` 语义

- `hosts` / `triggers` / `initiates`：`context_version_id` = `page_versions.id`，表示这条关系属于哪个 Page 版本快照。Page 版本变化时生成新行，旧行保留。
- `contains` / `next`：`context_version_id` = `flow_versions.id`，表示这条关系属于哪个 Flow 版本快照。Flow 版本变化时生成新行，旧行保留。

#### 4.8.3 写入时机

| 事件 | 写入 graph_edges |
|------|-----------------|
| 保存 Flow 版本 | 派生 contains + next 边（context = flow_versions.id） |
| 创建 Page 新版本（含变更集提交） | 写入 hosts + initiates + triggers 边（context = page_versions.id） |

---

## 5. 变更层

### 5.1 `change_sets` — 变更集

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
| `name` | VARCHAR(255) | 变更集名称，如"修复资产查询页登录按钮定位" |
| `description` | TEXT | 变更说明 |
| `status` | VARCHAR(32) | `draft / committed` |
| `operator` | VARCHAR(128) | 操作人 |
| `committed_at` | DATETIME | 提交时间（提交时填充） |
| `created_at` | DATETIME | |
| `updated_at` | DATETIME | |

### 5.2 `change_set_items` — 变更集条目

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
| `change_set_id` | BIGINT FK | → `change_sets.id` |
| `entity_type` | VARCHAR(16) | `action / api / page` |
| `entity_id` | BIGINT | → `actions.id` / `apis.id` / `pages.id` |
| `change_type` | VARCHAR(32) | `create / update / delete` |
| `note` | VARCHAR(512) | 该条目的具体说明，如"locator 从 css 改为 text" |

约束：

- `UNIQUE (change_set_id, entity_type, entity_id)` — 同一变更集内同一实体不重复

### 5.3 变更集提交流程

```
1. 用户编辑 Action/Api → 暂存到 change_set_items
2. 用户提交变更集
3. 系统收集受影响的 page_id 集合：
   - entity_type=action → 取 actions.page_id
   - entity_type=api    → 通过 graph_edges 反查（initiates/triggers 关联的 page）
   - entity_type=page   → 直接取 entity_id
4. 对每个受影响的 page，生成新 page_versions 行：
   - version = 递增
   - name / route_pattern = 从当前 page 信息复制
   - change_description = change_sets.description
   - change_type = 'update'
   - operator = change_sets.operator
5. 更新 pages.current_version_id 指向新版本
6. 写入新的 graph_edges 行（hosts/triggers/initiates，context = 新 page_versions.id）
7. change_sets.status → 'committed'，committed_at 填充
8. needs_update 自动传导到引用该 Page 的 Flow
```

---

## 6. 审计层

### 6.1 `audit_logs`

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
| `entity_type` | VARCHAR(16) | `page / action / api / flow / change_set` |
| `entity_id` | BIGINT | 实体 ID |
| `action` | VARCHAR(32) | `create / update / delete / rollback / commit` |
| `operator` | VARCHAR(128) | 操作人 |
| `detail` | JSON | 变更详情 |
| `created_at` | DATETIME | |

---

## 7. `needs_update` 推导

`needs_update` **不存储在表中**，通过以下 SQL 实时计算：

```sql
-- 查询所有 needs_update 的 Flow
SELECT DISTINCT f.id, f.name
FROM flows f
JOIN flow_versions fv ON fv.id = f.baseline_version_id
JOIN flow_step_entities fse ON fse.flow_version_id = fv.id
JOIN page_versions pv ON pv.id = fse.entity_id  -- entity_type='page'
JOIN pages p ON p.id = pv.page_id
WHERE f.baseline_version_id IS NOT NULL
  AND fse.entity_type = 'page'
  AND p.current_version_id != pv.id;
```

逻辑：

1. 遍历所有有基线的 Flow
2. 取出其基线版本中 `entity_type='page'` 的步骤
3. 每个 Page 步骤锁定的 `page_versions.id` 与 `pages.current_version_id` 比较
4. **任一 Page 的版本不一致 → Flow `needs_update`**

说明：
- Action 或 Api 的修改不直接触发 `needs_update`
- Action/Api 修改通过变更集提交 → 触发 Page 新版本 → needs_update 传导

---

## 8. 图谱查询路径

### 8.1 按任意节点查关系图谱

```sql
-- 选 Page X，看当前图谱（hosts/initiates/triggers）
SELECT ge.*
FROM graph_edges ge
JOIN pages p ON p.id = :page_id
JOIN page_versions pv ON pv.id = p.current_version_id
WHERE ge.context_version_type = 'page'
  AND ge.context_version_id = pv.id
  AND (ge.from_id = :page_id OR ge.to_id = :page_id);

-- 选 Flow X，看完整链路（contains/next）
SELECT ge.*
FROM graph_edges ge
WHERE ge.context_version_type = 'flow'
  AND ge.context_version_id = :flow_version_id
  AND ge.relation IN ('contains', 'next');

-- 选 Action X，看触发关系
SELECT ge.*
FROM graph_edges ge
JOIN actions a ON a.id = :action_id
JOIN pages p ON p.id = a.page_id
JOIN page_versions pv ON pv.id = p.current_version_id
WHERE ge.context_version_type = 'page'
  AND ge.context_version_id = pv.id
  AND (ge.from_id = :action_id OR ge.to_id = :action_id);

-- 选 Api X，看触发/发起关系
SELECT ge.*
FROM graph_edges ge
WHERE ge.relation IN ('triggers', 'initiates')
  AND ge.to_id = :api_id;
-- 注：Api 无版本，关系通过 page_versions 上下文承载
-- 如需限定当前版本，JOIN page 拿 current_version_id
```

### 8.2 按实体查受影响 Flow

```sql
-- 按 Page 查受影响 Flow（直接，版本比对）
SELECT DISTINCT f.id, f.name
FROM flows f
JOIN flow_versions fv ON fv.id = f.baseline_version_id
JOIN flow_step_entities fse ON fse.flow_version_id = fv.id
JOIN page_versions pv ON pv.id = fse.entity_id
JOIN pages p ON p.id = pv.page_id
WHERE fse.entity_type = 'page'
  AND pv.page_id = :page_id
  AND p.current_version_id != pv.id;

-- 按 Action 查关联 Flow
SELECT DISTINCT f.id, f.name
FROM flows f
JOIN flow_versions fv ON fv.id = f.baseline_version_id
JOIN flow_step_entities fse ON fse.flow_version_id = fv.id
WHERE fse.entity_type = 'action'
  AND fse.entity_id = :action_id;

-- 按 Api 查关联 Flow
SELECT DISTINCT f.id, f.name
FROM flows f
JOIN flow_versions fv ON fv.id = f.baseline_version_id
JOIN flow_step_entities fse ON fse.flow_version_id = fv.id
WHERE fse.entity_type = 'api'
  AND fse.entity_id = :api_id;
```

---

## 9. 归一化引擎去重规则

归一化引擎不依赖业务键做唯一性判断：

| 实体 | 去重维度 | 策略 |
|------|----------|------|
| **Page** | `route_pattern` 相同 → 同一页面 | 已存在则复用 `id`，新建 `page_versions` 行 |
| **Action** | `page_id` + `action_type` + `input_binding`（或 `target_locator` 近似匹配）→ 同一动作 | 已存在则更新字段，不存在则新建 |
| **Api** | `method` + `path_pattern` 相同 → 同一接口 | 已存在则更新字段，不存在则新建 |

---

## 10. 枚举值总览

| 字段 | 允许值 |
|------|--------|
| `flow_type` | `atomic / composite` |
| `action_type` | `input / click / select` |
| `node_type` | `api / route / click / input / select / noise` |
| `relation` | `hosts / triggers / initiates / contains / next` |
| `context_version_type` | `flow / page` |
| `status`（实体） | `draft / active / deprecated` |
| `status`（变更集） | `draft / committed` |
| `change_type`（版本） | `create / update / rollback` |
| `change_type`（变更集条目） | `create / update / delete` |
| `media_type` | `screenshot / attachment` |

---

## 11. 索引建议

```sql
-- recording_nodes
CREATE INDEX idx_nodes_instance ON recording_nodes(instance_id);
CREATE INDEX idx_nodes_type ON recording_nodes(node_type);

-- pages
CREATE INDEX idx_pages_current_version ON pages(current_version_id);

-- page_versions
CREATE UNIQUE INDEX uk_page_versions ON page_versions(page_id, version);
CREATE INDEX idx_pv_page_id ON page_versions(page_id);

-- actions
CREATE INDEX idx_actions_page ON actions(page_id);
CREATE INDEX idx_actions_type ON actions(action_type, page_id);

-- apis
CREATE INDEX idx_apis_method_path ON apis(method, path_pattern);

-- flow_versions
CREATE UNIQUE INDEX uk_flow_versions ON flow_versions(flow_id, version);

-- flow_step_entities
CREATE UNIQUE INDEX uk_flow_steps ON flow_step_entities(flow_version_id, step_order);
CREATE INDEX idx_fse_entity ON flow_step_entities(entity_type, entity_id);

-- graph_edges
CREATE UNIQUE INDEX uk_edge ON graph_edges(from_type, from_id, to_type, to_id, relation, context_version_type, context_version_id);
CREATE INDEX idx_ge_from ON graph_edges(from_type, from_id);
CREATE INDEX idx_ge_to ON graph_edges(to_type, to_id);
CREATE INDEX idx_ge_context ON graph_edges(context_version_type, context_version_id);
CREATE INDEX idx_ge_relation ON graph_edges(relation);

-- change_sets
CREATE INDEX idx_cs_status ON change_sets(status);

-- change_set_items
CREATE UNIQUE INDEX uk_csi_entity ON change_set_items(change_set_id, entity_type, entity_id);
CREATE INDEX idx_csi_entity ON change_set_items(entity_type, entity_id);
```
