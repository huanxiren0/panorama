# 全景测试平台设计草案：业务图谱 V1

日期：2026-07-09

## 1. 当前阶段目标

当前处于项目探索阶段，先不展开 UI 自动化执行、断言管理、测试数据管理等后续能力，优先收敛全景业务图谱本体。

本阶段目标是定义一套足够轻、可从 Chrome 录制插件稳定抽取、又能支撑后续扩展的业务图谱 V1 模型。

本阶段明确不纳入：

- 断言对象与断言映射
- UI 自动化用例对象
- 测试数据对象
- 组件级建模
- `navigate/system` 作为主动作类型
- 页面识别模型与 `view_signature`

## 2. V1 设计边界

业务图谱 V1 只保留 4 个核心对象：

- `Flow`
- `Page`
- `Action`
- `Api`

Chrome 插件 V1 只要求稳定采集以下原始事实：

- `input`
- `click`
- `select`
- 页面变化
- 网络请求/响应

其中：

- `input/click/select` 进入图谱主对象 `Action`
- 页面变化、网络请求/响应先作为原始事实保存
- `navigate/system` 不要求插件直接录准，由清洗建模层基于原始事实推导

图谱主层在 V1 的服务目标进一步收敛为：

- 优先服务 UI 自动化“去某个页面”
- 暂不优先服务页面识别“认某个页面”

即 `Page` 在 V1 采用 entry-oriented 建模。

## 2.1 图谱边界原则

业务图谱 V1 的边界定义为：

> 图谱 = 从录制流水中清洗出的、可复用的业务流程对象网络。

它只保留对业务路径表达和后续 UI 自动化编排有价值、且具有稳定身份的对象与关系。

边界原则：

1. 图谱只存业务事实，不直接存录制事实
2. 图谱只收稳定可复用对象
3. 图谱主层只描述业务主干，不追求完整技术镜像
4. 图谱服务后续复用，不服务单次回放

## 3. 核心对象定义

### 3.1 Flow

表示一条业务路径，是图谱的业务主线。

Flow 在 V1 中分为两层：

- `Atomic Flow`
- `Composite Flow`

`Atomic Flow` 表示最小可复用业务意图单元，不再继续拆分。

判定标准：

1. 能用一句完整业务话术描述
2. 有明确标
4. 离开当前录制上下文后仍可复用起点和终点
3. 中间步骤服务于同一个业务目

`Composite Flow` 表示由多个 `Atomic Flow` 组合而成的更大业务场景。

示例：

- `登录 -> 资产查询 -> 资产详情`

更推荐的 V1 拆法：

- Atomic Flow：`登录`
- Atomic Flow：`资产查询并打开详情`
- Composite Flow：`登录后查询资产详情`

关注点：

- 业务过程的阶段顺序
- 经过哪些页面
- 包含哪些关键操作

### 3.2 Page

表示用户可感知的页面节点。

示例：

- 登录页
- 资产查询页
- 资产详情页

V1 中 `Page` 先服务 UI 自动化“去某个页面”，不先做页面识别模型。

关注点：

- 用户当前处于哪个页面上下文
- 页面会承载哪些操作
- 页面会自动发起哪些业务接口
- 页面会消费哪些业务接口数据
- 页面通常如何进入

V1 先不做：

- `view_signature`
- `identity_rules`
- 页面识别与确认逻辑

### 3.3 Action

表示用户显式操作。

V1 主类型只保留：

- `input`
- `click`
- `select`

Action 在 V1 中是可被 Flow、Page 和 UI 自动化共同引用的标准动作模板，而不是一次具体录制事件。

关注点：

- 用户实际做了什么
- 动作发生在哪个页面
- 动作是否直接触发某个接口
- 动作是否可稳定命名和引用

### 3.4 Api

表示业务接口节点。

示例：

- 登录接口
- 资产查询接口
- 资产详情接口

Api 在 V1 中只纳入对业务路径成立有直接贡献、且可稳定识别的业务接口对象。

关注点：

- 哪些接口属于业务链路核心能力
- 哪些接口由用户动作触发
- 哪些接口由页面进入自动发起
- 哪些接口数据被页面消费

## 4. 关系模型

V1 固定 6 条关系。

### 4.1 `Flow -> contains -> Page`

含义：

- 一条流程经过哪些页面

边界：

- 表示“经过”，不表示页面被流程独占
- 同一页面可以被多个 Flow 复用

### 4.2 `Flow -> orders -> Action`

含义：

- 一条流程包含哪些步骤，这些步骤有明确顺序

边界：

- 这是业务主线的核心时序关系
- Action 是流程中的一步，不是页面的静态能力集合

### 4.3 `Page -> hosts -> Action`

含义：

- 某个动作发生在哪个页面

边界：

- 只表达动作位置
- 不表达动作一定成功
- 不表达动作一定触发接口

### 4.4 `Action -> triggers -> Api`

含义：

- 用户动作直接触发某个接口

示例：

