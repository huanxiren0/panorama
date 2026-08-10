# 业务全景平台 V1 — REST API 接口文档

日期：2026-08-10
版本：V1
依据：`specs/2026-08-02-panorama-platform-schema-simplified-v1.md`（表结构）、`specs/2026-07-24-normalization-engine-design-v1.md`（归一化）、`specs/2026-08-10-entity-category-management-v1.md`（分类树）、`prototype/*.html`（8 页原型交互）
后端技术：FastAPI + SQLAlchemy 2.0 + MySQL 8.0

---

## 1. 通用约定

### 1.1 数据隔离与业务系统上下文

平台以 `business_system_id` 为顶层隔离维度。**除业务系统管理、分类树、审计日志接口外**，所有接口请求必须携带业务系统上下文，后端据此强制过滤/自动注入：

- 请求头：`X-Business-System-Id: <id>`（整型）
- 后端依赖注入解析该头；缺失或非法 → `40000`。
- 查询强制带 `WHERE business_system_id = ?`；写入自动注入，前端不可指定。
- 跨业务系统查询返回空集（不报错），杜绝数据泄漏。

### 1.2 统一响应封装

所有接口返回统一 envelope：

```json
{ "code": 0, "message": "ok", "data": { } }
```

- `code=0` 成功；非 0 为业务错误码（见 §1.4）。
- 分页响应统一为：

```json
{ "code": 0, "message": "ok", "data": { "items": [], "total": 0, "page": 1, "page_size": 20 } }
```

### 1.3 通用参数

| 参数 | 位置 | 说明 |
|------|------|------|
| `page` | query | 页码，从 1 开始，默认 1 |
| `page_size` | query | 每页条数，默认 20，最大 100 |
| `keyword` | query | 模糊搜索（多数模块 = 名称/编号 模糊匹配） |
| `sort` | query | 排序字段，如 `created_at`；方向用 `sort_order=asc/desc`（默认 desc） |

时间参数统一 ISO8601 字符串，如 `2026-08-10T00:00:00`。

### 1.4 错误码

| code | HTTP | 含义 |
|------|------|------|
| 0 | 200 | 成功 |
| 40000 | 400 | 参数缺失/非法（含缺 `X-Business-System-Id`） |
| 40100 | 401 | 未认证（V1 无用户体系，预留） |
| 40400 | 404 | 资源不存在（或已软删除） |
| 40901 | 409 | 发布单并发冲突（based_on 校验失败，返回受阻 Flow 明细） |
| 40902 | 409 | 发布单状态不允许当前操作（如非 draft 不可作废/编辑） |
| 40903 | 409 | 唯一性冲突（业务域重复 / route_pattern 重复 / api 重复 / 分类重名） |
| 40904 | 409 | 实体已存在变更条目（同一发布单内实体不重复） |
| 40905 | 409 | 录制实例已有活跃 WebSocket 会话（拒绝重复连接） |
| 42200 | 422 | 校验失败（枚举非法、实体引用不存在等） |
| 50000 | 500 | 服务端错误 |

错误响应体：

```json
{ "code": 40901, "message": "发布冲突：2 个 Flow 基于旧基线", "data": { "conflicted_flows": [ { "flow_id": 1, "flow_name": "用户登录流程", "current_baseline_version_id": 10, "selected_version_id": 6, "based_on_baseline_version_id": 3 } ] } }
```

### 1.5 通用行为约定

- **软删除**：page / action / api / recording / business_system / category / change_set(draft) 删除均为软删除，置 `deleted_at`，常规查询过滤 `deleted_at IS NULL`。
- **Flow 不支持删除**（业务资产只读 + 发布单演进）。
- **修改 Flow 必须先关联发布单**（强口径）：保存 Flow 新版本的接口一律要求 `change_set_id`，版本在发布单上下文中创建，`based_on_baseline_version_id` 由后端写入。
- **审计**：create/update/delete/commit/publish/rollback/normalize 均需写 `audit_logs`，detail 结构见 schema §6.1.1。

### 1.6 枚举值

| 字段 | 允许值 |
|------|--------|
| `entity_type`（实体引用） | `action / page / api / flow` |
| `action_type` | `input / click / select` |
| `node_type` | `api / route / click / input / select / noise` |
| `relation` | `hosts / triggers / initiates / contains / next` |
| `recording.status` | `pending / success / deleted` |
| `change_set.status` | `draft / committed / published / rolled_back` |
| `change_type`（发布单条目） | `create / update / delete` |

---

## 2. 业务系统管理（模块 1，对应 business-system.html）

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/business-systems` | 列表（分页 + 搜索 + 状态过滤） |
| POST | `/api/business-systems` | 创建 |
| GET | `/api/business-systems/{id}` | 详情 |
| PUT | `/api/business-systems/{id}` | 更新 |
| DELETE | `/api/business-systems/{id}` | 软删除（含关联数据不可用提示） |

### GET /api/business-systems

Query：`keyword`（name/biz_domain 模糊）、`status`（`enabled`=deleted_at NULL / `disabled`=deleted_at 非 NULL，省略=全部）、分页。

响应 items 元素：

```json
{
  "id": 1,
  "name": "基金交易系统",
  "biz_domain": "fund-trading",
  "deleted_at": null,
  "created_at": "2026-07-01T10:00:00",
  "updated_at": "2026-07-01T10:00:00"
}
```

### POST /api/business-systems

Body：

```json
{ "name": "基金交易系统", "biz_domain": "fund-trading" }
```

校验：`name` 必填；`biz_domain` 必填且**全局唯一**（不区分业务系统，因为它本身就是隔离维度）→ 冲突返回 `40903`。

响应：`{ "id": 1 }`。

### PUT /api/business-systems/{id}

Body：`{ "name": "…", "biz_domain": "…" }`（可部分更新；biz_domain 冲突返回 `40903`）。响应：无 data。

### DELETE /api/business-systems/{id}

软删除。响应：无 data。

---

## 3. 录制采集与事件流（模块 2，对应 manual-recording.html）

> 采集动作在 Chrome 插件端完成，通过 **WebSocket 流式**实时推送事件到后端。录制会话开始时建 `recording_instances`（`status='pending'`），插件逐条/微批量推送事件 → 后端逐条落 `recording_nodes`；录制结束或连接断开/超时由后端封存（`status='success'` + `ended_at`）。录制管理/工作台页可实时看到进行中实例（`event_count` 实时递增）。
>
> **不设文件导入**：插件直接对接接口，无「导出 JSON 再导入」环节。事件格式对齐 `data/` 样本语义（`commonInfo.pagePath/timestamp` + `specificInfo`），但传输为流式消息而非整包文件。

### 3.1 会话模型

```
插件                后端
 │  ① POST /api/recordings (创建实例, status=pending, 返回 id)
 ├────────────────────►
 │  ② WS /ws/recordings/{id}?operator=xxx 建立事件通道
 ├────────────────────►   ← ack {type:"hello", instance_id}
 │  ③ 事件消息: {"type":"event","events":[...]} (单条或微批量)
 ├────────────────────►   逐条写 recording_nodes, 实时广播进度
 │  ④ {"type":"end"} 或连接断开/30min 无事件
 ├────────────────────►   封存: status=success, ended_at, 广播 final
 │  ⑤ 前端已连 /ws/recordings/{id}/watch 实时收进度/结束
