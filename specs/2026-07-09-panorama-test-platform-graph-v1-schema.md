# 全景测试平台设计草案：业务图谱 V1 表结构

日期：2026-07-09

## 1. 目标

本文档只定义业务图谱 V1 的表和表结构，服务当前已确认的范围：

- 图谱主层只保留 `Flow / Page / Action / Api`
- `Flow` 支持 `Atomic / Composite`
- `Page` 采用 entry-oriented 模型，先服务 UI 自动化“去”
- `Action` 只保留 `input / click / select`
- `Api` 只纳入业务关键接口

本文档不包含：

- 断言表
- UI 自动化执行结果表
- 测试数据表
- 字段映射表
- `view_signature` / 页面识别表

## 2. 设计原则

### 2.1 分层

- 原始录制事实单独存放，不直接进入图谱主表
- 图谱主表只保存清洗后的稳定对象

### 2.2 主键策略

- 所有业务主表使用内部 `id`
- 同时保留可读、可稳定引用的业务键，如 `flow_key`、`page_key`、`action_key`、`api_key`

### 2.3 关系表达

- 主对象尽量轻
- 多对多关系通过关系表承载
- 关系表允许保留 `confidence` 和 `evidence_type`

## 3. 枚举建议

### 3.1 `flow_type`

- `atomic`
- `composite`

### 3.2 `action_type`

- `input`
- `click`
- `select`

### 3.3 `trigger_mode`

- `action_triggered`
- `page_initiated`

### 3.4 `status`

- `draft`
- `active`
- `deprecated`

## 4. 主表设计

### 4.1 `records`

用途：

- 保存一次原始录制流水元信息
- 作为图谱清洗的来源

字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | bigint PK | 内部主键 |
| `record_key` | varchar(64) unique | 录制业务键 |
| `name` | varchar(255) | 录制名称 |
| `source_type` | varchar(32) | 来源，V1 可固定 `chrome_extension` |
| `operator_name` | varchar(128) | 录制人 |
| `started_at` | datetime | 录制开始时间 |
| `ended_at` | datetime | 录制结束时间 |
| `status` | varchar(32) | `draft/active/deprecated` |
| `raw_payload` | json | 原始录制摘要或索引信息 |
| `created_at` | datetime | 创建时间 |
| `updated_at` | datetime | 更新时间 |

备注：

- V1 不强求把全部事件展开进关系型表，可先保留 `raw_payload`

### 4.2 `flows`

用途：

- 保存业务流程对象

字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | bigint PK | 内部主键 |
| `flow_key` | varchar(128) unique | 稳定业务键 |
| `name` | varchar(255) | 流程名称 |
| `flow_type` | varchar(32) | `atomic/composite` |
| `biz_domain` | varchar(64) | 业务域，如 `asset` |
| `description` | text | 流程说明 |
| `entry_page_id` | bigint null | 入口页面 ID |
| `source_record_id` | bigint null | 来源录制 ID |
| `status` | varchar(32) | `draft/active/deprecated` |
| `created_at` | datetime | 创建时间 |
| `updated_at` | datetime | 更新时间 |

约束：

- `flow_key` 全局唯一
- `entry_page_id` 引用 `pages.id`
- `source_record_id` 引用 `records.id`

### 4.3 `pages`

用途：

- 保存页面节点
- 当前版本只负责“去某个页面”的 entry-oriented 模型

字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | bigint PK | 内部主键 |
| `page_key` | varchar(128) unique | 稳定页面键 |
| `name` | varchar(255) | 页面名称 |
| `biz_domain` | varchar(64) | 业务域 |
| `route_pattern` | varchar(255) | 路由模式，如 `/asset/detail/:id` |
| `entry_rules` | json | 进入规则 |
| `status` | varchar(32) | `draft/active/deprecated` |
| `created_at` | datetime | 创建时间 |
| `updated_at` | datetime | 更新时间 |

`entry_rules` 推荐结构：

```json
{
  "source_page_keys": ["asset-query-page"],
  "trigger_action_key": "click-asset-row",
  "target_route_pattern": "/asset/detail/:id",
  "route_params": {
    "id": {
      "from": "selected_row.assetId"
    }
  }
}
```

### 4.4 `actions`

用途：

- 保存标准动作模板

