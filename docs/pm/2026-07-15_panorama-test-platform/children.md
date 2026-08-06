# Children Index — Panorama Test Platform

> 母需求：panorama-test-platform  
> 创建时间：2026-07-16  
> 拆分依据：00_discover.md 识别出 3 条相对独立主流程、4 类目标用户差异明显

---

## Child Feature List

| child-id | title | dir-name | goal | boundary | depends_on | experience_group | cross_review_required | cross_review_with | owner | editing_now | status | spawned_to |
|----------|-------|----------|------|----------|------------|------------------|----------------------|-------------------|-------|-------------|--------|------------|
| recording-normalization | 录制与归一化 | recording-normalization | Chrome 插件录制 → 工作台 → 管理中心 → 归一化引擎 → 业务资产，产出标准 Action/Page/Flow | 含录屏/截图、流水修正、归一化审核，**不含**版本对比、影响面、自动化生成 | [] | core-recording | true | ["knowledge-analysis", "automation-consumption"] | TBD | false | pending | |
| knowledge-analysis | 知识查询与分析 | knowledge-analysis | 拓扑图、版本 Diff、业务影响评估、血缘明细，支撑变更评审与回归决策 | 依赖业务资产数据，**不含**录制采集、归一化引擎、自动化生成 | ["recording-normalization"] | core-analysis | true | ["recording-normalization", "automation-consumption"] | TBD | true | in_progress | |
| automation-consumption | 自动化测试消费 | automation-consumption | 业务资产 → Robot Framework 用例生成 → 执行 → 报告回写，实现录制一次多处复用 | 依赖业务资产标准实体，**不含**录制、归一化、知识分析 | ["recording-normalization"] | core-automation | true | ["recording-normalization", "knowledge-analysis"] | TBD | false | pending | |

---

## Shared Experience Constraints (共享体验约束)

### 全局入口与返回规则
- 统一入口：`index.html`（工作台总览）为唯一登陆页
- 所有子 feature 页面左上角保留品牌 + 返回总览链接
- 面包屑导航：总览 > 导航分组 > 当前页面

### 导航层级
```
总览 (index.html)
├─ 录制分组
│   ├─ 业务录制工作台 (recording-workbench.html)  ← recording-normalization
│   ├─ 录制管理中心 (recording-manager.html)       ← recording-normalization
│   └─ 录屏与截图管理 (recording-media.html)       ← recording-normalization
├─ 知识库分组
│   ├─ 链路拓扑可视化 (topology.html)             ← knowledge-analysis
│   ├─ 版本 Diff 对比 (version-diff.html)         ← knowledge-analysis
│   ├─ 接口业务影响评估 (impact.html)               ← knowledge-analysis
│   └─ 数据血缘明细 (lineage.html)               ← knowledge-analysis
└─ 业务资产分组
    ├─ Action 目录 (entity-library.html#action)   ← automation-consumption / recording-normalization
    ├─ Page 目录 (entity-library.html#page)       ← automation-consumption / recording-normalization
    └─ Flow 目录 (entity-library.html#flow)       ← automation-consumption / recording-normalization
```

### 核心术语统一
| 英文术语 | 中文定义 | 使用约束 |
|----------|----------|----------|
| BizCode | 业务标识符 | 所有子 feature 统一字段名 `bizCode` |
| Version | 业务版本号 | 格式 `Vx.y.z` 或 `Vx.y.z-rc` |
| Baseline | 基线 | 仅 knowledge-analysis 使用，指被标记可信的录制实例 |
| Action | 标准动作 | recording-normalization 产出，automation-consumption 消费 |
| Page | 标准页面 | recording-normalization 产出，knowledge-analysis 引用 |
| Flow | 业务流 | recording-normalization 产出，automation-consumption 消费 |
| Normalization | 归一化 | 仅 recording-normalization 涉及引擎实现 |

### 关键状态表达方式
| 状态 | 视觉表达 | 适用场景 |
|------|----------|----------|
| baseline | `pill-ok` 绿色 | 录制实例、版本对比基线 |
| pending | `pill-warn` 黄色 | 待审实例、待确认归一化 |
| void | `pill-muted` 灰色 | 作废实例、剔除节点 |
| added | `pill-added` 绿色 | Diff 新增 |
| removed | `pill-removed` 红色 | Diff 删除 |
| changed | `pill-changed` 黄色 | Diff 变更 |
| high-risk | `pill-danger` 红色 | 影响面高风险 |
| medium-risk | `pill-warn` 黄色 | 影响面中风险 |
| low-risk | `pill-ok` 绿色 | 影响面低风险 |
| observe | `pill-info` 蓝色 | 影响面观察中 |

### 统一反馈原则
- Toast：右下角浮现，2.2s 自动消失，仅用于操作结果反馈
- 按钮 disabled 状态 + 可用/不可用逻辑联动
- 表格行、卡片、列表项点击后高亮，且高亮状态影响关联面板内容
- 空状态统一文案风格："尚未开始录制。挂载业务后点击「开始录制」。" 等引导文案

### 跨 Feature 跳转关系
```
业务资产详情 → 拓扑图 (在拓扑中打开)
业务影响评估 → 拓扑图 (在拓扑中打开)
拓扑图 → 血缘明细 (查看血缘)
拓扑图 → 业务影响评估 (影响面)
拓扑图 → 录屏与截图 (查看录屏)
录制管理中心 → 业务资产 (查看归一化结果)
录制管理中心 → 拓扑图 (在拓扑中打开)
录制工作台 → 管理中心 (结束并保存后跳转)
```

---

## Cross-Feature Review Plan (预留)

文件：`review-cross-feature.md`（母需求目录下，待首次横向 review 时创建）

用于沉淀：
- 业务资产字段定义与引用关系的一致性审查结论
- 导航/术语/状态表达的统一性核对记录
- 跨 feature 跳转链路的端到端验收用例
- 共享 CSS/JS 变更的影响评估与发布节奏