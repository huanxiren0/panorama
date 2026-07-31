# 业务全景平台 — 执行层表结构设计

日期：2026-07-22
版本：V1.0（独立文档，与图谱层表结构设计配套）

---

## 1. 设计说明

执行层由外部 Robot Framework 平台通过 REST API 写入，Panorama 负责存储、展示和分析。

- 执行必须绑定到某个 Flow 基线版本，确保可复现
- 步骤执行结果必须绑定到具体实体版本，与 `flow_step_entities` 中声明的版本一致
- 失败分析定位到具体实体版本

---

## 2. 表结构

### 2.1 `execution_logs` — 执行日志

用途：存储外部 Robot Framework 平台回写的执行结果。

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | BIGINT PK AUTO_INCREMENT | 是 | 内部主键 |
| `execution_id` | VARCHAR(128) | 是 | 外部平台生成的执行 ID |
| `flow_id` | BIGINT | 是 | 关联的业务 Flow ID |
| `flow_version_id` | BIGINT | 是 | 执行时使用的 Flow 版本 ID，引用 `flow_versions.id`，通常是 `flows.baseline_version_id` |
| `flow_version` | VARCHAR(32) | 是 | 执行时的 Flow 版本号（冗余，便于展示） |
| `source_platform` | VARCHAR(64) | 是 | 来源平台标识，如 `robot-framework` |
| `status` | VARCHAR(32) | 是 | 执行结果：`passed` / `failed` / `error` |
| `started_at` | DATETIME | 是 | 外部平台记录的执行开始时间 |
| `finished_at` | DATETIME | 是 | 外部平台记录的执行结束时间 |
| `duration_ms` | BIGINT | 是 | 执行时长（毫秒） |
| `environment` | VARCHAR(64) | 是 | 执行环境 |
| `operator` | VARCHAR(128) | 是 | 执行人 |
| `report_url` | VARCHAR(1024) | 否 | 外部平台生成的执行报告 URL |
| `raw_data` | JSON | 否 | 外部平台传入的原始执行数据 |
| `created_at` | DATETIME | 是 | Panorama 接收时间 |
| `updated_at` | DATETIME | 是 | 更新时间 |

索引：

- `UNIQUE KEY uk_execution_id (execution_id)`
- `KEY idx_flow_id (flow_id)`
- `KEY idx_flow_version_id (flow_version_id)`
- `KEY idx_status (status)`
- `KEY idx_started_at (started_at)`

### 2.2 `step_execution_logs` — 步骤级执行日志

用途：记录每个 Flow 步骤的执行结果（步骤类型为 action / page / api）。

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | BIGINT PK AUTO_INCREMENT | 是 | 内部主键 |
| `execution_id` | BIGINT | 是 | 所属执行日志 ID |
| `step_order` | INT | 是 | 步骤序号，对应 Flow 的步骤顺序 |
| `entity_type` | VARCHAR(16) | 是 | 步骤实体类型：`action` / `page` / `api` |
| `entity_id` | BIGINT | 是 | 执行的实体 ID |
| `entity_version_id` | BIGINT | 是 | 执行的实体版本 ID（action_versions / page_versions / api_versions 的 id） |
| `entity_version` | VARCHAR(32) | 是 | 执行的实体版本号 |
| `entity_key` | VARCHAR(128) | 是 | 执行的实体业务键 |
| `status` | VARCHAR(32) | 是 | 步骤执行结果：`passed` / `failed` / `skipped` / `error` |
| `started_at` | DATETIME | 是 | 步骤开始时间 |
| `finished_at` | DATETIME | 是 | 步骤结束时间 |
| `duration_ms` | BIGINT | 是 | 步骤执行时长 |
| `failure_reason` | TEXT | 否 | 失败原因描述 |
| `failure_type` | VARCHAR(32) | 否 | 失败类型分类 |
| `failure_screenshot_url` | VARCHAR(1024) | 否 | 失败截图 URL |

索引：

- `KEY idx_execution_id (execution_id)`
- `KEY idx_entity_version (entity_type, entity_id, entity_version)`

### 2.3 `failure_analyses` — 失败分析结果

