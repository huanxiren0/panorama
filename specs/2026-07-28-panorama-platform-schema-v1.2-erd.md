# 业务全景平台 — 数据库 ERD 图（Schema V2.4）

> 生成时间：2026-07-28（2026-07-31 同步 V2.4：page_versions 加 title、action_versions 删 input_binding）
> 基于：`2026-07-21-panorama-platform-schema-v1.3.md`
> 图中使用 `||--o{` 等 Mermaid 约定：左侧 `||` = 严格一，右侧 `o{` = 零或多

```mermaid
erDiagram
    %% ============================================================
    %% 录制层（Recording Layer）
    %% ============================================================
    RECORDING_INSTANCES {
        BIGINT id PK
        VARCHAR instance_key UK
        VARCHAR recording_mode
        VARCHAR remark
        VARCHAR entry_url
        INT noise_count
        VARCHAR operator
        VARCHAR session_id
        DATETIME ended_at
        BIGINT duration_ms
        BIGINT total_input_tokens
        BIGINT total_output_tokens
        TEXT ai_task
        TEXT ai_optimized_task
        JSON ai_errors
        DATETIME created_at
        DATETIME updated_at
    }

    RECORDING_NODES {
        BIGINT id PK
        BIGINT instance_id FK
        INT node_order
        VARCHAR node_type
        VARCHAR http_method
        VARCHAR path
        VARCHAR base_url
        VARCHAR element_selector
        VARCHAR element_text
        VARCHAR element_tag
        VARCHAR element_title
        VARCHAR label_text
        JSON locator_candidates
        VARCHAR page_title
        VARCHAR trace_id
        BIGINT timestamp_ms
        TINYINT is_excluded
        DATETIME created_at
    }

    RECORDING_MEDIA {
        BIGINT id PK
        BIGINT node_id FK
        BIGINT instance_id
        VARCHAR media_type
        VARCHAR file_path
        BIGINT timestamp_ms
        VARCHAR trigger_type
        VARCHAR annotation
        BIGINT file_size
        DATETIME created_at
    }

    %% ============================================================
    %% 图谱主层 — 标准实体主表（Graph Main Layer）
    %% ============================================================
    ACTIONS {
        BIGINT id PK
        VARCHAR action_key UK
        VARCHAR name
        VARCHAR biz_code
        VARCHAR module
        JSON tags
        BIGINT current_version_id FK
        JSON source_instance_ids
        DATETIME created_at
        DATETIME updated_at
    }

    PAGES {
        BIGINT id PK
        VARCHAR page_key UK
        VARCHAR name
        VARCHAR biz_code
        VARCHAR module
        JSON tags
        BIGINT current_version_id FK
        JSON source_instance_ids
        DATETIME created_at
        DATETIME updated_at
    }

    APIS {
        BIGINT id PK
        VARCHAR api_key UK
        VARCHAR name
        VARCHAR method
        VARCHAR path_pattern
        VARCHAR biz_code
        VARCHAR module
        JSON tags
        BIGINT current_version_id FK
        JSON source_instance_ids
        DATETIME created_at
        DATETIME updated_at
    }

    FLOWS {
        BIGINT id PK
        VARCHAR flow_key UK
        VARCHAR name
        VARCHAR biz_code
        TEXT description
        VARCHAR flow_type
        BIGINT current_version_id FK
        BIGINT baseline_version_id FK
        BIGINT source_instance_id FK
        DATETIME created_at
        DATETIME updated_at
    }

    %% ============================================================
    %% 图谱主层 — 版本表（Version Tables）
    %% ============================================================
    ACTION_VERSIONS {
        BIGINT id PK
        BIGINT action_id FK
        VARCHAR version
        VARCHAR action_type
        VARCHAR input_binding
        TEXT description
        VARCHAR locator_strategy
        VARCHAR locator_value
        JSON fallback_locators
        BIGINT page_id FK
        JSON example_media_ids
        TEXT change_description
        VARCHAR operator
        DATETIME created_at
    }

    PAGE_VERSIONS {
        BIGINT id PK
        BIGINT page_id FK
        VARCHAR version
        VARCHAR base_url
        VARCHAR route_pattern
        VARCHAR title
        JSON example_media_ids
        TEXT change_description
        VARCHAR operator
        DATETIME created_at
    }

    API_VERSIONS {
        BIGINT id PK
        BIGINT api_id FK
        VARCHAR version
        TEXT description
        JSON request_schema
        JSON response_schema
        JSON query_params
        JSON headers
        JSON example_media_ids
        TEXT change_description
        VARCHAR change_type
        VARCHAR operator
        DATETIME created_at
    }

    FLOW_VERSIONS {
        BIGINT id PK
        BIGINT flow_id FK
        VARCHAR version
        TEXT change_description
        BIGINT source_instance_id FK
        VARCHAR operator
        DATETIME created_at
    }

    FLOW_STEP_ENTITIES {
        BIGINT id PK
        BIGINT flow_version_id FK
        BIGINT flow_id FK
        INT step_order
        VARCHAR entity_type
        BIGINT entity_id
        VARCHAR entity_key
        VARCHAR entity_version
        BIGINT source_node_id FK
        DATETIME created_at
    }

    %% ============================================================
    %% 关系层（Relation Layer，V2.8 起）
    %% ============================================================
    PAGE_RELATIONS {
        BIGINT id PK
        BIGINT page_id FK
        VARCHAR relation_type
        BIGINT subject_version_id FK
        VARCHAR object_entity_type
        BIGINT object_entity_id
        BIGINT object_version_id
        BIGINT source_flow_version_id FK
        BIGINT source_instance_id FK
        VARCHAR evidence_type
        TEXT evidence_detail
        VARCHAR operator
        DATETIME created_at
    }

    ACTION_RELATIONS {
        BIGINT id PK
        BIGINT action_id FK
        VARCHAR relation_type
        BIGINT subject_version_id FK
        VARCHAR object_entity_type
        BIGINT object_entity_id
        BIGINT object_version_id
        BIGINT source_flow_version_id FK
        BIGINT source_instance_id FK
        VARCHAR evidence_type
        TEXT evidence_detail
        VARCHAR operator
        DATETIME created_at
    }

    API_RELATIONS {
        BIGINT id PK
        BIGINT api_id FK
        VARCHAR relation_type
        BIGINT subject_version_id FK
        VARCHAR object_entity_type
        BIGINT object_entity_id
        BIGINT object_version_id
        BIGINT source_flow_version_id FK
        BIGINT source_instance_id FK
        VARCHAR evidence_type
        TEXT evidence_detail
        VARCHAR operator
        DATETIME created_at
    }

    %% ============================================================
    %% 治理层（Governance Layer）
    %% ============================================================
    AUDIT_LOGS {
        BIGINT id PK
        VARCHAR actor
        VARCHAR operation
        VARCHAR entity_type
        BIGINT entity_id
        VARCHAR entity_key
        VARCHAR from_version
        VARCHAR to_version
        TEXT change_summary
        JSON diff
        VARCHAR ip
        VARCHAR user_agent
        DATETIME created_at
    }

    %% ============================================================
    %% 关系连线
    %% ============================================================

    %% 录制层内部
    RECORDING_INSTANCES ||--o{ RECORDING_NODES : "contains"
    RECORDING_NODES ||--o{ RECORDING_MEDIA : "has media"

    %% 实体主表 → 版本表
    ACTIONS ||--o{ ACTION_VERSIONS : "has versions"
    PAGES ||--o{ PAGE_VERSIONS : "has versions"
    APIS ||--o{ API_VERSIONS : "has versions"
    FLOWS ||--o{ FLOW_VERSIONS : "has versions"

    %% 主表.current_version_id → 版本表.id
    ACTIONS }o--|| ACTION_VERSIONS : "current_version_id"
    PAGES }o--|| PAGE_VERSIONS : "current_version_id"
    APIS }o--|| API_VERSIONS : "current_version_id"
    FLOWS }o--|| FLOW_VERSIONS : "current_version_id"

    %% 基线版本
    FLOWS }o--|| FLOW_VERSIONS : "baseline_version_id"

    %% 版本表内部 / 外键
    FLOW_VERSIONS ||--o{ FLOW_STEP_ENTITIES : "steps"
    FLOWS ||--o{ FLOW_STEP_ENTITIES : "flow_id (redundant)"
    RECORDING_NODES ||--o{ FLOW_STEP_ENTITIES : "source_node_id"
    PAGES ||--o{ ACTION_VERSIONS : "page_id (optional)"

    %% 关系层 — 主体指向实体主表
    PAGES ||--o{ PAGE_RELATIONS : "as subject"
    ACTIONS ||--o{ ACTION_RELATIONS : "as subject"
    APIS ||--o{ API_RELATIONS : "as subject"

    %% 关系层 — 客体指向实体主表（逻辑关联，object_entity_id 按类型引用）
    ACTIONS ||--o{ PAGE_RELATIONS : "object_entity_id (hosts)"
    APIS ||--o{ PAGE_RELATIONS : "object_entity_id (initiates)"
    PAGES ||--o{ ACTION_RELATIONS : "object_entity_id (enters_page)"
    APIS ||--o{ ACTION_RELATIONS : "object_entity_id (triggers)"
    PAGES ||--o{ API_RELATIONS : "object_entity_id (api_redirect)"

    %% 关系层 — 来源
    FLOW_VERSIONS ||--o{ PAGE_RELATIONS : "source_flow_version_id"
    FLOW_VERSIONS ||--o{ ACTION_RELATIONS : "source_flow_version_id"
    FLOW_VERSIONS ||--o{ API_RELATIONS : "source_flow_version_id"
    RECORDING_INSTANCES ||--o{ PAGE_RELATIONS : "source_instance_id"
    RECORDING_INSTANCES ||--o{ ACTION_RELATIONS : "source_instance_id"
    RECORDING_INSTANCES ||--o{ API_RELATIONS : "source_instance_id"

    %% 录制层 → 图谱层（溯源）
    RECORDING_INSTANCES ||--o{ FLOWS : "source_instance_id"
    RECORDING_INSTANCES ||--o{ FLOW_VERSIONS : "source_instance_id"
```

