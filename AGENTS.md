# AGENTS.md — 全景测试工作台 (Panorama Test Platform)

## 项目目标

通过 Chrome 插件录制业务操作，清洗归并为可复用的业务 Flow 数据，服务 Robot Framework 进行 UI 自动化和 API 自动化。

## 当前阶段

项目处于**早期探索/设计阶段**，尚未有可运行代码。所有设计文档位于 `specs/` 目录。

## 核心架构 —— 业务图谱 V1

4 个核心对象，存储在关系型数据库中：

| 对象 | 说明 |
|------|------|
| **Flow** | 业务流程。Atomic Flow（最小可复用业务意图） + Composite Flow（多个 Atomic 组合） |
| **Page** | 用户可感知的页面节点。采用 entry-oriented 模型（先服务"怎么去"，不先做页面识别） |
| **Action** | 标准动作模板（不是事件实例）。V1 只保留 `input / click / select` |
| **Api** | 业务关键接口。不存实例 URL，以 `method + path_pattern` 为身份 |

### 核心关系（V1 范围说明）

- **Flow → 实体（保留）**：`Flow -> contains -> Page` / `Flow -> orders -> Action` 通过 `flow_step_entities` 表达（步骤即 Flow 经过的页面、有序动作、调用的接口），V1 已实现。
- **实体内嵌关联（V1 实现）**：`Page -> hosts -> Action`、`Action -> triggers -> Api`、`Action/API -> triggers -> Page` 等实体间关联不作为独立关系表，而是**作为实体/版本表的字段内嵌在实体定义中**：
  - `page_versions`：`contains_action_ids`（承载 Action）、`initiates_api_ids`（发起 API）、`triggered_by_action_id` / `triggered_by_api_id`（触发来源）
  - `action_versions`：`page_id`（所属 Page）、`triggered_api_ids`（触发 API）
  - `apis` / `api_versions`：`triggered_by_action_id`（触发动作）、`initiated_by_page_id`（发起页面）
  - 归一化引擎在生成候选实体时一并推断这些关联值，写入实体版本表，不写独立关系表。
- **独立关系层（V1 推迟）**：`confidence` / `evidence_type` / `review_status` 等字段以及独立的关系表（`page_api_relations`、`action_api_relations` 等 6 张表）推迟至后续阶段，留待用户在图谱 UI 手动标注或后续阶段补充。

### 核心设计原则

- **图谱 = 清洗后可复用的业务流程对象网络**，不是录制事实的堆砌
- **Action = event template**，不是 event instance。录制时的具体值（如 `alice`、`A001`、`第 3 行`）不作为 Action 身份
- **Page 先服务"去"，再服务"认"** — route_pattern 比 view_signature 优先
- **原始录制数据独立存放**，不直接混入图谱主表
- V1 不做独立关系表（`confidence` / `evidence_type` 等随关系层推迟，见 schema V2.3 §4）；实体间关联作为字段内嵌在实体版本表中，图谱由标准实体 + Flow 步骤（`flow_step_entities`）构成
- **实体内嵌关联**：实体间关联关系（Page→Action→Api 的归属与触发）直接作为实体字段记录，不设立独立关系表，避免 V1 阶段过度设计。

## Action 命名规则

```text
action_key = <action_type>-<business_target>
```
示例：`input-username`, `click-login`, `click-asset-row`, `select-asset-status`

- 语义稳定，避免技术细节
- 不携带具体输入值
- 同一 Page 下尽量唯一

## 目录结构

```
PanoTestPlatform/
├── data/           # 录制原始数据样本
│   └── route-recorder-1234-test-*-.json   # Chrome 插件导出的完整录制 JSON
├── specs/          # 设计文档（V1 阶段产物）
│   ├── *-action-normalization-v1.md       # 录制事件→标准 Action 归并规则
│   ├── *-graph-v1-design.md               # 业务图谱 V1 架构设计
│   ├── *-graph-v1-schema.md               # 数据库表结构设计
│   └── *-route-recorder-sample-flow-candidates.md  # 录制样本分析
└── AGENTS.md       # 本文件
```

## 录制原始数据格式

`data/` 下存放 Chrome 插件导出的完整录制 JSON，每条记录包含 38 个事件（以样本为例），结构如下：

### 顶层结构
```json
{
  "taskId": "1234-test",
  "exportedAt": "2026-07-09T06:32:25.922Z",
  "eventCount": 38,
  "events": [ ... ]
}
```