```

| 方法/通道 | 路径 | 说明 |
|------|------|------|
| POST | `/api/recordings` | 创建录制实例（status=pending），返回 id 与 WS 地址 |
| WS | `/ws/recordings/{id}` | 插件事件流通道（上行：event/end） |
| WS | `/ws/recordings/{id}/watch` | 前端实时进度通道（下行：进度/封存通知） |
| GET | `/api/recordings` | 录制实例列表 |
| GET | `/api/recordings/{id}` | 详情（元信息 + 节点 + 媒体） |
| PATCH | `/api/recordings/{id}` | 重命名 / 修改备注（`PATCH` 为 RFC 5789 标准方法，现代浏览器 fetch 均支持） |
| DELETE | `/api/recordings/{id}` | 软删除 |

> **录制节点为 append-only 事实记录**：`recording_nodes` 一经写入不可修改、不可删除（不提供节点级标记/删除端点）。噪声排除由归一化引擎 S1 在预览阶段处理（denylist + 启发式），不在录制层污染原始事实；实例级重命名/备注可通过 PATCH 修改，节点级不允许。

### POST /api/recordings

Body：

```json
{ "name": "基金列表登录流程", "remark": "验证码场景", "operator": "张明" }
```

- 创建 `recording_instances`：`source_type='chrome_extension'`、`status='pending'`、`started_at=NOW()`。
- 响应返回 id 及插件/前端使用的 WS 路径：

```json
{
  "id": 101,
  "name": "基金列表登录流程",
  "status": "pending",
  "ws_event_path": "/ws/recordings/101?operator=%E5%BC%A0%E6%98%8E",
  "ws_watch_path": "/ws/recordings/101/watch",
  "started_at": "2026-07-09T06:00:00"
}
```

> 并发控制：同一业务系统内允许多个 pending 实例；单实例仅接受一个 `ws_event` 连接（重复连接 → 后端拒绝并提示已存在活跃会话，见 §3.3）。

### WS /ws/recordings/{id}（插件事件流通道）

**上行消息**（插件 → 后端），JSON 文本帧：

| type | events 字段 | 说明 |
|------|-------------|------|
| `hello` | — | 首个消息，携带 `operator`（query 参数亦可）；后端起录会话计时 |
| `event` | `events: [ {…} ]` | 事件负载，单条或微批量（微批量建议 ≤ 20 条/帧，见 §3.4） |
| `end` | — | 插件主动结束录制 |

`event` 事件对象字段（对齐 schema §3.2 `recording_nodes` 各节点类型）：

```json
{ "node_type": "click", "timestamp_ms": 1783578726126, "page_title": "基金列表",
  "trace_id": "…", "action_type": "click",
  "element_selector": "…", "element_text": "全部基金", "element_title": "全部基金",
  "element_tag": "div", "locator_candidates": [ { "type": "css", "value": "…" }, { "type": "text", "value": "全部基金" } ],
  "input_value": null, "page_path": "#/fundList" }
```

- `node_type` 映射同原导入解析：`CLICK→click / INPUT→input / SELECT→select / ACTION 无类型→noise`；`PAGE→route`；`API→api`（含 `http_method / path / base_url / request_headers / request_body / response_status / response_headers / response_body / cost_time_ms`）。
- **`htmlSource` 与 `V_STORAGE` 事件由插件直接不上送**（或上送后后端丢弃，计入 noise_count）。
- 后端逐条插入 `recording_nodes`，维护 `instance_id` 与 `timestamp_ms` 有序性；实时把进度写入实例。

**下行 ack**（后端 → 插件）：

| type | 说明 |
|------|------|
| `hello_ack` | `{ "instance_id": 101, "max_batch": 20 }`，确认会话建立 |
| `event_ack` | `{ "count": 3, "offset": 12 }`，确认已落库条数，供插件做背压/断点续传 |
| `final` | `{ "status": "success", "ended_at": "…", "node_count": 38 }`，封存完成 |
| `error` | `{ "code": 40902, "message": "…" }` |

### WS /ws/recordings/{id}/watch（前端实时进度通道）

**下行广播**（前端连接后被动接收）：

```json
{ "instance_id": 101, "status": "pending", "event_count": 27, "noise_count": 11,
  "elapsed_ms": 432000, "started_at": "2026-07-09T06:00:00", "ended_at": null }
