# 全景测试平台设计草案：原始录制事件归并为标准 Action V1

日期：2026-07-09

## 1. 目标

本文档只讨论一件事：

> 如何把 Chrome 插件采集到的原始录制事件，归并成图谱里的标准 `Action` 对象。

这里的 `Action` 指业务图谱主层中的标准动作模板，不是一次具体事件实例。

本文档服务的范围是：

- 图谱 V1
- `Action` 主类型仅保留 `input / click / select`
- `Page` 采用 entry-oriented 模型
- 优先服务后续 UI 自动化“去”和动作复用

本文档不讨论：

- Page 识别
- Api 去噪
- 断言映射
- 自动化执行结果

## 2. 核心结论

原始录制事件与标准 `Action` 的关系是：

- 原始录制事件：某次操作真实发生的日志
- 标准 `Action`：清洗后可复用、可命名、可被 Flow 和 Page 引用的动作模板

一句话定义：

**Action 不是 event instance，而是 event template。**

## 3. 输入与输出

### 3.1 输入

Chrome 插件采集的原始事件，V1 只关注：

- `input`
- `click`
- `select`

每个原始事件至少应包含：

- `record_id`
- `event_id`
- `event_type`
- `timestamp`
- `page_context`
- `locator_candidates`
- `target_text`
- `target_tag`
- `target_attrs`
- `input_value`（仅 input/select）

### 3.2 输出

归并后的标准 `Action` 至少应产出：

- `action_key`
- `name`
- `action_type`
- `page_key`
- `target_name`
- `target_locator`
- `input_binding`（仅 input/select）
- `status`

## 4. 归并总原则

### 4.1 先按 Page 归并，再按动作语义归并

同名动作在不同页面不应直接合并。

例如：

- `click-search` 在资产查询页和用户查询页不是同一个 Action

所以归并顺序建议为：

1. 确定事件所属 `Page`
2. 再在页面内判断动作是否可合并

### 4.2 优先保留业务语义，不保留一次性实现细节

应保留：

- 登录按钮
- 查询按钮
- 资产编号输入框

不应直接拿来作为最终动作身份的：

- 动态 DOM id
- 临时 class
- 本次录制中的具体输入值

### 4.3 同一动作要能跨录制复用

一个原始事件能否归并为标准 `Action`，关键判断不是“这次录到了”，而是：

**离开这次录制后，它还能不能被复用。**

## 5. 归并流程

建议按 5 步走。

### 5.1 第一步：过滤非目标事件

V1 直接过滤掉：

- `hover`
- `scroll`
- `wait`
- `keypress`
- `mousemove`
- 纯系统事件

只保留：

- `input`
- `click`
- `select`

### 5.2 第二步：绑定页面上下文

为每个原始事件绑定：

- `page_key`
- `page_id`（若已落库）

只有同一页面上下文内的事件，才进入后续归并。

### 5.3 第三步：提取动作语义候选

从原始事件中提取候选语义信息：

- 动作类型：`input/click/select`
- 目标业务名称候选
- 目标定位候选
- 输入槽位候选

例如：

原始事件：

- `event_type = click`
- `target_text = 查询`
- `target_tag = button`
- `page_key = asset-query-page`

可提取为：

- `action_type = click`
- `target_name = 查询按钮`
- `action_key candidate = click-search`

### 5.4 第四步：与已有 Action 做归并匹配

在同一 `page_key` 下，使用以下维度匹配已有 Action：

1. `action_type` 是否一致
2. `target_name` 是否一致或高度相近
3. `target_locator` 主定位是否一致
4. `input_binding` 是否一致（对 input/select）

匹配成功：

- 归并到已有 `Action`

匹配失败：

- 创建新 `Action`

### 5.5 第五步：生成稳定 Action

最终落成标准 `Action` 时，输出：

- 稳定命名
- 稳定定位
- 稳定输入绑定

避免把一次性录制细节带入主图谱。

## 6. 三类 Action 的归并规则

### 6.1 `input`

`input` 的核心不是“输入了什么值”，而是：

- 在哪个页面
- 往哪个业务输入槽位填值

归并时：

- 忽略本次具体输入值
- 优先识别输入框业务语义
- 产出稳定 `input_binding`

示例：

原始事件可能分别录到：

- 输入 `A001`
- 输入 `A002`

如果都是资产查询页的资产编号输入框，则都应归并成：

- `action_key = input-asset-code`
- `input_binding = asset_code`

### 6.2 `click`

`click` 的核心不是点了一次，而是：

- 点的是哪个业务目标
- 是否可复用为稳定操作

归并时优先看：

- 按钮文案
- 邻近 label
- 元素角色
- 稳定 locator

示例：

- 点击“登录”按钮 -> `click-login`
- 点击“查询”按钮 -> `click-search`
- 点击资产列表行 -> `click-asset-row`

### 6.3 `select`

