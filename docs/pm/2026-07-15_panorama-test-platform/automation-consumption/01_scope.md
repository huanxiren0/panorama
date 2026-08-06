# 范围定义文档 — 自动化测试消费

> 创建时间：2026-07-16  
> 需求标识：panorama-test-platform#automation-consumption  
> 父需求：panorama-test-platform  
> 依赖：recording-normalization（需标准业务资产 Action/Page/Flow）

---

## 1. 本期目标

将业务资产中的标准实体映射为 **Robot Framework 可执行资源**，实现"录制一次、生成 UI/API 自动化用例、多处复用"。

**MVP 验收标准**：
- 选中 1 个 Composite Flow，点击生成 → 产出可直接 `robot` 运行的 `.robot` 文件集
- 包含：Settings/Variables/Test Cases/Keywords 四段，Keyword 复用标准 Action
- UI 关键字含定位器策略(data-trace-id > CSS > XPath)、输入绑定占位符
- API 关键字含 method/path/headers/params/body 模板、断言占位符
- 生成报告包含：用例数、关键字复用率、未覆盖 Action 列表

---

## 2. 功能清单

### 2.1 业务资产消费入口 (`entity-library.html` 复用)

| 区域 | 关键交互 | MVP 范围 |
|------|----------|----------|
| 标签页切换 | Action/Page/Flow 三目录复用现有业务资产 | ✅ 只读视图 |
| Flow 目录行动作 | 新增"生成 Robot 用例"按钮（仅 Composite Flow 可见） | ✅ |
| 生成配置抽屉 | 目标语言、输出目录、命名前缀、数据源模式、覆盖策略 | ✅ 基础字段 |
| 生成进度/结果 | Toast 进度 → 完成后抽屉展示文件树、下载 ZIP、复制路径 | ✅ |

### 2.2 映射规则引擎（核心）

| 映射对象 | 源实体字段 | 目标 Robot 产物 | MVP 规则 |
|----------|------------|-----------------|----------|
| **标准 Action → UI Keyword** | `actionKey`、`actionType`、`locatorStrategy`、`locatorValue`、`pageId`、`inputBinding` | `Resource` 文件中的 Keyword，名 `Action_${actionKey}` | 1. Keyword 名 = `Action_${actionKey}`<br>2. 步骤：`Click Element` / `Input Text` / `Select From List By Value`<br>3. 定位器：按策略生成 `${locatorValue}`<br>4. 输入值：`${${inputBinding}}` 变量引用<br>5. 文档含 `pageId`、`sourceInstances` |
| **标准 Page → 导航 Keyword** | `pageId`、`name`、`routePattern`、`entryRules` | Keyword `Navigate_To_${pageName}` | 1. 解析 `entryRules` 生成打开 URL/前置操作序列<br>2. 含 `Wait For Element Visible` 页面就绪校验 |
| **Atomic Flow → Test Case** | `flowId`、`name`、`steps[]`（引用 Action/Page/AtomicFlow） | Test Case `${flowName}` | 1. 按 `stepOrder` 展开调用对应 Keyword<br>2. Page 步骤调用导航 Keyword<br>3. Action 步骤调用 UI Keyword<br>4. 子 Atomic Flow 递归展开或调用同名 Test Case |
| **Composite Flow → Test Suite** | `flowId`、`name`、`steps[]`（引用 AtomicFlow） | `.robot` Suite 文件 | 1. Suite 名 = `${flowName}_Suite`<br>2. 包含 Settings(Library/Resource)、Variables(数据绑定)、Test Cases(各 AtomicFlow) |
| **标准 Api → API Keyword** | `apiId`、`method`、`pathPattern`、`requestTemplate`、`responseTemplate` | Keyword `API_${apiKey}` | 1. `Create Session` + `Request` 封装<br>2. 参数化：path/query/header/body 变量引用<br>3. 断言占位：`Should Be Equal As Strings  ${resp.status}  200` |

### 2.3 测试数据绑定（占位）

| 能力 | MVP 范围 |
|------|----------|
| 输入变量定义 | `Variables` 区生成 `${username}=  testuser` 等样例值，**注释标注需外部注入** |
| 数据源接口 | 预留 `DataDriver` 标签页，不实现具体连接器 | ❌ 仅占位 |
| 参数化策略 | 每 Action `inputBinding` 映射到变量名，同名变量跨步骤复用 | ✅ |

### 2.4 执行报告回写结构（占位）

