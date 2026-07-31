# 归一化引擎具体设计 V1

日期：2026-07-24
版本：V1（衔接 schema V2.3 / 模块说明 V1.0 / PRD V1.2 已对齐口径）

> 本文回答："归一化引擎怎么实现"。定位为**可落地的 MVP 设计**，核心原则是
> **规则 + 人工审核（不赌全自动）** —— 引擎产出"预览包"，由用户在录制管理中心确认后
> 保存业务 Flow 时原子落库实体与关系（见模块2/3、PRD 阶段三）。

---

## 0. 边界与输入/输出

### 0.1 输入
`recording_nodes`（录制层，已由导入层把 Chrome 插件原始 JSON 归一化为标准事件行）。
每行关键字段：`node_type`(api/route/click/input/select/noise)、`http_method`、`path`、
`base_url`、`element_selector/element_text/element_title/element_tag/label_text`、
`locator_candidates`、`page_title`、`trace_id`、`timestamp_ms`、`instance_id`。

### 0.2 输出
**预览包（PreviewPackage，纯 JSON，不落库）**，结构见 §2（内存模型）。包含：
- 候选 `pages` / `actions` / `apis`（各带候选 `review_status`）
- 候选 `flow_candidates`（步骤按时间排序，每个步骤带 `source_node_id` 用于截图回链）

> **V1 不做关系推断**：实体间因果/关联关系（hosts/triggers/initiates/consumes/api_redirect）不在归一化阶段产出，留待用户在图谱 UI 手动标注或后续阶段（schema §4 已推迟关系层）。

### 0.3 不负责
执行、断言、跨环境 `base_url` 映射、Component 建模、字段级断言映射。
V1 不做全自动（无人工）落库。

---

## 1. 整体流水线（7 阶段）

```
recording_nodes
   │
   ▼
[S1 噪声过滤]  → 丢弃 noise / V_STORAGE / 非目标事件
   │
   ▼
[S2 上下文绑定] → 路由规范化 + 时间窗分组（每个事件归属当前 page 上下文）
   │
   ▼
[S3 实体抽取]  → Page / Action / Api 候选（含去重与跨页消歧）
   │
   ▼
[S4 Flow 装配] → 按时间排序步骤，生成 flow_candidates（atomic/composite）
   │
   ▼
[S5 审核标记] → 全部候选统一赋 review_status=pending
   │
   ▼
[S6 预览包装配] → 输出 PreviewPackage JSON（供 UI 渲染）
```

每个 Stage 是**纯函数**：输入上一步内存模型，输出下一步内存模型，便于单测与串联。

---

## 2. 内存中间模型（伪结构）

```ts
type CandPage = {
  page_key: string; route_pattern: string; name: string;
  base_url: string; entry_rules: object[];
  source_node_ids: number[]; review_status: 'pending';
}
type CandAction = {
  action_key: string; action_type: 'input'|'click'|'select';
  name: string;
  locator_strategy: 'data-trace-id'|'data-testid'|'id'|'css'|'text';
  locator_value: string; fallback_locators: object[];
  page_key: string; input_binding?: string;  // input/select 从 label_text / element_text / 业务语义推导，不记录具体值
  source_node_ids: number[]; review_status: 'pending';
}
type CandApi = {
  api_key: string; method: string; path_pattern: string; name: string;
  source_node_ids: number[]; review_status: 'pending';
}
type PreviewPackage = {
  recording_instance_id: number;
  pages: CandPage[]; actions: CandAction[]; apis: CandApi[];
  flow_candidates: { flow_key:string; flow_type:'atomic'|'composite';
                     steps: Step[] }[];
  stats: { noise_count:number; kept_count:number };
}
```

---

## 3. 各阶段算法（基于真实样本落地）

### S1 噪声过滤
- 保留 `node_type ∈ {route, click, input, select, api}`；`noise` 与 `V_STORAGE` 直接丢弃。
- `recording_instances.noise_count` 记录丢弃数（含用户在流水修正里标 `is_excluded=1` 的行）。
- 样本：38 事件 → ACTION 3 + PAGE 4 + API 20 保留，V_STORAGE 11 丢弃。