- 点击登录 -> 登录接口
- 点击查询 -> 资产查询接口

边界：

- 只在有足够证据时建立
- 不因为时间接近就强制绑定

### 4.5 `Page -> initiates -> Api`

含义：

- 页面进入或页面生命周期自动发起某个接口

示例：

- 进入资产详情页 -> 自动发起资产详情接口

边界：

- 这是页面生命周期触发，不是用户主动作
- 不建议虚拟一个假的 `pageStart Action` 进入 Action 体系

### 4.6 `Page -> consumes -> Api`

含义：

- 页面展示依赖某个接口的数据

示例：

- 资产详情页消费资产详情接口

边界：

- 表示页面依赖该接口数据
- 不要求该接口一定由本页发起

## 5. Page 与 Api 的关系结论

`Page` 和 `Api` 不是层级归属关系，而是平行对象。

明确结论：

- `Page` 不是 `Api` 的父对象
- `Api` 也不是 `Page` 的子对象
- 两者通过 `Action`、页面生命周期和数据消费关系发生联系

V1 里，`Page` 和 `Api` 的关系分为两类：

- `Page -> initiates -> Api`
- `Page -> consumes -> Api`

而用户动作与接口的关系单独由：

- `Action -> triggers -> Api`

表达。

## 5.1 Flow 拆分规则

Flow 表示可命名、可理解、可复用的业务意图段，不等于一次完整录制。

拆分优先按业务目标，而不是按页面数量或动作数量。

应拆分为新 `Atomic Flow` 的典型信号：

- 业务目标发生变化
- 从查看切换为编辑、保存、提交、审批等新任务
- 后半段可以被其他场景独立复用
- 一句话已难以准确描述该链路

不应拆分的典型情况：

- 同一业务目标下增加若干原子动作
- 同一目标下自然跨 1-2 个页面
- 同一目标下的查询、点击、进入详情

## 6. Action 类型策略

V1 的 `Action` 主类型只保留：

- `input`
- `click`
- `select`

原因：

- Chrome 插件对这三类用户显式动作更容易稳定捕获
- 动作语义清楚，便于清洗和图谱复用
- 可以把录制层和解释层职责拆开

暂不作为主动作类型的内容：

- `navigate`
- `system`
- `wait`
- `hover`
- `scroll`
- `drag`
- `upload`

处理原则：

- 页面变化、URL 变化、路由变化通过原始事实记录
- 后续由清洗建模层推导 `navigate/system` 等高阶语义

## 7. Chrome 插件采集边界

插件 V1 的职责是“采事实”，不是“解释业务语义”。

插件稳定采集范围：

- `input/click/select`
- 页面变化
- 网络请求
- 网络响应

清洗建模层职责：

- 判断哪些网络请求属于业务核心接口
- 判断某个动作是否触发某个接口
- 判断某个页面是否自动发起某个接口
- 判断某个页面是否消费某个接口
- 将原始录制流水抽象成业务流程

## 7.1 Page 模型：先服务“去”

V1 的 `Page` 采用 entry-oriented 模型，优先回答“怎么进入这个页面”，而不是“怎么识别当前就是这个页面”。

`entry_rules` 的最小集合只回答 4 个问题：

1. 从哪里来
2. 通过什么动作过去
3. 过去后预期到什么路由
4. 是否需要路由参数

推荐结构：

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

字段说明：

- `source_page_keys`：允许从哪些页面进入
- `trigger_action_key`：关键触发动作
- `target_route_pattern`：执行后预期路由模式
- `route_params`：路由参数从当前上下文哪里取

## 8. 推荐最小字段

### 8.1 Flow

- `id`
- `name`
- `flow_type`
- `biz_domain`
- `entry_page_id`
- `status`
- `source_record_id`

### 8.2 Page

- `id`
- `name`
- `route_pattern`
- `page_key`
- `entry_rules`
- `status`

### 8.3 Action

- `id`
- `action_key`
- `name`
- `action_type`
- `page_id`
- `target_locator`
- `target_name`
- `input_binding`
- `status`

约束：

- `action_type` 仅允许 `input | click | select`

建议命名规则：

- `action_key = <action_type>-<business_target>`

示例：

- `input-username`
- `input-password`
- `click-login`
- `input-asset-code`
- `click-search`
- `click-asset-row`

### 8.4 Api

- `id`
- `name`
- `method`
- `path_pattern`
- `api_key`
- `biz_domain`
- `trigger_mode`
- `status`

其中：

- `trigger_mode` 建议允许：
  - `action_triggered`
  - `page_initiated`

## 8.5 Action 模型补充

图谱中的 `Action` 是标准动作模板，不是一次具体录制事件。

`target_locator` 是 UI 自动化可执行基础，建议至少支持一个主 locator 和少量 fallback locator。

`input_binding` 只用于 `input/select`，用于表达动作要绑定哪个业务输入槽位，例如：

- `username`
- `password`
- `asset_code`

## 8.6 Api 纳入与去噪原则