| 字段 | 说明 | MVP |
|------|------|-----|
| `executionId` | 关联 Robot 执行批次 | ❌ 仅定义 JSON Schema |
| `flowId` | 被执行的 Flow | ❌ |
| `actionKey` / `apiId` | 执行的叶子节点 | ❌ |
| `status` | PASS/FAIL/SKIP | ❌ |
| `duration` | 耗时 ms | ❌ |
| `errorMessage` | 失败信息 | ❌ |
| `reportUrl` | 外部报告链接 | ❌ |

> **MVP 不实现回写**，仅在设计文档定义 Schema，供后续 Phase 6 对接。

---

## 3. 不做清单

| 项 | 说明 | 维持现状 |
|----|------|----------|
| Robot Framework 运行时/调度/分布式执行 | 仅生成 `.robot` 文件，不运行 | 外部 CI/CD 负责 |
| 测试数据管理平台/数据工厂 | `inputBinding` 仅定义结构，不做数据源对接 | 外部测数平台 |
| 断言模型/字段级校验规则自动生成 | V1 不做断言建模，仅生成断言占位符 | 用例编写者手工补全 |
| 关键字库版本管理/发布 | 生成本地 Resource 文件，不做中心化发布 | 文件级复制 |
| 并行执行/标签过滤/重试机制 | Robot 原生能力，不在生成层干预 | Robot 原生 |
| UI 关键字智能等待/重试/截图 | 仅基础 `Wait For Element Visible`，不做智能策略 | 基础关键字 |
| 多语言/多框架生成 | 仅 Robot Framework Python | 单框架 |

---

## 4. 优先级

| 优先级 | 内容 | 交付物 |
|--------|------|--------|
| P0 | Action→UI Keyword、Page→Nav Keyword、AtomicFlow→TestCase、CompositeFlow→Suite、Api→API Keyword 映射器 | 核心生成器可跑通 1 个完整业务流 |
| P1 | 生成配置抽屉、ZIP 打包下载、生成报告(复用率/未覆盖列表)、变量命名规范化 | 生产可用体验 |
| P2 | 数据绑定接口定义、执行回写 Schema、关键字库版本号注入、模板外置化 | 完整工程化 |

---

## 5. 版本边界

**MVP（v0.1）**：映射引擎核心 + CLI/页面入口 + 单文件/目录输出 + Mock 数据验证

**P1 版本**：配置化模板、变量命名规约、批量生成、生成质量报告

**Later**：数据驱动接入、执行回写、关键字中心化、多框架支持

---

## 6. 风险与取舍

| 风险 | 影响 | 应对 |
|------|------|------|
| 映射规则变更频繁 → 生成代码频繁失效 | 维护成本高 | 模板外置配置文件（YAML/JSON），版本化管理，不硬编码 |
| 业务资产定位器在目标环境失效 | 用例跑不通 | 定位器策略优先级可配、生成时附带多备选定位器注释 |
| 复杂 Flow 递归展开层级过深 → 关键字调用栈溢出 | 执行报错 | 设定最大展开深度（默认 5），超深度改为调用子 Test Case |
| API 接口模板与实际契约不符 | API 用例失败 | 引入 OpenAPI/Swagger 导入校验，生成前对比 pathPattern |

---

## 7. 共享体验约束（继承母需求）

- 复用 `entity-library.html` 作为入口，**不新增页面**
- 复用 `css/app.css`、`js/shell.js`、`js/app.js`
- 术语：Action/Page/Flow/Api 严格沿用业务资产定义
- 状态表达：生成中/成功/失败 复用 Pill 系统（`pill-info`/`pill-ok`/`pill-danger`）

---

## 8. 依赖与协作

- **上游依赖**：`recording-normalization` — 业务资产 Action/Page/Flow/Api 完整字段、引用关系、引用计数
- **跨 feature 评审点**：
  1. Action `locatorStrategy/locatorValue/inputBinding` 字段完整性 — 与 recording-normalization 对齐
  2. Page `entryRules` 结构化程度 — 需支持导航 Keyword 自动生成
  3. Flow `steps[]` 引用类型枚举 — 确保递归展开逻辑覆盖全类型
  4. Api `requestTemplate/responseTemplate` 变量占位符规范 — 需与血缘明细参数名一致

---

## 9. 门禁判断

范围已收敛：**明确 P0/P1/P2、明确不做清单、明确上游依赖、复用业务资产入口**。

> 当前问题：是否继续执行 `/pm-ia feature=panorama-test-platform#automation-consumption` 进入信息架构阶段？

请直接回答：是 / 否