```

- 事件到达或状态变更时广播（服务端按事件节流，如 200ms 合并）。
- `final` 消息（`status=success` + `ended_at` + `node_count`）通知前端结束刷新。

### 3.2 封存与超时

- **正常结束**：收到插件 `end` 帧 → `status='success'`，`ended_at=NOW()`，广播 `final`，写审计（`action='import'`，detail 含 event_count）。
- **异常断开**：`ws_event` 连接断开（浏览器关闭/插件崩溃）→ 后端延迟 N 秒（如 5s）确认未重连后，调用同一封存逻辑。
- **超时无事件**：`pending` 实例 30 分钟无新事件 → 后台任务自动封存（`status='success'`，`ended_at` 填最后事件时间）。

### 3.3 端点与幂等

- 同一实例仅一个活跃 `ws_event` 连接；重复连接返回 `error { code: 40905, message: "实例已有活跃录制会话" }`。
- 插件断线重连：重建连接后发送 `hello`（含 `resume_from: 12`），后端从 `offset=12` 之后续接；已落库事件不重复（`event_ack.offset` 驱动）。

### 3.4 微批量与背压

- 插件本地按「50ms 或 20 条」积攒后批量上送，减少帧数（对齐 `max_batch`）。
- 后端处理跟不上时 `event_ack` 延迟返回，插件据此放缓发送（简单背压），不丢弃事件。

### GET /api/recordings

Query：`keyword`、`status`（`pending/success`）、`start_time`、`end_time`（录制时间范围）、分页。

items 元素：

```json
{
  "id": 101,
  "name": "基金列表登录流程",
  "source_type": "chrome_extension",
  "operator": "张明",
  "status": "success",
  "node_count": 38,
  "page_count": 4,
  "noise_count": 11,
  "started_at": "2026-07-09T05:30:00",
  "ended_at": "2026-07-09T06:32:00",
  "created_at": "2026-07-09T06:32:25"
}
```

> `node_count / page_count` 为聚合展示字段（对 `recording_nodes` 按类型统计），不落库。

### GET /api/recordings/{id}

响应：元信息 + `nodes[]`（结构见下）+ `media[]`（截图/附件路径）。

`nodes[]` 元素（字段按节点类型填充）：

```json
{
  "id": 5001,
  "node_type": "click",
  "timestamp_ms": 1783578726126,
  "page_title": "基金列表",
  "trace_id": "…",
  "action_type": "click",
  "element_selector": "div.dfham-page-item > div.dfham-link-title",
  "element_text": "全部基金",
  "element_title": "全部基金",
  "element_tag": "div",
  "locator_candidates": [ { "type": "css", "value": "…" }, { "type": "text", "value": "全部基金" } ],
  "input_value": null,
  "page_path": "#/fundList"
}
```

API 节点含 `http_method / path / base_url / request_headers / request_body / response_status / response_headers / response_body / cost_time_ms`。

### PATCH /api/recordings/{id}

Body：`{ "name": "…", "remark": "…" }`（可部分更新）。

### DELETE /api/recordings/{id}

软删除（置 `deleted_at`，`status='deleted'`）。已进入发布单/已落库为 Flow 的录制删除后，实体 `source_node_id` 可能悬空，UI 显示「来源录制已删除」。

---

## 4. 归一化与审核落库（模块 3，对应 recording-management.html）

> 引擎为纯函数管线（S1 噪声过滤 → S2 上下文绑定 → S3 实体抽取 → S4 Flow 装配 → S5 审核标记 → S6 预览包装配），产出 PreviewPackage 交人工审核；审核确认后**一次原子落库**（实体去重复用 + 新建 Flow 版本 + 步骤 + 派生 contains/next 边 + 审计）。

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/recordings/{id}/normalize` | 运行归一化管线，返回预览包（纯函数实时计算，幂等） |
| POST | `/api/recordings/{id}/normalize` | 同上，但可携带自定义配置（denylist 等）重跑 |
| POST | `/api/recordings/{id}/save` | 审核确认后原子落库（新建 / 覆盖） |
| GET | `/api/recordings/{id}/flows` | 该录制已落库的 Flow 列表（用于「覆盖已有 Flow」选择） |

> **预览包不落库、幂等即实时重算**：S1–S6 是纯函数（输入相同的 `recording_nodes` → 输出确定的 PreviewPackage），无随机、无时间依赖，因此 GET 每次请求重新运行管线即返回同一结果，天然幂等，无需任何缓存表。`POST` 与 `GET` 的唯一区别是可传 `config` 覆盖默认去重/denylist 参数；两者都不写库。审核中的用户修改（改名/丢弃/排序）由**前端持有预览包副本**完成，不触发后端状态；最终通过 `save` 提交。

### GET /api/recordings/{id}/normalize

无 Body，使用默认配置运行管线，返回预览包。前端「审核」入口加载页面时调用，刷新即重算。

### POST /api/recordings/{id}/normalize

Body 可选：`{ "config": { "noise_denylist": ["/api/app/dynamicConfig/json"], "path_param_patterns": [] } }`（不传用默认配置）。响应同 GET。

响应 = PreviewPackage（内存模型，不落库）：

```json
{
  "recording_instance_id": 101,
  "pages": [
    { "page_key": "fund-list-page", "route_pattern": "/fundlist", "name": "基金列表", "base_url": "https://fund.example.com", "entry_rules": [], "source_node_ids": [5200], "review_status": "pending" }
  ],
  "actions": [
    { "action_key": "click-all-funds", "action_type": "click", "name": "click-all-funds", "locator_strategy": "text", "locator_value": "全部基金", "fallback_locators": [], "page_key": "homepage-products-page", "source_node_ids": [5001], "review_status": "pending" }
  ],
  "apis": [
    { "api_key": "post-3f9a2c1b", "method": "POST", "path_pattern": "/api/trade/queryHoldFundList", "name": "持仓基金列表", "source_node_ids": [5300], "review_status": "pending" }
  ],
  "flow_candidates": [
    { "flow_key": "fund-list-login-composite", "flow_type": "composite", "steps": [ { "step_order": 1, "entity_type": "page", "entity_key": "homepage-products-page" }, { "step_order": 2, "entity_type": "action", "entity_key": "click-all-funds" } ] }
  ],
  "stats": { "noise_count": 11, "kept_count": 27 }
}
```