### S2 上下文绑定
- **路由规范化**：取 `commonInfo.pagePath`（`#/fundList`、`#/funds/manager/23087/009576/%E...`）。
  - 去 `#`、URL decode、小写、去 query。
  - 路径参数泛化：分段匹配 `^\d+$` 或 32 位 hex 或 base64 长串 → `{param}`。
    例：`#/funds/manager/23087/009576/%E4%B8%9C...` → `/funds/manager/{managerId}/{fundCode}/{fundName}`。
- **时间窗分组**：按事件时间戳，把每个事件归属到"其发生前最近一条 route 事件"的页面上下文。
  这样 click/input/api 都能知道自己发生在哪个 page。

### S3 实体抽取

**Page 抽取（高置信）**
- 每条不同 `route_pattern` = 1 个 page 候选；`route_pattern` 由 `path` 去 `#`、URL decode、小写、去 query 后得到。
- `base_url` 直接取自录制节点，作为 `page_versions.base_url` 初始值。
- `page_key`：route_pattern 去 `/`、去参数 → slug，如 `fund-list-page`、`fund-manager-page`。
- `name` 优先取 `page_title`，缺失时从 HTML 标题或 route_pattern 推导。
- 路由是确定性信号，天然高可信；仍标记 `review_status=pending` 交人工确认。

**Action 抽取（高风险，需人工）**
- `action_type`：`CLICK→click`、`INPUT→input`、`SELECT→select`。
- `input_binding`：优先 `elementText` / `elementTitle` / `label_text`；缺失用 `aria-label`/`placeholder`。
  样本：`全部基金` → `click-all-funds`；`东方红智远...` → 抽象为 `click-fund-row`（**不**把实例文本当动作名）。
- `input_binding`（仅 input/select）：从 `label_text` / `element_text` / 业务语义推导语义槽位名（如 `asset_code`），**不保留具体输入值**。
- `locator_strategy` 优先级：从 `locator_candidates` 中选取最优：`data-trace-id` > `data-testid` > `id` > `css` > `text`；其余候选写入 `fallback_locators`。
  - **⚠️ 样本关键事实**：点击事件 CSS 为 `div.dfham-page-item > ... > div.dfham-link-title`，
    HTML 仅含 Vue 作用域哈希 `data-v-b623238c`（**不稳定**），**无 `data-testid`/`data-trace-id`**。
    → 只能文本回退（`text` + `全部基金`），标记 `review_status=pending`，必须人工确认。
- **同页去重**：同 `page_key` + 同 `action_type` +（`input_binding` 近义或 locator 一致）→ 合并为同一候选。
- **跨页消歧（呼应 P2-1）**：`action_key` 全局 UNIQUE，若生成的 key 已存在但归属不同 page，
  则在 `input_binding` 加页面提示消歧，如 `click-search` vs `click-list-search`，避免错误合并。
- **动态集合抽象**：列表行/卡片/操作列 → 抽象为通用 action（`click-fund-row`），实例文本仅作参考，标记 `review_status=pending`。

**Api 抽取（中高置信）**
- 完整 URL = `base_url` + `path`；若 `path` 已是完整 URL 则直接使用。
- `path` 规范化：去 query，路径参数泛化（`/api/trade/getFundDetail/123` → `/api/trade/getFundDetail/{id}`）。
- `api_key = <method>-<path_pattern_hash>`：对 `METHOD path_pattern` 取短哈希（FNV-1a / MD5 前 8 位 hex），
  如 `post-3f9a2c1b`。`api_key` 唯一，冲突时追加序号后缀。
- **噪声排除**：默认 denylist + 启发式（`/static/*`、config、ads、warning、dynamicConfig、getAppMeta* 等）。
  样本排除：`/api/app/dynamicConfig/json`、`/api/public/getWarningList`、`/api/public/getAppMetaImagePrefixUrl` 等。
- 业务接口（`/api/trade/*`、`/api/.../query*` 等）默认纳入；public/config 类按 denylist 直接排除。

### S4 Flow 装配
- 把保留的 `route/action/api` 事件按 `timestamp_ms` 排序，生成步骤序列。
- 每步 `source_node_id` = 对应 `recording_nodes.id`（用于 Flow 详情页回链截图）。
- 预览期实体未落库，`entity_version` 填占位 `"preview"`；若命中已存在实体则用其 `current_version`。
- **MVP 拆分策略**：默认产出 **1 个 composite flow 候选**（用户随后在编排 UI 拆分/设子流）；
  进阶：以"page 锚点"切分，每段生成 atomic 候选，再拼 composite（样本即 `open-all-funds-list` / `open-fund-detail-from-list` / `open-fund-manager-from-detail` + composite）。