## 关系说明速查

| 表分组 | 表名 | 核心关系 | 说明 |
|--------|------|----------|------|
| 录制层 | `recording_instances` | 1:N → `recording_nodes` | 一次录制包含多个事件节点 |
| 录制层 | `recording_nodes` | 1:N → `recording_media` | 节点可附带截图 |
| 图谱主层 | `actions` / `pages` / `apis` / `flows` | 1:N → `*_versions` | 版本中心模型 |
| 图谱主层 | `actions` / `pages` / `apis` / `flows` | N:1 → `*_versions` (current_version_id) | 主表指向当前版本 |
| 图谱主层 | `flows` | N:1 → `flow_versions` (baseline_version_id) | 基线版本用于执行回归 |
| 图谱主层 | `flow_versions` | 1:N → `flow_step_entities` | 权威步骤存储 |
| 图谱主层 | `pages` | 1:N → `action_versions` (page_id) | Action 可归属页面 |
| 关系层 | `page_relations` / `action_relations` / `api_relations` | 以主体实体为中心，客体指向其他实体 | 取代原版本表内嵌关联 |
| 治理层 | `audit_logs` | 横切所有层 | 只追加审计日志 |

## 关系层 `relation_type` 语义

| 关系表 | `relation_type` | 客体类型 | 含义 |
|--------|-----------------|----------|------|
| `page_relations` | `hosts` | `action` | 页面承载动作 |
| `page_relations` | `initiates` | `api` | 页面自动发起接口 |
| `action_relations` | `enters_page` | `page` | 动作进入页面 |
| `action_relations` | `triggers` | `api` | 动作触发接口 |
| `api_relations` | `api_redirect` | `page` | 接口重定向到页面 |

逆关系通过交换主体/客体查询得到，不重复存储。