### 每条事件结构
```json
{
  "commonInfo": {
    "pagePath": "#/homepage/products",  // 事件发生时的页面路径
    "timestamp": 1783578726126          // 时间戳
  },
  "specificInfo": {
    "node_type": "ACTION | PAGE | API | V_STORAGE",  // 事件大类
    "actionType": "CLICK",             // 仅 ACTION 类型有
    "clickInfo": {                     // ACTION-CLICK 时填充
      "elementSelector": "...",        // CSS 选择器
      "elementTitle": "全部基金",       // 元素文本
      "elementType": "div"
    },
    "request": { ... },                // 仅 API 类型有，含 method/url/headers/queryParams
    "response": { ... },               // 仅 API 类型有，含 body/costTime/headers
    "storageInfo": { ... },            // 仅 V_STORAGE 类型有
    "htmlSource": { ... }              // 元素/页面 HTML 快照
  }
}
```

### 事件类型
| node_type | 数量(样本) | 说明 |
|-----------|-----------|------|
| **ACTION** | 3 | 用户操作（CLICK / INPUT / SELECT） |
| **PAGE** | 4 | 页面变化（路由切换） |
| **API** | 20 | 网络请求/响应 |
| **V_STORAGE** | 11 | 本地存储变化 |

## 录制数据 → Robot Framework 的边界

### 三层架构

```
┌──────────────────────────────────────────────────┐
│  ① 原始录制层 (Raw)                              │
│  data/*.json                                     │
│  Chrome 插件采集的原始事件（含全部技术细节）         │
│  事件结构：ACTION / PAGE / API / V_STORAGE         │
│  含完整 CSS 选择器、HTML 快照、请求/响应体          │
└──────────────┬───────────────────────────────────┘
               │ 清洗归并 (Normalization)
               ▼
┌──────────────────────────────────────────────────┐
│  ② 业务图谱层 (Graph)                            │
│  Flow / Page / Action / Api                      │
│  稳定、可复用、剥离了实例值的标准对象               │
│  Action = event template（不是 event instance）    │
│  例如：click-asset-row（不是"点击第3行"）          │
└──────────────┬───────────────────────────────────┘
               │ 服务消费
               ▼
┌──────────────────────────────────────────────────┐
│  ③ 自动化执行层 (Robot Framework)                 │
│  消费图谱中的标准 Action 和 Flow                   │
│  用于生成 UI 自动化用例和 API 自动化用例            │
│  Robot Framework 不感知原始录制细节                │
└──────────────────────────────────────────────────┘
```

### 边界定义

| 边界 | 属于录制/图谱侧 | 属于 Robot Framework 侧 |
|------|---------------|----------------------|
| 原始事件 (含 HTML、selector、请求体) | ✅ 存于 records 表 | ❌ 不直接消费 |
| 标准 Action (action_key, locator_strategy, business_target) | ✅ 图谱 actions 表 | ✅ 作为 UI 操作步骤 |
| 标准 Page (route_pattern, title) | ✅ 图谱 pages 表 | ✅ "去某个页面"的目标 |
| 标准 Flow (step 序列) | ✅ 图谱 flows 表 | ✅ 测试用例编排模板 |
| 标准 Api (method, path_pattern) | ✅ 图谱 apis 表 | ✅ API 自动化调用目标 |
| 具体输入值（"A001"、"alice"） | ✅ 仅存于运行上下文 | ❌ 不硬编码到用例 |
| 测试数据管理 | ❌ V1 不做 | ✅ 由 Robot Framework 或上层管理 |
| 断言规则 | ❌ V1 不做 | ✅ 由 Robot Framework 用例定义 |
| 执行报告 | ❌ V1 不做 | ✅ 由 Robot Framework 生成 |

### 一句话原则

**图谱负责"有什么操作、在哪个页面、怎么定位"；Robot Framework 负责"什么时候执行、用什么数据、断言什么结果"。**

## 重要文档（修改敏感区域前必读）

- `data/*.json` — Chrome 插件录制的原始样本，理解输入格式
- `specs/*-action-normalization-v1.md` — Action 归并规则、命名规则、locator 策略
- `specs/*-graph-v1-design.md` — 整体架构、对象定义、关系模型、边界原则
- `specs/*-graph-v1-schema.md` — 表结构、主键策略、枚举值、外键关系
- `specs/*-route-recorder-sample-flow-candidates.md` — 从原始数据→图谱候选对象的完整推导示例

## V1 不做的事项

- Component 建模
- 字段级断言映射
- UI 自动化执行对象
- 测试数据模型
- `navigate/system` 主动作类型
- 页面识别模型与 `view_signature`
- 断言模型
- 实体间关系表与因果推断（置信度评分、`api_call_chains` 等；见 schema V2.3 §4）

## Chrome 插件采集边界

插件 V1 职责是"采事实"不"解释语义"。稳定采集范围：
- `input / click / select`
- 页面变化
- 网络请求 / 响应

清洗建模层负责推导业务语义（哪些接口属于业务核心、动作是否触发接口、页面是否消费接口等）。

## 技术栈（待定）

项目尚未选择具体实现技术栈。后续引入时需在此补充：
- 数据库选型
- 后端框架
- 前端技术
- Robot Framework 集成方式
- 构建/测试命令