优先纳入以下类型：

1. 用户动作直接触发的业务接口
2. 页面进入自动发起的主数据接口
3. 页面主内容强依赖的核心接口
4. 对业务路径分支有决定作用的接口

V1 默认不纳入：

- 埋点接口
- 静态资源请求
- 轮询请求
- 通用字典/枚举接口
- 通用用户信息接口
- 监控/日志接口
- 非业务关键的辅助接口

`Api` 不以完整实例 URL 为身份，而以：

- `method`
- `path_pattern`
- `biz_name`

作为稳定识别基础。

## 8.7 Api 下游依赖边界

如果一个 `Action` 触发了 `Api1`，而 `Api1` 后又引出 `Api2`，V1 不应简单记录为：

- `Action -> triggers -> Api1`
- `Action -> triggers -> Api2`

更合适的表达是：

- `Action -> triggers -> Api1`
- `Api1 -> calls -> Api2`

这样才能区分：

- 用户动作直接触发的入口接口
- 业务链路中的下游依赖接口

V1 对 `api_calls` 的边界定义为：

> 只表达浏览器侧可观测、对当前业务链路有明确下游依赖关系的请求链。

这意味着：

- 前端可观测到的链式请求，可以尝试建立 `api_calls`
- 浏览器不可观测的后端内部 RPC / 服务间调用，V1 不做

V1 对 `api_calls` 的识别建议采用分级证据：

### Level 1：强证据

满足以下条件时，可高置信度入图：

- `Api2` 明确发生在 `Api1` 返回之后
- `Api2` 的请求参数明显依赖 `Api1` 的返回值
- 两者之间没有新的用户动作介入
- 页面上下文没有切换到另一个独立业务目标

### Level 2：中证据

满足以下条件时，可入候选，建议人工确认：

- `Api2` 紧跟 `Api1` 之后发生
- 没有新的用户动作
- 参数依赖不明显，但时间上相邻

### Level 3：弱证据

以下情况不要直接入图：

- 同时有多个请求并发
- 中间页面状态变化复杂
- 无法确认是否属于同一条业务链上的下游请求

一句话原则：

**V1 的 `api_calls` 是“前端可观测的请求编排依赖”，不是完整后端调用拓扑。**

## 9. 推荐关系表

### 9.1 `flow_pages`

- `flow_id`
- `page_id`
- `page_order`

### 9.2 `flow_actions`

- `flow_id`
- `action_id`
- `step_order`

### 9.3 `page_actions`

- `page_id`
- `action_id`

### 9.4 `action_trigger_apis`

- `action_id`
- `api_id`
- `confidence`
- `evidence_type`

### 9.5 `page_initiate_apis`

- `page_id`
- `api_id`
- `init_phase`
- `confidence`

### 9.6 `page_consume_apis`

- `page_id`
- `api_id`
- `consume_type`
- `confidence`

说明：

- `confidence` 建议从 V1 开始保留，因为很多关系不是 100% 自动确定
- `evidence_type` 用于记录关系判断依据，便于人工清洗和复核

## 10. 示例：资产查询链路

业务流程建议拆为：

- Atomic Flow：`登录`
- Atomic Flow：`资产查询并打开详情`
- Composite Flow：`登录后查询资产详情`

页面：

- 登录页
- 资产查询页
- 资产详情页

动作：

1. 输入账号 `input`
2. 输入密码 `input`
3. 点击登录 `click`
4. 输入资产编号 `input`
5. 点击查询 `click`
6. 点击资产行 `click`

接口：

- 登录接口
- 资产查询接口
- 资产详情接口

资产详情页 `entry_rules` 示例：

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

关系：

- Composite Flow includes `登录` + `资产查询并打开详情`
- Atomic Flow contains 登录页 / 资产查询页 / 资产详情页
- Atomic Flow orders 输入账号 / 输入密码 / 点击登录 / 输入资产编号 / 点击查询 / 点击资产行
- 登录页 hosts 输入账号 / 输入密码 / 点击登录
- 资产查询页 hosts 输入资产编号 / 点击查询 / 点击资产行
- 点击登录 triggers 登录接口
- 点击查询 triggers 资产查询接口
- 资产详情页 initiates 资产详情接口
- 资产查询页 consumes 资产查询接口
- 资产详情页 consumes 资产详情接口

## 11. V1 不做的事项

为了控制复杂度，以下内容延后到后续阶段：

- `Component` 建模
- 字段级对象与字段映射
- 断言模型
- UI 自动化执行对象
- 测试数据模型
- `navigate/system` 主动作体系
- 页面识别模型与 `view_signature`

## 12. 下一步设计议题

文档落地后，下一步继续细化：

1. 图谱清洗规则
2. 原始录制流水如何归并成标准 Flow
3. Page 的 route 与 entry 规则归并规范
4. Api 去噪规则与业务接口识别规则
5. Action 与 Api/Page 的关系置信度规则
6. `api_calls` 的识别与置信度规则