> 预览期步骤用 `entity_key` 引用候选（尚未有数据库 id）；落库时后端按 `*_key`/去重规则解析为真实 id。

### POST /api/recordings/{id}/save

Body（审核结果，原子落库）：

```json
{
  "mode": "create",
  "change_set_id": null,
  "flow_id": null,
  "flow": { "name": "基金列表登录流程", "description": "从列表进入详情" },
  "pages": [ { "page_key": "fund-list-page", "name": "基金列表", "route_pattern": "/fundlist" } ],
  "actions": [ { "action_key": "click-all-funds", "name": "click-all-funds", "action_type": "click", "page_key": "homepage-products-page", "target_name": "全部基金", "target_locator": { "primary": { "type": "text", "value": "全部基金" }, "fallbacks": [] } } ],
  "apis": [ { "api_key": "post-3f9a2c1b", "name": "持仓基金列表", "method": "POST", "path_pattern": "/api/trade/queryHoldFundList" } ],
  "steps": [ { "step_order": 1, "entity_type": "page", "entity_key": "fund-list-page" }, { "step_order": 2, "entity_type": "action", "entity_key": "click-all-funds" } ]
}
```

**mode 语义**：

| mode | 要求 | 落库行为 |
|------|------|----------|
| `create` | `change_set_id=null` | 新建 `flows` + `flow_versions` 首版（`based_on_baseline_version_id=NULL`）+ 步骤 |
| `override` | `change_set_id` 必填 + `flow_id` 必填 | 先在 `change_set_flows` 写行（未忽略）；创建新 `flow_versions`（`based_on_baseline_version_id` = 当前基线版本 id），`source_instance_id` = 本录制 |

通用落库逻辑（引擎持久化，见 normalization-design §5）：
1. **实体去重**（schema §9，均在业务系统内）：page 按 `route_pattern`；action 按 `page_id + action_type + target_locator` 近似；api 按 `method + path_pattern`。已存在 → 原地更新属性、复用 id；不存在 → 新建并写 `source_node_id`（取该候选首个来源节点）。
2. 创建 Flow 版本 → 写 `flow_step_entities`（步骤带 `source_node_id`，来自对应录制节点）→ **派生 contains / next 边**（context = flow_versions.id）。
3. 写 audit_logs（`normalize` + `create`）。

Body 中**缺省的候选视为「丢弃」**（用户审核时忽略）。`review_status` 不落库（V1 取消置信度评分，全部候选交人工，落库即确认）。

响应：

```json
{ "flow_id": 10, "flow_version_id": 22, "created_entities": { "pages": [2], "actions": [5], "apis": [8] } }
```

### GET /api/recordings/{id}/flows

响应 items：`{ "flow_id": 10, "flow_name": "…", "latest_version_id": 22, "baseline_version_id": 21, "baseline_version": "v1.0" }`，供「覆盖已有 Flow」下拉选择。

---

## 5. 业务资产（模块 4，对应 entity-library.html）

> 四类实体列表 / 详情 / 修改 + Flow 版本历史与对比 + 分类树。

### 5.1 实体列表与详情

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/entities/{entity_type}` | 实体列表（entity_type = `flows/pages/actions/apis`） |
| GET | `/api/entities/{entity_type}/{id}` | 实体详情（含分类、Flow 含版本历史） |
| PUT | `/api/entities/{entity_type}/{id}` | 修改实体属性（原地更新，page/action/api） |
| DELETE | `/api/entities/{entity_type}/{id}` | 软删除（仅 page/action/api；flow 返回 `42200`） |
| PUT | `/api/entities/{entity_type}/{id}/categories` | 保存实体分类挂接（树形多选 diff） |

#### GET /api/entities/flows

Query：`keyword`、`status`（`normal`=最新编辑版本==基线 / `pending`=有未发布改动 / 省略=全部）、`category_id`、分页。

items 元素：

```json
{
  "id": 10,
  "name": "基金列表登录流程",
  "latest_version": "v1.2",
  "latest_version_id": 22,
  "baseline_version": "v1.1",
  "baseline_version_id": 21,
  "status": "pending",
  "flow_type": "composite",
  "updated_at": "2026-08-05T14:00:00",
  "categories": [ { "id": 3, "name": "交易核心/登录模块" } ]
}
```

> `status` 推导：`latest_version_id != baseline_version_id` → pending；无基线版本（首版未发布）→ 视为正常。`flow_type` 由基线版本步骤中是否含 `entity_type='flow'` 推导。

#### GET /api/entities/pages / actions / apis

通用 Query：`keyword`、`category_id`、分页。actions 额外支持 `page_id` 过滤。

items 元素：

```json
// page
{ "id": 2, "name": "基金列表", "route_pattern": "/fundlist", "title": "基金列表", "base_url": "https://fund.example.com", "source_recording_deleted": false, "action_count": 3, "api_count": 5, "updated_at": "…", "categories": [] }
// action
{ "id": 5, "name": "click-all-funds", "action_type": "click", "page_id": 2, "page_name": "基金列表", "target_name": "全部基金", "target_locator": { "primary": { "type": "text", "value": "全部基金" }, "fallbacks": [] }, "updated_at": "…" }
// api
{ "id": 8, "name": "持仓基金列表", "method": "POST", "path_pattern": "/api/trade/queryHoldFundList", "updated_at": "…" }
```

> `action_count / api_count` 由 graph_edges（context=page）统计；`source_recording_deleted` = source_node_id 对应录制已软删除。

#### GET /api/entities/flows/{id}

响应 = 列表元素 + `description` + `versions[]`（版本历史）+ `steps`（**当前最新编辑版本**的步骤，用于「修改」编辑器初始渲染）+ `change_sets[]`（关联发布单）。

`versions[]`：

```json
{ "id": 22, "version": "v1.2", "name": "基金列表登录流程", "description": "…", "operator": "张明", "is_baseline": false, "created_at": "…", "step_count": 12 }
```

#### PUT /api/entities/{entity_type}/{id}

Body 按类型：

- page：`{ "name", "route_pattern", "title", "base_url" }`
- action：`{ "name", "action_type", "target_name", "target_locator", "page_id" }`
- api：`{ "name", "method", "path_pattern" }`

校验：唯一性（route_pattern / method+path_pattern）冲突 → `40903`。写审计（`update`）。响应：无 data。

#### DELETE /api/entities/{entity_type}/{id}

软删除（action/page/api）。写审计（`delete`）。**注意**：实体被基线 Flow 引用时允许软删（关系由图谱查询过滤 `deleted_at` 自动消失），不额外拦截。

#### PUT /api/entities/{entity_type}/{id}/categories

Body：`{ "category_ids": [3, 7] }` — 全量覆盖挂接（diff 增删 `entity_category_links`，实时生效，不进发布单）。响应：无 data。

### 5.2 Flow 版本历史与对比

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/flows/{id}/versions` | 版本历史（同 5.1 详情内 versions，独立端点供分页） |
| GET | `/api/flows/{id}/versions/{version_id}/steps` | 指定版本步骤 |
| POST | `/api/flows/{id}/versions` | 保存新版本（**必须关联发布单**） |
| GET | `/api/flows/{id}/diff` | 两版本步骤对比（removed/added/entity_changed） |

