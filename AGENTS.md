# AGENTS.md — 全景测试工作台 (Panorama Test Platform)

## 项目目标

通过 Chrome 插件录制业务操作，清洗归并为可复用的业务 Flow 数据，服务 Robot Framework 进行 UI 自动化和 API 自动化。

## 当前阶段

项目处于**早期探索/设计阶段**，尚未有可运行代码。所有设计文档位于 `specs/` 目录。

## 核心架构 —— 业务图谱 V1

4 个核心对象，存储在关系型数据库中：

| 对象 | 版本化 | 说明 |
|------|--------|------|
| **Flow** | ✅ `flow_versions` | 业务流程。Atomic + Composite，基线版本用于执行与回归 |
| **Page** | ✅ `page_versions` | 用户可感知的页面节点。**唯一有稳定变化信号的实体**，是业务影响评估的锚点 |
| **Action** | ❌ 无版本 | 标准动作模板（不是事件实例）。V1 仅 `input / click / select`，原地更新 |
| **Api** | ❌ 无版本 | 业务关键接口。不存实例 URL，以 `method + path_pattern` 为身份，原地更新 |

### 版本化策略 —— 为什么只对 Flow 和 Page 做版本

- **Action 无法精准对比变化**：locator 变了，无法判断是"这个 Action 被修改了"还是"这是一个新增的 Action"。强行版本化是假精准。
- **Api 无法精准对比变化**：浏览器侧只能观测请求/响应，无法感知后端内部逻辑变更。版本号变化不代表接口语义真的变了。
- **Page 是唯一稳定锚点**：`route_pattern` 的变化是确定性信号，且 Page 承载的 Action 集合变化天然可观测。

因此：**只有 Flow 和 Page 有版本表。Action 和 Api 是原地更新的简单记录，不追踪历史版本。业务影响评估仅通过 Page 版本变化来驱动。**

### 表简化对照

```
之前（版本中心模型）：                    现在（简化模型）：
actions + action_versions              actions（单表，原地更新）
apis    + api_versions                 apis（单表，原地更新）
pages   + page_versions                pages + page_versions（保留）
flows   + flow_versions                flows + flow_versions（保留）
flow_step_entities                     flow_step_entities（保留，contains/next 权威源）
                                       graph_edges（新增，hosts/triggers/initiates 权威源）
                                       change_sets + change_set_items（新增，发布单）
```

### 核心关系

- **Flow → 实体**：`Flow -> contains -> Page` / `Flow -> orders -> Action` / `Flow -> calls -> Api` 通过 `flow_step_entities` 表达。`entity_type` = `action | page | api | flow`。
- **graph_edges 统一关系表**：hosts / triggers / initiates 为权威源；contains / next 从 `flow_step_entities` 派生。支持任意节点为中心的图谱查询，双向索引覆盖。
- **实体归属**：
  - `actions.page_id`（FK，Action 单归属 Page）
  - Action→Api、Page→Api 的触发/发起关系由 `graph_edges` 承载，不在主表内存关系字段

### 发布单

用户编辑 Action/Api → 暂存到发布单 → 提交发布单 → 系统收集受影响 Page → 生成新 `page_versions` → 写入新 `graph_edges` 行 → `needs_update` 传导到引用该 Page 的 Flow。

### 业务影响评估（needs_update）

**仅通过 Page 版本变化驱动**，不再通过 Action/Api：

```
Flow 基线版本中引用的 Page 版本 ≠ Page 当前版本 → Flow needs_update
```

Action 或 Api 的变更不直接触发 `needs_update`——因为它们没有版本号可以比对。用户修改 Action/Api 后，通过发布单提交触发受影响 Page 生成新版本，`needs_update` 自动传导到引用该 Page 的 Flow。

### 核心设计原则

- **图谱 = 清洗后可复用的业务流程对象网络**，不是录制事实的堆砌
- **Action = event template**，不是 event instance。录制时的具体值（如 `alice`、`A001`、`第 3 行`）不作为 Action 身份
- **Page 先服务"去"，再服务"认"** — route_pattern 比 view_signature 优先
- **Page 是变化检测的唯一锚点** — Action/Api 不追踪版本，业务影响评估走 Page
- **原始录制数据独立存放**，不直接混入图谱主表
- **graph_edges 统一承载实体间关系** — 不用 JSON 数组存关系，双向索引覆盖任意节点图谱查询

## Action 命名约定

Action 的 `name` 推荐格式：`<action_type>-<business_target>`。示例：

- `input-username` / `click-login` / `click-asset-row` / `select-asset-status`

约定：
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
| 标准 Action (name, action_type, target_locator, input_binding) | ✅ 图谱 actions 表 | ✅ 作为 UI 操作步骤 |
| 标准 Page (route_pattern, title) | ✅ 图谱 pages 表 | ✅ "去某个页面"的目标 |
| 标准 Flow (step 序列) | ✅ 图谱 flows 表 | ✅ 测试用例编排模板 |
| 标准 Api (method, path_pattern) | ✅ 图谱 apis 表 | ✅ API 自动化调用目标 |
| 实体间关系 (hosts/triggers/initiates) | ✅ graph_edges 表 | ❌ 不直接消费 |
| 发布单 (change_sets) | ✅ 变更层 | ❌ 不直接消费 |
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
- `specs/*-graph-v1-schema.md` — 旧版表结构设计（V2.x，含版本中心模型，已废弃）
- `specs/*-schema-simplified-v1.md` — **当前最新**简化表结构（仅 Flow/Page 有版本）
- `specs/*-normalization-engine-design-v1.md` — 归一化引擎流水线设计

## V1 不做的事项

- Component 建模
- 字段级断言映射
- UI 自动化执行对象
- 测试数据模型
- `navigate/system` 主动作类型
- 页面识别模型与 `view_signature`
- 断言模型
- 实体间关系表与因果推断
- Action 和 Api 的版本追踪（原因见上方「版本化策略」）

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