用途：记录执行失败后的自动分析结果和重测状态。失败定位到具体步骤实体版本。

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | BIGINT PK AUTO_INCREMENT | 是 | 内部主键 |
| `execution_log_id` | BIGINT | 是 | 关联的执行日志 ID |
| `flow_id` | BIGINT | 是 | 关联的业务 Flow ID |
| `flow_version_id` | BIGINT | 是 | 执行时使用的 Flow 版本 ID |
| `failed_step_order` | INT | 是 | 失败的步骤序号 |
| `failed_entity_type` | VARCHAR(16) | 是 | 失败实体类型：`action` / `page` / `api` |
| `failed_entity_id` | BIGINT | 是 | 失败实体 ID |
| `failed_entity_version_id` | BIGINT | 是 | 失败实体版本 ID |
| `failed_entity_version` | VARCHAR(32) | 是 | 失败实体版本号 |
| `failed_entity_key` | VARCHAR(128) | 是 | 失败实体业务键 |
| `failure_type` | VARCHAR(32) | 是 | 失败类型分类 |
| `failure_reason` | TEXT | 是 | 详细的失败原因分析 |
| `affected_flow_ids` | JSON | 是 | 受影响的业务 Flow ID 列表（即基线版本包含该失败实体版本的 Flow） |
| `retest_status` | VARCHAR(32) | 是 | 重测状态：`pending` / `retesting` / `completed` / `failed` / `skipped` |
| `retest_old_version` | VARCHAR(32) | 否 | 重测前的实体版本号 |
| `retest_new_version` | VARCHAR(32) | 否 | 重测后的实体版本号 |
| `version_diff` | JSON | 否 | 重测前后实体版本差异详情 |
| `retest_passed` | TINYINT(1) | 否 | 重测是否通过 |
| `retest_completed_at` | DATETIME | 否 | 重测完成时间 |
| `created_at` | DATETIME | 是 | 分析结果创建时间 |
| `updated_at` | DATETIME | 是 | 更新时间 |

索引：

- `KEY idx_execution_log_id (execution_log_id)`
- `KEY idx_flow_version_id (flow_version_id)`
- `KEY idx_failed_entity_version (failed_entity_type, failed_entity_id, failed_entity_version)`
- `KEY idx_retest_status (retest_status)`

---

## 3. 外部平台 API 接口

### 3.1 数据写入接口

#### POST /api/v1/executions

**说明**：外部平台执行完成后，将执行结果写入 Panorama。

**请求参数**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `executionId` | string | 是 | 外部平台生成的执行 ID |
| `flowId` | string | 是 | 执行的业务 Flow ID |
| `flowVersionId` | int | 是 | 执行的 Flow 版本 ID |
| `flowVersion` | string | 是 | 执行的 Flow 版本号 |
| `sourcePlatform` | string | 是 | 来源平台标识 |
| `status` | string | 是 | 执行结果（passed/failed/error） |
| `startedAt` | datetime | 是 | 执行开始时间 |
| `finishedAt` | datetime | 是 | 执行结束时间 |
| `environment` | string | 是 | 执行环境 |
| `stepLogs` | array | 是 | 步骤级日志列表 |

**步骤级日志字段**：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `stepOrder` | int | 是 | 步骤序号 |
| `entityType` | string | 是 | 实体类型（action/page/api） |
| `entityId` | int | 是 | 实体 ID |
| `entityVersionId` | int | 是 | 实体版本 ID |
| `entityVersion` | string | 是 | 实体版本号 |
| `entityKey` | string | 是 | 实体业务键 |
| `status` | string | 是 | 步骤结果（passed/failed/skipped/error） |
| `failureReason` | string | 否 | 失败原因 |
| `failureType` | string | 否 | 失败类型 |
| `failureScreenshotUrl` | string | 否 | 失败截图 URL |

**响应**：`200 OK` + `{"executionId": "exec_001", "receivedAt": "2026-07-22T10:00:00Z"}`

#### POST /api/v1/executions/{executionId}/screenshots

**说明**：外部平台上传执行过程中的截图。

**请求参数**：multipart/form-data，包含 `stepOrder`（步骤序号）和 `screenshot`（图片文件）。

**响应**：`200 OK` + `{"screenshotUrl": "/media/exec_001/step_2.png"}`

### 3.2 数据查询接口

#### GET /api/v1/flows/{flowId}/executions

**说明**：查询指定业务 Flow 的历史执行记录。

**响应参数**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `executions` | array | 执行记录列表，每条包含 `executionId`、`status`、`startedAt`、`duration`、`environment` |

---

## 4. 表间关系

```
图谱层                             执行层
┌──────────────────┐    ┌─────────────────┐
│ flows            │    │ execution_logs  │
│ flow_versions    │───▶│ step_exec_      │
│ actions          │    │   logs          │
│ action_versions  │    │ failure_        │
│ pages            │    │   analyses      │
│ page_versions    │    └─────────────────┘
│ apis             │
│ api_versions     │
└──────────────────┘
```

- `execution_logs.flow_version_id` → `flow_versions.id`
- `step_execution_logs.entity_version_id` → `action_versions.id` / `page_versions.id` / `api_versions.id`
- `failure_analyses.execution_log_id` → `execution_logs.id`