#### GET /api/flows/{id}/versions/{version_id}/steps

响应 `steps[]`：

```json
{ "step_order": 1, "entity_type": "action", "entity_id": 5, "entity_name": "click-all-funds", "source_node_id": 5001, "source_node": { "node_type": "click", "element_text": "全部基金", "element_selector": "…", "request_body": null, "response_body": null, "cost_time_ms": null } }
```

> `source_node` 冗余展开（步骤级观测锚点，schema §4.6）：api 步骤带 request/response/costTime；action 步骤带元素信息；可回链截图。

#### POST /api/flows/{id}/versions

Body：

```json
{
  "change_set_id": 5,
  "name": "基金列表登录流程",
  "description": "新增验证码步骤",
  "steps": [ { "step_order": 1, "entity_type": "action", "entity_id": 5, "source_node_id": null } ]
}
```

- `change_set_id` 必填（强口径）；后端校验该发布单存在且 `draft`。
- 后端写入 `change_set_flows`（若不存在该 flow 行，`flow_version_id` 暂不更新，提交/发布前可重选）。
- 新版本 `version` 按递增规则生成（如 `v1.3`）；`based_on_baseline_version_id` = 当前基线版本 id（无基线则 NULL）。
- 保存步骤 → 写 `flow_step_entities` → 派生 contains/next 边（旧版本边保留，按 context 区分）。
- 写审计（`update`，detail 含版本变更）。

响应：`{ "flow_version_id": 23, "version": "v1.3" }`。

#### GET /api/flows/{id}/diff?from_version_id=21&to_version_id=22

按 `step_order + entity_type` 匹配（schema §8.3）：

```json
{
  "removed": [ { "step_order": 3, "entity_type": "api", "entity_id": 9, "entity_name": "…" } ],
  "added": [ { "step_order": 5, "entity_type": "action", "entity_id": 11, "entity_name": "…" } ],
  "entity_changed": [ { "step_order": 2, "entity_type": "action", "from_entity_id": 5, "from_entity_name": "click-a", "to_entity_id": 6, "to_entity_name": "click-b" } ]
}
```

### 5.3 分类树

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/categories/tree` | 整棵分类树（含挂接实体计数） |
| POST | `/api/categories` | 新建节点 |
| PUT | `/api/categories/{id}` | 重命名 |
| PUT | `/api/categories/{id}/move` | 拖拽调整父级 / 同级顺序 |
| DELETE | `/api/categories/{id}` | 删除（含子节点则级联，返回被删数） |

#### GET /api/categories/tree

响应：

```json
{
  "tree": [ { "id": 1, "name": "交易核心", "sort_order": 1, "children": [ { "id": 3, "name": "登录模块", "sort_order": 1, "entity_count": { "flows": 2, "pages": 3, "actions": 4, "apis": 5 }, "children": [] } ], "entity_count": { } } ],
  "unclassified_counts": { "flows": 1, "pages": 0, "actions": 0, "apis": 0 }
}
```

> `entity_count` 含全部子孙；`unclassified_counts` 为未挂接任何分类的实体数。

#### POST /api/categories

Body：`{ "name": "登录模块", "parent_id": 1 }`（parent_id 缺省 = 根节点）。同级重名 → `40903`。响应 `{ "id": 4 }`。

#### PUT /api/categories/{id}

Body：`{ "name": "新名称" }`。同级重名 → `40903`。

#### PUT /api/categories/{id}/move

Body：`{ "parent_id": 2, "sort_order": 3 }` — 移动父级与排序。校验：不能移动到自身子树下（防止环）。响应：无 data。

#### DELETE /api/categories/{id}

级联删除全部子孙节点 + 挂接行。响应：`{ "deleted_node_count": 5 }`。

---

## 6. 发布单（模块 5，对应 change-set.html）

> 发布单 = 批量晋升 Flow 基线。生命周期：`draft → committed → published`（可 `rolled_back`）。

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/change-sets` | 列表 |
| POST | `/api/change-sets` | 创建（draft） |
| GET | `/api/change-sets/{id}` | 详情（items + flows + 各 flow 可选版本） |
| PUT | `/api/change-sets/{id}` | 编辑（名称/备注） |
| DELETE | `/api/change-sets/{id}` | 作废（仅 draft） |
| POST | `/api/change-sets/{id}/items` | 添加实体变更条目 |
| DELETE | `/api/change-sets/{id}/items/{item_id}` | 移除条目 |
| POST | `/api/change-sets/{id}/flows` | 添加 Flow |
| PUT | `/api/change-sets/{id}/flows/{csf_id}` | 为 Flow 选择目标版本 |
| POST | `/api/change-sets/{id}/flows/{csf_id}/ignore` | 忽略 Flow（软删） |
| POST | `/api/change-sets/{id}/flows/{csf_id}/restore` | 恢复被忽略 Flow |
| GET | `/api/change-sets/{id}/flows/{csf_id}/versions` | 可选发布版本列表（仅 based_on == 当前基线） |
| GET | `/api/change-sets/{id}/diff` | 发布评审：各 Flow 基线 vs 选定版本对比 |
| POST | `/api/change-sets/{id}/commit` | 提交 |
| POST | `/api/change-sets/{id}/validate` | 发布前并发校验（不落库） |
| POST | `/api/change-sets/{id}/publish` | 发布 |
| POST | `/api/change-sets/{id}/rollback` | 回滚 |