字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | bigint PK | 内部主键 |
| `action_key` | varchar(128) unique | 稳定动作键 |
| `name` | varchar(255) | 动作名称 |
| `action_type` | varchar(32) | `input/click` |
| `biz_domain` | varchar(64) | 业务域 |
| `page_id` | bigint | 所属页面 ID |
| `target_name` | varchar(255) | 目标元素业务名称 |
| `target_locator` | json | 定位规则 |
| `input_binding` | varchar(128) null | 输入绑定槽位，仅 input/select 使用 |
| `status` | varchar(32) | `draft/active/deprecated` |
| `created_at` | datetime | 创建时间 |
| `updated_at` | datetime | 更新时间 |

`target_locator` 推荐结构：

```json
{
  "primary": {
    "type": "css",
    "value": "[data-testid='asset-row']"
  },
  "fallbacks": [
    {
      "type": "text",
      "value": "查询"
    }
  ]
}
```

约束：

- `page_id` 引用 `pages.id`
- `action_key` 命名建议：`<action_type>-<business_target>`

### 4.5 `apis`

用途：

- 保存业务关键接口对象

字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | bigint PK | 内部主键 |
| `api_key` | varchar(128) unique | 稳定接口键 |
| `name` | varchar(255) | 接口名称 |
| `biz_domain` | varchar(64) | 业务域 |
| `method` | varchar(16) | HTTP 方法 |
| `path_pattern` | varchar(255) | 路径模式，如 `/asset/detail/:id` |
| `trigger_mode` | varchar(32) | `action_triggered/page_initiated` |
| `status` | varchar(32) | `draft/active/deprecated` |
| `created_at` | datetime | 创建时间 |
| `updated_at` | datetime | 更新时间 |

约束：

- `api_key` 全局唯一
- 不以实例 URL 为身份

## 5. 关系表设计

### 5.1 `flow_pages`

用途：

- 记录某个 Flow 经过哪些 Page

字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | bigint PK | 内部主键 |
| `flow_id` | bigint | 流程 ID |
| `page_id` | bigint | 页面 ID |
| `page_order` | int | 页面顺序 |
| `created_at` | datetime | 创建时间 |

约束：

- `(flow_id, page_id, page_order)` 可加唯一约束

### 5.2 `flow_actions`

用途：

- 记录某个 Flow 的动作序列

字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | bigint PK | 内部主键 |
| `flow_id` | bigint | 流程 ID |
| `action_id` | bigint | 动作 ID |
| `step_order` | int | 步骤顺序 |
| `created_at` | datetime | 创建时间 |

约束：

- `(flow_id, step_order)` 应唯一

### 5.3 `flow_includes`

用途：

- 表达 Composite Flow 包含哪些子 Flow

字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | bigint PK | 内部主键 |
| `parent_flow_id` | bigint | 父 Flow |
| `child_flow_id` | bigint | 子 Flow |
| `include_order` | int | 编排顺序 |
| `created_at` | datetime | 创建时间 |

约束：

- `(parent_flow_id, child_flow_id)` 可唯一
- 父 Flow 应为 `composite`

### 5.4 `action_trigger_apis`

用途：

- 记录用户动作触发的接口关系

字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | bigint PK | 内部主键 |
| `action_id` | bigint | 动作 ID |
| `api_id` | bigint | 接口 ID |
| `confidence` | decimal(5,4) | 关系置信度 |
| `evidence_type` | varchar(64) | 证据类型 |
| `created_at` | datetime | 创建时间 |

示例 `evidence_type`：

- `time_window`
- `network_correlation`
- `manual_confirmed`

### 5.5 `page_initiate_apis`

用途：

- 记录页面进入或生命周期自动发起的接口关系

字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | bigint PK | 内部主键 |
| `page_id` | bigint | 页面 ID |
| `api_id` | bigint | 接口 ID |
| `init_phase` | varchar(64) | 发起阶段，如 `on_enter` |
| `confidence` | decimal(5,4) | 关系置信度 |
| `evidence_type` | varchar(64) | 证据类型 |
| `created_at` | datetime | 创建时间 |

### 5.6 `page_consume_apis`

用途：

- 记录页面消费哪些接口数据

字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | bigint PK | 内部主键 |
| `page_id` | bigint | 页面 ID |
| `api_id` | bigint | 接口 ID |
| `consume_type` | varchar(64) | 消费类型 |
| `confidence` | decimal(5,4) | 关系置信度 |
| `evidence_type` | varchar(64) | 证据类型 |
| `created_at` | datetime | 创建时间 |