`select` 的核心是：

- 选择的是哪个业务字段
- 不是本次具体选了哪个值

示例：

- 选择“资产状态=启用”
- 选择“资产状态=停用”

都应归并成：

- `action_key = select-asset-status`
- `input_binding = asset_status`

## 7. Action 命名规则

V1 建议统一：

`action_key = <action_type>-<business_target>`

示例：

- `input-username`
- `input-password`
- `click-login`
- `input-asset-code`
- `click-search`
- `click-asset-row`
- `select-asset-status`

命名要求：

- 语义稳定
- 避免技术细节
- 避免带具体值
- 同页面下尽量唯一

## 8. target_name 生成规则

`target_name` 是给人看的业务名称，建议从以下优先级提取：

1. 元素可见文案
2. 元素关联 label
3. 业务字段名
4. 稳定 aria/title/placeholder

示例：

- `登录按钮`
- `资产编号输入框`
- `资产状态下拉框`
- `资产列表行`

不要直接使用：

- 随机 id
- CSS class 名
- 动态文本值

## 9. target_locator 归并规则

V1 的 locator 目标不是“记录所有候选”，而是“沉淀一个主 locator 和少量 fallback”。

推荐结构：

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

归并规则：

- 若新事件与已有 Action 的主 locator 一致，优先归并
- 若主 locator 不一致但语义一致，可进入人工确认
- 若 locator 明显漂移，不能直接自动合并

## 10. input_binding 归并规则

`input_binding` 只对 `input/select` 生效。

它的目标是把 UI 动作和业务参数槽位绑定起来。

示例：

- `username`
- `password`
- `asset_code`
- `asset_status`

归并时不要使用具体输入值作为 binding。

错误示例：

- `A001`
- `启用`

正确示例：

- `asset_code`
- `asset_status`

## 11. 自动归并与人工确认边界

### 11.1 可自动归并

满足以下条件，可自动归并进已有 Action：

- 同一 `page_key`
- 相同 `action_type`
- 相同或高度相近 `target_name`
- 主 locator 一致
- `input_binding` 一致（如适用）

### 11.2 进入人工确认

出现以下情况，进入人工确认队列：

- 同语义但 locator 变化明显
- 同页面下多个按钮文案高度相似
- `click` 目标是列表行、卡片等动态集合
- `input_binding` 只能猜，不能确定

### 11.3 不进入图谱主层

以下情况直接留在原始层：

- 无法稳定命名
- 无法稳定定位
- 仅在某次录制中偶发出现
- 缺乏业务意义

## 12. 动态集合元素的特殊处理

像：

- 列表行
- 表格操作列按钮
- 卡片项

不要按具体实例建 Action。

例如：

- 点击第 3 行资产
- 点击资产 A001 对应详情

都不应成为独立 Action。

应抽象成：

- `click-asset-row`
- `click-asset-detail-entry`

并把实例值留在运行上下文，而不是图谱 Action 本体。

## 13. 归并冲突处理

### 13.1 一页多个“查询”按钮

处理方式：

- 结合区域语义
- 结合 locator
- 结合业务上下文

必要时细化为：

- `click-main-search`
- `click-advanced-search`

### 13.2 同一输入框文案不稳定

处理方式：

- 优先看 label/placeholder/业务绑定
- 文案不稳定时，以 `input_binding` 为准

### 13.3 locator 稳定但文案变化

处理方式：

- 可继续归并
- 更新 `target_name`
- 保持 `action_key` 稳定

## 14. 推荐中间产物

在正式落库 `actions` 前，建议有一个中间候选层：

- `action_candidates`

可包含：

- `record_id`
- `page_key`
- `event_ids`
- `candidate_action_key`
- `candidate_target_name`
- `candidate_locator`
- `candidate_input_binding`
- `confidence`
- `review_status`

它的作用是：

- 隔离自动归并结果和正式图谱
- 支持人工确认
- 便于后续调优规则

## 15. 资产查询示例

原始录制事件：

1. 在登录页输入 `alice`
2. 在登录页输入 `******`
3. 点击“登录”
4. 在资产查询页输入 `A001`
5. 点击“查询”
6. 点击资产列表第 3 行

归并后的标准 Action：

- `input-username`
- `input-password`
- `click-login`
- `input-asset-code`
- `click-search`
- `click-asset-row`

注意：

- `alice` 不是 Action
- `A001` 不是 Action
- “第 3 行” 也不是 Action

这些都是运行时实例值，不应进入标准 Action 本体。

## 16. V1 一句话原则

**把“这次点了什么”清洗成“以后还能复用的标准动作”。**

## 17. 下一步

基于本规则，下一步最该继续细化的是：

1. 原始页面变化如何归并成标准 `Page`
2. 原始请求流如何筛选成标准 `Api`
3. Action 归并时 `confidence/evidence_type` 的打分规则