### GET /api/change-sets

Query：`keyword`（编号/备注）、`status`（draft/committed/published/rolled_back）、`business`（关联业务名，可选）、分页。

items 元素：

```json
{
  "id": 5,
  "code": "CS-20260805-001",
  "name": "登录模块重构",
  "description": "…",
  "status": "draft",
  "operator": "张明",
  "flow_count": 3,
  "item_count": 2,
  "created_at": "2026-08-05T10:00:00",
  "published_at": null
}
```

> `code` 为展示编号（`CS-YYYYMMDD-NNN`），非主键（主键自增 id）。`flow_count` = change_set_flows 未忽略数；`item_count` = change_set_items 数。

### POST /api/change-sets

Body：`{ "name": "登录模块重构", "description": "…" }`。响应 `{ "id": 5 }`。

### GET /api/change-sets/{id}

响应：

```json
{
  "id": 5,
  "code": "CS-20260805-001",
  "name": "登录模块重构",
  "description": "…",
  "status": "draft",
  "operator": "张明",
  "items": [ { "id": 1, "entity_type": "action", "entity_id": 5, "entity_name": "click-login-btn", "change_type": "update", "note": "locator 从 css 改为 text", "created_at": "…" } ],
  "flows": [ { "id": 3, "flow_id": 10, "flow_name": "基金列表登录流程", "flow_version_id": 23, "selected_version": "v1.3", "baseline_version": "v1.1", "status": "normal", "ignored": false, "conflict": false } ],
  "created_at": "…"
}
```

- `flows[].status`：`normal`（可发布）/ `conflict`（based_on != 当前基线，发布受阻）。
- `flows[].conflict` 由后端实时计算（对比 selected_version.based_on 与当前基线）。
- `items` 与 `flows` 均含未忽略项。

### POST /api/change-sets/{id}/items

Body：`{ "entity_type": "action", "entity_id": 5, "change_type": "update", "note": "…" }`。

校验：entity_type ∈ {action, api, page}；实体存在；同发布单同实体不重复 → `40904`；仅 draft 可加 → `40902`。响应 `{ "id": 1 }`。

### DELETE /api/change-sets/{id}/items/{item_id}

仅 draft 可删；条目物理删除。写审计（update）。

### POST /api/change-sets/{id}/flows

Body：`{ "flow_id": 10 }` — 添加 Flow，目标版本默认 = 最新编辑版本。响应 `{ "csf_id": 3 }`。

### PUT /api/change-sets/{id}/flows/{csf_id}

Body：`{ "flow_version_id": 23 }`。校验：该版本属于对应 Flow（复合 FK 层保证）；选择器前端只展示 `based_on == 当前基线` 的版本（后端校验：所选版本基于旧基线时返回 `40901` 但允许「有意回退」——若 `flow_version_id` 为历史版本且用户明确提交 `allow_rollback: true` 则放行）。响应：无 data。

### POST /api/change-sets/{id}/flows/{csf_id}/ignore / restore

忽略 = 置 `deleted_at`；恢复 = 置 NULL。仅 draft。写审计。响应：无 data。

### GET /api/change-sets/{id}/flows/{csf_id}/versions

响应 `versions[]`：`{ "id": 23, "version": "v1.3", "is_baseline": false, "based_on_baseline_version_id": 21, "publishable": true, "reason": null }`。仅返回该 Flow 的版本，`publishable` = `based_on == 当前基线` 或「有意回退」。

### GET /api/change-sets/{id}/diff

对每个未忽略 Flow，调用 §5.2 的 diff（`from=baseline`、`to=selected`）。响应：

```json
{ "flows": [ { "flow_id": 10, "flow_name": "…", "baseline_version": "v1.1", "selected_version": "v1.3", "diff": { "removed": [], "added": [], "entity_changed": [] } } ] }
```

### POST /api/change-sets/{id}/commit

事务：
1. 校验 status=`draft`（否则 `40902`）。
2. 应用 `change_set_items`（若有）：`create` → 新建实体；`update` → 原地更新；`delete` → 软删除（置 deleted_at）。
3. **不新建 Flow 版本**（版本由编辑产生，本发布单只记录晋升目标）。
4. 校验已绑定 Flow（未忽略）非空。
5. status → `committed`。
6. 写 audit_logs（`commit`，detail 含 items + flows 列表）。

响应：无 data。

### POST /api/change-sets/{id}/validate

只读校验，不落库。对每个未忽略 Flow 做单闸校验：

```json
{
  "conflicted": true,
  "conflicted_flows": [ { "flow_id": 10, "flow_name": "…", "selected_version_id": 23, "based_on_baseline_version_id": 21, "current_baseline_version_id": 25, "options": [ "pick_other_version", "rebase" ] } ]
}
```

### POST /api/change-sets/{id}/publish

事务（schema §5.5）：
1. 校验 status=`committed`（否则 `40902`）。
2. **并发单闸**：对每个未忽略 Flow，比对 `selected_version.based_on_baseline_version_id == 当前基线版本 id`：
   - 相等 → 通过；新建 Flow 首版（based_on=NULL 且无基线）→ 放行；
   - 不等 → 受阻（"已有基线的版本 based_on 为 NULL" 按保守拦截）；**任一受阻 → 整次发布失败**，返回 `40901` + 受阻明细，不写任何变更。