`consume_type` V1 可先允许：

- `primary`
- `secondary`

### 5.7 `page_actions`

用途：

- 表达页面承载哪些动作

字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | bigint PK | 内部主键 |
| `page_id` | bigint | 页面 ID |
| `action_id` | bigint | 动作 ID |
| `created_at` | datetime | 创建时间 |

说明：

- 如果 `actions.page_id` 已经作为单归属主键，这张表可选
- 若保留，主要用于后续兼容一个动作被多个页面复用的情况

### 5.8 `api_calls`

用途：

- 表达接口之间的调用/依赖关系
- 区分“用户动作直接触发的接口”和“接口链路中的下游接口”

字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | bigint PK | 内部主键 |
| `parent_api_id` | bigint | 上游接口 ID |
| `child_api_id` | bigint | 下游接口 ID |
| `call_type` | varchar(32) | 调用类型 |
| `confidence` | decimal(5,4) | 关系置信度 |
| `evidence_type` | varchar(64) | 证据类型 |
| `created_at` | datetime | 创建时间 |

`call_type` V1 建议允许：

- `sync_call`
- `async_call`

说明：

- 如果一个 `Action` 触发了 `Api1`，而 `Api1` 又调用了 `Api2`
- 不应表达为 `Action -> triggers -> Api1` 且 `Action -> triggers -> Api2`
- 应表达为：
  - `Action -> triggers -> Api1`
  - `Api1 -> calls -> Api2`

这样才能区分前端入口触发与后端下游调用。

边界说明：

- `api_calls` 只表达浏览器侧可观测的请求链下游依赖
- 不表达浏览器不可见的后端内部 RPC / 服务间调用

V1 识别建议：

- 强证据：`Api2` 发生在 `Api1` 返回后，且参数明显依赖 `Api1` 返回值
- 中证据：时间紧邻、无新用户动作，但参数依赖不明显
- 弱证据：并发复杂、上下文不清，不直接入图

## 6. 推荐外键关系

- `flows.entry_page_id -> pages.id`
- `flows.source_record_id -> records.id`
- `actions.page_id -> pages.id`
- `flow_pages.flow_id -> flows.id`
- `flow_pages.page_id -> pages.id`
- `flow_actions.flow_id -> flows.id`
- `flow_actions.action_id -> actions.id`
- `flow_includes.parent_flow_id -> flows.id`
- `flow_includes.child_flow_id -> flows.id`
- `action_trigger_apis.action_id -> actions.id`
- `action_trigger_apis.api_id -> apis.id`
- `page_initiate_apis.page_id -> pages.id`
- `page_initiate_apis.api_id -> apis.id`
- `page_consume_apis.page_id -> pages.id`
- `page_consume_apis.api_id -> apis.id`
- `api_calls.parent_api_id -> apis.id`
- `api_calls.child_api_id -> apis.id`

## 7. 资产查询示例

### 7.1 `flows`

- `login`
- `asset-query-open-detail`
- `login-and-query-asset-detail`

### 7.2 `pages`

- `login-page`
- `asset-query-page`
- `asset-detail-page`

### 7.3 `actions`

- `input-username`
- `input-password`
- `click-login`
- `input-asset-code`
- `click-search`
- `click-asset-row`

### 7.4 `apis`

- `post-login`
- `post-asset-query`
- `get-asset-detail`

### 7.5 `api_calls`

示例：

- `post-asset-query -> calls -> get-asset-detail-enrich`

表达含义：

- 用户动作直接触发的是 `post-asset-query`
- `get-asset-detail-enrich` 是该接口链路中的下游调用
- 不能误记成用户动作直接触发了两个接口

## 8. V1 暂不落库的内容

以下内容暂不在本文件的主表范围内：

- `view_signature`
- 页面识别快照
- 字段级断言映射
- 执行结果快照
- 测试数据实体
- 组件实体

## 9. 下一步

基于这套表结构，下一步最该继续细化的是：

1. 原始录制事实表是否要展开为事件明细表
2. 图谱清洗规则如何把原始事实归并进这些主表
3. `confidence/evidence_type` 的生成规则
4. `entry_rules.route_params.from` 的表达式约束
5. `api_calls` 的识别与置信度规则
