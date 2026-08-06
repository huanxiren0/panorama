# 范围定义文档 — Panorama Test Platform (母需求)

> 创建时间：2026-07-16  
> 需求标识：panorama-test-platform  
> 来源：00_discover.md（已确认拆分为 3 子 feature）

---

## 1. 本期目标（母需求层面）

建立 **三层架构落地最小闭环**：
- 录制与归一化子系统产出标准业务资产
- 知识查询与分析子系统消费业务资产支撑版本对比与业务影响评估
- 自动化测试消费子系统消费业务资产生成 Robot Framework 用例

**不追求**：完整的 Chrome 插件生产就绪、全量归一化引擎自动化、Robot Framework 深度集成、多租户权限、变更通知系统。

---

## 2. 功能清单（母需求汇总）

| 领域 | 核心能力 | 归属子 feature |
|------|----------|----------------|
| 录制采集 | Chrome 插件：Axios 拦截、路由监听、data-trace-id 点击标记、录屏/截图 | recording-normalization |
| 录制工作台 | 业务挂载、实时流水、节点详情、录屏控制、结构化预览 | recording-normalization |
| 录制管理 | 实例列表、状态流转、流水修正、标注标准 Action、触发归一化 | recording-normalization |
| 归一化引擎 | 同类操作归并、action_key 命名建议、动作→API 触发推断、Page entry_rules 提取、Flow 自动生成 | recording-normalization |
| 业务资产 | Action/Page/Flow 目录、详情面板、跨业务引用图、引用计数 | recording-normalization (产出) / automation-consumption (消费) |
| 拓扑可视化 | 业务/版本选择、SVG 流程图、节点详情、主路径摘要 | knowledge-analysis |
| 版本 Diff | 基线 A/B 选择、双列对比、参数级 Diff、变更统计、报告导出 | knowledge-analysis |
| 业务影响评估 | 接口目录、影响面 KPI、风险等级、所属业务流、上下游依赖表 | knowledge-analysis |
| 血缘明细 | 血缘边 KPI、主链流程图、边列表筛选、边详情确认/标记变更 | knowledge-analysis |
| 录屏截图 | 实例选择、回放播放器、截图时间线、关联拓扑跳转、导出 | recording-normalization |
| 自动化生成 | 标准实体 → Robot Framework 用例映射、测试数据绑定、执行报告回写 | automation-consumption |

---

## 3. 不做清单（母需求层面）

| 项 | 说明 | 维持现状/坚决不碰的逻辑 |
|----|------|------------------------|
| Chrome 插件生产化打包/发布/自动更新 | 仅做原型验证，不做商店上架、签名、自动更新机制 | 现有手动加载开发者模式维持 |
| 非 Axios 客户端捕获 | fetch / XHR / WebSocket / gRPC | 现有 Axios 拦截器仅覆盖 Axios 场景，不做兼容层 |
| 归一化引擎全自动化 | 自动命名、自动合并、自动关系推断无人工审核 | 保留人工确认节点，不追求零人工 |
| 业务资产编辑/删除/版本管理 | 仅只读视图，创建/修改仅在录制管理中心归一化时产生 | 不做业务资产 CRUD API |
| 多环境数据隔离与合并 | staging/pre/prod 数据物理隔离、逻辑合并策略 | 单环境开发验证，不做环境维度 |
| 多租户/权限/RBAC | 用户体系、角色、项目级隔离 | 单用户/单团队模式，不做鉴权 |
| 变更通知/Webhook/IM 集成 | 订阅变更、钉钉/飞书/邮件推送 | 不做通知系统 |
| 录屏在线剪辑/转码/压缩 | 仅回放与导出原始文件 | 不做视频处理 |
| Robot Framework 执行引擎/调度/分布式运行 | 仅生成 .robot 文件，不运行 | 外部 CI/CD 负责执行 |
| 测试数据管理/参数化/数据工厂 | Action input_binding 仅定义结构，不做数据源对接 | 外部测数平台负责 |
| 断言模型/字段级校验规则 | V1 不做断言建模 | Robot Framework 用例自行编写断言 |

---

## 4. 优先级与版本边界

| 优先级 | 内容 | 交付形态 |
|--------|------|----------|
| **P0 (MVP)** | recording-normalization 完整链路：插件原型→工作台→管理中心→归一化审核→业务资产只读 | 可手工跑通 1 个业务全流程 |
| **P1** | knowledge-analysis：拓扑图、Diff 对比、业务影响评估、血缘明细 | 可对比 2 个版本、输出影响面报告 |
| **P2** | automation-consumption：Action/Page/Flow → Robot 关键字映射、用例生成、报告回写结构 | 可生成可跑通的 .robot 文件样例 |
| **Later** | 以上不做清单全部、性能优化、生产级部署、多环境、权限、通知 | 后续版本规划 |

---

## 5. 风险与取舍

| 风险 | 影响 | 应对/取舍 |
|------|------|-----------|
| 归一化准确率低 → 业务资产噪音大 → 下游分析失准 | P0 阻塞 | 设计「置信度+证据类型+人工确认」三重兜底，MVP 期接受人工审核成本 |
| Chrome 插件性能开销大 → 业务方拒绝接入 | P0 阻塞 | 采样率配置、噪声过滤前置、可选"仅接口"模式，文档明确标注性能基线 |
| 跨业务实体匹配策略未定 → 业务资产碎片化 | P1 影响复用率 | MVP 采用「同名精确匹配 + 别名表」，语义匹配留到 Phase 5 |
| 录屏存储体积不可控 | 运维成本 | 录屏默认关闭，按需开启；文件落本地/MinIO 可配，不纳入知识库主存储 |
| Robot Framework 映射规则变更频繁 | 自动化生成维护成本高 | 映射规则外置配置文件，版本化管理，不硬编码 |

---

## 6. 拆分决议

**已拆分为 3 个子 feature 并行推进（顺序依赖：recording-normalization 先行，后两者并行）：**

| child-id | 标题 | 目录 | 状态 |
|----------|------|------|------|
| recording-normalization | 录制与归一化 | recording-normalization/ | pending |
| knowledge-analysis | 知识查询与分析 | knowledge-analysis/ | pending |
| automation-consumption | 自动化测试消费 | automation-consumption/ | pending |

详见 `children.md`。

---

## 7. 共享体验约束（母需求层面统一）

详见 `children.md` 的 "Shared Experience Constraints" 章节。所有子 feature 必须遵守：
- 统一导航结构、术语、状态表达、全局入口
- CSS 设计令牌（`css/app.css`）、交互模型（`js/app.js`、`js/shell.js`）共享
- 跨 feature 跳转关系：业务资产详情 → 拓扑图、影响面 → 拓扑图、拓扑图 → 血缘/影响面/录屏

---

## 8. 并行协作方式

- **单仓库、单工作区、子目录隔离**
- 共享修改文件：`01_scope.md`、`children.md`、`review-cross-feature.md`（预留）
- 暂不引入 worktree：当前仅文档阶段，冲突概率低
- 推进策略：先完成 `recording-normalization` 到 `pm-spec` (defined)，再并行推进后两者

---

## 9. 门禁判断

母需求范围已收敛：**明确 MVP/P1/P2、明确不做清单、完成拆分决议、形成共享体验约束**。

> 当前问题：请从 `children.md` 中选择一个子 feature，继续执行对应的 `/pm-ia feature=panorama-test-platform#<child-id>`。