- `flow_type`：`atomic`（仅 page/action/api 步）/ `composite`（含 flow 步）。

### S5 审核标记
- 所有候选（Page / Action / Api / Flow）默认 `review_status='pending'`（schema §1.4 口径），由人工在录制管理中心确认命名与归属。
- 引擎不评分、不自动置顶；UI 统一展示待确认项，命名给"建议名"供人工一键采纳。

### S6 预览包装配
- 组装 §2 的 `PreviewPackage` JSON，附 `stats`（噪声数/保留数/低置信数）。
- 输出即模块2/3 渲染的数据；用户确认保存 Flow → 持久化服务按 `*_key` 去重复用、原子落库。

---

## 4. 已移除的能力（置信度评分 + 关系推断）

> **设计变更（2026-07-24）**：V1 同时移除两件事：
> 1. **数值置信度评分**——录制时序与选择器无法支撑可靠的 0–1 打分，分数易误导；
> 2. **关系推断（归一化 S4）与关系层表**——仅从录制时序无法可靠判断接口上下游与实体间因果（见 schema §4，关系层整体推迟）。
>
> 因此归一化引擎只产出**实体（Page/Action/Api）+ Flow 步骤**，所有候选统一 `review_status=pending` 交人工审核；
> 实体间因果/关联关系留待用户在图谱 UI 手动标注或后续阶段补充。流水线 `score` / `relate` 阶段移除，配置项"置信阈值"作废。

---

## 5. 衔接持久化与审核（已对齐口径）

```
PreviewPackage ──▶ 录制管理中心 UI（用户审核/改名/丢弃低置信）
                       │
            ┌──────────┴───────────┐
       [保存业务 Flow]          [放弃]
            │                        │
   持久化服务（原子事务）：       什么都不写
   - actions/pages/apis 按 *_key 去重（存在复用/不存在新建）
   - flows + flow_versions（版本元数据行）+ flow_step_entities（首版步骤，带 source_node_id）
   - audit_logs 记 normalize + create
```

- 仅 `flows` 有 `baseline_version_id`；保存 Flow 时首版即当前版本，基线由用户编排后选版本设置（模块5）。
- `needs_update` **不落库**，由基线 `flow_step_entities` 中实体版本 vs 实体当前版本实时推导。

---

## 6. 真实样本跑通验证（golden test 素材）

用 `data/route-recorder-1234-test-2026-07-09T06-32-25-941Z.json` 做端到端验证，预期产出：
- 5 个 Page：`homepage-products-page` / `fund-list-page` / `fund-detail-medium-page` / `fund-detail-page` / `fund-manager-page`
- 3 个 Action：`click-all-funds`(文本回退,低置信) / `click-fund-row` / `click-fund-manager`
- 8 个业务 Api（排除 ~8 个噪声接口），如 `post-query-hold-fund-list`、`post-get-fund-manager-info` 等
- 1 个 composite flow 候选 +（进阶）3 个 atomic 候选

该样本应固化为引擎的单测 golden case。

---

## 7. 实现建议

- **语言/框架**：引擎为纯函数管线，Python 或 TS 均可（项目技术栈待定，schema 未定）。建议与后端同语言。
- **可测试性**：S1–S6 每阶段独立、可单测；用样本 JSON 做 golden test + 回归基准。
- **配置外置**：噪声 denylist、时间窗宽、路径参数识别正则 → 配置项，便于调参不改动算法。
- **模块划分**：`ingest`（已存在）/ `filter` / `context` / `extract`(page,action,api) / `assemble_flow` / `package`。
- **不做的范围**：全自动无人工、跨环境 base_url 映射、断言/Component、字段级映射。

---

## 8. 一句话总结

归一化引擎 = **噪声过滤 → 路由/上下文绑定 → 实体抽取 → Flow 装配 → 审核标记 → 预览包** 的纯函数流水线；
输出预览包交人工确认，保存 Flow 时按 `*_key` 原子去重落库。**选择器不可靠（样本无稳定属性）、实体间因果与接口上下游无法判定
是两大现实约束，因此 V1 不做数值置信度评分、不做关系推断（关系层推迟，见 schema §4），全部候选统一 `review_status=pending`
交人工审核——这就是"规则 + 人机协同"的具体落点。**