3. 通过后：每个 Flow 快照 `baseline_before_version_id` = 当前基线 → 事务内切换 `is_baseline`（旧基线置 0，选定版本置 1）。
4. **图谱重导**：按全部已发布 Flow 基线步骤**并集**，删旧写新受影响 Page 的 hosts + initiates + triggers 边（context = pages.id）。
5. status → `published`，`published_at` 填充。
6. 写 audit_logs（`publish`，detail 含各 Flow baseline 前后版本）。

响应：无 data。

### POST /api/change-sets/{id}/rollback

发布回滚（schema §5.6 A）：
1. 校验 status=`published`。
2. 对每个 Flow，基线切回 `baseline_before_version_id`（事务内旧基线置 0、快照置 1）。
3. 按回退后的基线重导图谱边。
4. status → `rolled_back`。
5. 写 audit_logs（`rollback`）。

响应：无 data。

---

## 7. 关系图谱（模块 6，对应 relationship-graph.html）

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/graph` | 任意实体为中心的子图 |
| GET | `/api/graph/entity/{entity_type}/{id}/flows` | 引用该实体的 Flow 候选建议（§8.2） |
| GET | `/api/graph/api/{api_id}/callers` | 以 Api 为中心：谁触发、哪些 Page 调用（§8.1.1） |
| GET | `/api/graph/flow/{flow_id}/versions/{version_id}/chain` | 指定 Flow 版本完整步骤链路（contains/next） |

### GET /api/graph?focus_type=flow|page|action|api&focus_id=10&relation=hosts|triggers|initiates|contains|next

> 前端二选一视图：`panorama`（全图，relation 可省略）或 `ego`（以 focus 节点为中心，默认返回一级邻居）。

响应：

```json
{
  "focus": { "type": "page", "id": 2, "name": "基金列表" },
  "nodes": [ { "id": 2, "type": "page", "name": "基金列表", "version": "v1.1" }, { "id": 5, "type": "action", "name": "click-all-funds" }, { "id": 8, "type": "api", "name": "持仓基金列表" } ],
  "edges": [ { "id": 100, "from": { "type": "page", "id": 2 }, "to": { "type": "action", "id": 5 }, "relation": "hosts", "context": { "type": "page", "id": 2 }, "weight": 1 } ]
}
```

后端按 schema §8.1 实现各 focus 的边集：
- focus=page → hosts（page→action）+ initiates/triggers（page/action→api）；
- focus=action → 该 action 在所属 page 上下文下的边；
- focus=api → to_id=api 且 relation ∈ {initiates, triggers} 的反向边（见 /callers）；
- focus=flow → 指定 Flow **基线版本** 的 contains/next 边（无 `focus_version` 参数时取 `is_baseline=1`）。

全部过滤 `deleted_at IS NULL`。

### GET /api/graph/entity/{entity_type}/{id}/flows

实体 ∈ page/action/api。以该实体被引用的**最新编辑版本**为入口（schema §8.2），返回去重 Flow：

```json
{ "flows": [ { "id": 10, "name": "基金列表登录流程", "latest_version_id": 22, "baseline_version_id": 21 } ] }
```

供发布单「一键绑定受影响业务」与影响评估候选使用（**仅建议**，不自动写 change_set_flows）。

### GET /api/graph/api/{api_id}/callers

按 §8.1.1：

```json
{
  "api": { "id": 8, "method": "POST", "path_pattern": "/api/trade/queryHoldFundList", "name": "持仓基金列表" },
  "callers": [
    { "relation": "triggers", "action_id": 5, "action_name": "click-all-funds", "page_id": 2, "page_name": "基金列表" },
    { "relation": "initiates", "action_id": null, "action_name": null, "page_id": 4, "page_name": "基金详情" }
  ]
}
```

### GET /api/graph/flow/{flow_id}/versions/{version_id}/chain

按 §8.1「选 Flow X」：返回 `steps[]`（顺序）+ `edges[]`（contains + next，context = flow_versions.id）。steps 结构与 §5.2 版本步骤一致。

---

## 8. 业务影响评估（模块 7，对应 impact-analysis.html）

> 核心 = 按资产节点勾选 → 查引用/受影响的 Flow；以及展示受影响 Flow 的步骤序列（含共享节点标注）。

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/impact/assets-tree` | 资产树（业务→分组→Flow/Page/Action/Api，checkbox） |
| POST | `/api/impact/query` | 勾选实体 → 受影响 Flow 列表 |
| GET | `/api/impact/flows/{flow_id}/sequence` | 受影响 Flow 步骤序列（含共享节点） |
| POST | `/api/impact/flows/{flow_id}/to-change-set` | 新建 / 加入发布单 |

### GET /api/impact/assets-tree

响应：

```json
{
  "groups": [
    { "name": "认证鉴权", "nodes": [ { "type": "flow", "id": 10, "name": "用户登录流程" }, { "type": "page", "id": 2, "name": "登录页" } ] }
  ],
  "biz_domains": { "10": "fund-trading" }
}
```

> `groups` 为前端展示分组（V1 用分类树或默认分组均可）；`biz_domains` 供多业务系统展示业务名。

### POST /api/impact/query

Body：

```json
{ "entities": [ { "type": "api", "id": 8 }, { "type": "page", "id": 2 } ] }
```

响应（schema §8.2 反查 + 下游合并）：

```json
{
  "flows": [
    { "flow_id": 10, "flow_name": "用户登录流程", "business": "基金交易系统", "baseline_version": "v1.1", "latest_version": "v1.3", "source": [ { "type": "api", "id": 8, "name": "持仓基金列表" }, { "type": "page", "id": 2, "name": "基金列表" } ], "step_count": 12 }
  ]
}
```

`source` = 该 Flow 因勾选了哪些实体而命中（供「影响来源 A、B 等 n 个」列展示）。

### GET /api/impact/flows/{flow_id}/sequence

按该 Flow **基线版本**步骤展开，标注共享节点（被多个 Flow 引用的实体）：

```json
{
  "flow_id": 10,
  "flow_name": "用户登录流程",
  "baseline_version": "v1.1",
  "stats": { "flow_count": 3, "node_count": 12, "shared_count": 2 },
  "steps": [ { "step_order": 1, "entity_type": "page", "entity_id": 2, "entity_name": "登录页", "shared": true, "ref_count": 2, "source_node": { "…": null } } ]
}
```

> `shared/ref_count` = 该实体被多少个 Flow 基线引用（后端统计）；`stats` 顶部统计条展示。`source_node` 供截图回链。

### POST /api/impact/flows/{flow_id}/to-change-set

Body：`{ "change_set_id": 5 }`（null 或缺省 = 新建）。

- 有 `change_set_id` → 校验发布单为 draft → 写入 change_set_flows（若该 flow 已存在则 `40904`）。
- 无 → 新建 draft 发布单（name 自动「影响面新建」）→ 写入。

响应：`{ "change_set_id": 6, "csf_id": 4 }`。

---

## 9. 审计日志（模块 8，对应 audit-log.html）

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/audit-logs` | 日志列表（多条件过滤） |
| GET | `/api/audit-logs/{id}` | 日志详情（detail 完整展开） |

### GET /api/audit-logs

Query：`operator`、`entity_type`（模块，`page/action/api/flow/change_set`）、`entity_id`、`action`（create/update/delete/commit/publish/rollback/normalize/import）、`result`（`success/failed`）、`start_time`、`end_time`、`keyword`（对象名称模糊）、分页。

items 元素：

```json
{
  "id": 1000,
  "entity_type": "flow",
  "entity_id": 10,
  "entity_name": "基金列表登录流程",
  "action": "publish",
  "operator": "张明",
  "result": "success",
  "summary": "发布「登录模块重构」，推进 3 个 Flow 基线",
  "changes": [ { "field": "baseline_count", "label": "基线推进数", "old": "", "new": "3" } ],
  "snapshot": { "name": "登录模块重构" },
  "related_flows": [ { "name": "用户登录流程", "version_from": "v1.0", "version_to": "v1.2" } ],
  "created_at": "2026-08-05T15:00:00"
}
```

> `summary / changes / snapshot / related_flows` 直接来自 `detail` JSON（schema §6.1.1），服务端反序列化平铺给前端，无需额外 JOIN。列表默认按 `created_at` 倒序。

---

## 10. 接口清单速览

| 模块 | 方法/路径 |
|------|-----------|
| 业务系统 | GET/POST `/api/business-systems`；GET/PUT/DELETE `/api/business-systems/{id}` |
| 录制采集 | POST `/api/recordings`（建实例）；WS `/ws/recordings/{id}`（插件事件流）+ `/watch`（前端进度）；GET `/api/recordings`；GET/PATCH/DELETE `/api/recordings/{id}`；GET `/api/recordings/{id}/nodes`；GET `/api/recordings/{id}/flows` |
| 归一化 | POST/GET `/api/recordings/{id}/normalize`；POST `/api/recordings/{id}/save` |
| 业务资产 | GET `/api/entities/{type}`；GET/PUT/DELETE `/api/entities/{type}/{id}`；PUT `/api/entities/{type}/{id}/categories`；GET `/api/flows/{id}/versions`；GET `/api/flows/{id}/versions/{vid}/steps`；POST `/api/flows/{id}/versions`；GET `/api/flows/{id}/diff` |
| 分类树 | GET `/api/categories/tree`；POST `/api/categories`；PUT `/api/categories/{id}`；PUT `/api/categories/{id}/move`；DELETE `/api/categories/{id}` |
| 发布单 | GET/POST `/api/change-sets`；GET/PUT/DELETE `/api/change-sets/{id}`；POST/DELETE `/api/change-sets/{id}/items(/items/{item_id})`；POST `/api/change-sets/{id}/flows(/flows/{csf_id})`；PUT `/api/change-sets/{id}/flows/{csf_id}`；POST `…/flows/{csf_id}/ignore|restore`；GET `…/flows/{csf_id}/versions`；GET `…/diff`；POST `…/commit|validate|publish|rollback` |
| 关系图谱 | GET `/api/graph`；GET `/api/graph/entity/{type}/{id}/flows`；GET `/api/graph/api/{api_id}/callers`；GET `/api/graph/flow/{flow_id}/versions/{vid}/chain` |
| 影响评估 | GET `/api/impact/assets-tree`；POST `/api/impact/query`；GET `/api/impact/flows/{flow_id}/sequence`；POST `/api/impact/flows/{flow_id}/to-change-set` |
| 审计日志 | GET `/api/audit-logs`；GET `/api/audit-logs/{id}` |

---

## 11. 待确认事项（实现前需定）

1. **业务系统上下文传递**：本版采用请求头 `X-Business-System-Id`。若前后端同源部署亦可改为全局 query 或路径前缀，需实现时定。
2. **`recording_nodes` 只增不改**：节点为 append-only 事实记录，不支持节点级修改/删除（已按此设计）；实例级 `PATCH /api/recordings/{id}` 仅允许 name/remark。
3. **发布单「有意回退」开关**：`PUT …/flows/{csf_id}` 的 `allow_rollback` 字段语义待与产品确认（schema §5.7 step 6 支持回退式发布）。
4. **多业务系统的影响评估**：影响评估按当前 `X-Business-System-Id` 隔离；跨业务系统共享实体（分类树允许跨模块引用）的评估范围 V1 不做。
5. **WebSocket 鉴权**：`/ws/recordings/{id}` 事件通道用 `operator` query 参数标识操作人；正式鉴权（token/session）V1 随无用户体系一并预留。
6. **断点续传粒度**：§3.3 的 `resume_from` 按 `event_ack.offset`（已落库条数）驱动；若插件实际难以维持 offset，可退化为「重连后丢弃未 ack 的微批量帧」并提示人工补录。
