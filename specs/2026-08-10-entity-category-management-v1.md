# 实体分类管理设计 V1

日期：2026-08-10
关联文档：`specs/2026-08-02-panorama-platform-schema-simplified-v1.md`（简化表结构 V1）、`prototype/entity-library.html`（实体库原型）

## 1. 背景与目标

业务图谱包含 Flow（业务）/ Page（页面）/ Action（动作）/ Api（请求）四类标准实体。随实体数量增长，需要一套**按业务系统隔离的分类目录**，对实体进行多级树形组织，支持「某 Api 属于 XX 业务域的登录模块」这类归属语义。

目标：
- 多级树形分类目录，可自由嵌套
- 一个实体可挂接多个分类节点（跨模块复用实体，如登录接口被多个业务引用）
- 实体库左侧分类树导航，选中分类联动过滤实体列表
- 分类仅作为整理视图，**不参与**版本 / 发布单 / 图谱 / 影响面评估

## 2. 范围边界（V1 不做）

- 分类树不参与版本管理、不进入发布单流程（挂接变更实时生效）
- 分类不参与 `graph_edges` 图谱查询与业务影响评估
- 不新增独立「分类管理页」，管理操作内嵌实体库分类树

## 3. 表结构（新增 2 张表，不动现有模型）

### 3.1 `category_nodes` — 分类树节点

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
| `business_system_id` | BIGINT FK | → `business_systems.id`，按业务系统隔离 |
| `parent_id` | BIGINT | 自引用 → `category_nodes.id`；NULL = 根节点 |
| `name` | VARCHAR(128) | 节点名称 |
| `sort_order` | INT | 同级排序，拖拽调整用 |
| `deleted_at` | DATETIME | 软删除；删除含子节点时级联删除子节点及挂接关系 |
| `created_at` | DATETIME | |
| `updated_at` | DATETIME | |

索引：

- `KEY idx_cn_bs_parent (business_system_id, parent_id)` — 按业务系统 + 父节点查子树
- `KEY idx_cn_deleted (deleted_at)`

约束：

- `parent_id` 不能等于自身 `id`
- 同级下 `(parent_id, name)` 唯一（`business_system_id` 前缀内），防重名

> 删除语义：删除父节点时弹框确认「将同时删除 N 个子分类」，确认后**级联删除**该节点全部子孙节点，并清除其所有 `entity_category_links` 挂接行（实体本身不受影响，仅移除分类挂接）。

### 3.2 `entity_category_links` — 实体 ↔ 分类多对多挂接

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | |
| `business_system_id` | BIGINT FK | → `business_systems.id`，冗余加速查询 |
| `category_node_id` | BIGINT FK | → `category_nodes.id` |
| `entity_type` | VARCHAR(16) | `flow / page / action / api` |
| `entity_id` | BIGINT | 对应主表 id（与 `graph_edges` 同策略：不设 FK，避免跨表多态 FK） |
| `created_at` | DATETIME | |

索引 / 唯一键：

- `UNIQUE KEY uk_ecl (business_system_id, category_node_id, entity_type, entity_id)` — 同一实体在同一分类下不重复挂接
- `KEY idx_ecl_entity (business_system_id, entity_type, entity_id)` — 按实体反查其分类

> 查询规则：所有查询强制带 `WHERE business_system_id = :current_bs_id`。实体详情编辑分类为树形多选，保存后增删挂接行（先删后插或 diff 增量）。

## 4. 交互设计（实体库 `entity-library.html`）

### 4.1 分类树导航

- 实体库四 tab 区（业务 / 页面 / 动作 / 请求）**左侧新增独立窄栏**展示分类树
- 分类树顶部工具：`+ 新建根节点`；节点悬浮操作：`新建子节点 / 重命名 / 删除`
- 节点支持**拖拽**调整父级与同级顺序（`parent_id` + `sort_order`）
- 点击分类节点 → 四 tab 实体列表联动过滤：展示该分类**及全部子孙分类**下挂接的实体
- 选择「全部」/ 根级空选项 → 展示当前 tab 全部实体（分类过滤关闭）

### 4.2 实体详情分类编辑

- 实体详情抽屉/弹窗新增「分类」字段：树形多选下拉（可搜索）
- 保存后写入 `entity_category_links`，实时生效，不进发布单

### 4.3 删除确认

- 删除含子节点的分类：弹确认框 `确定删除分类「XX」？将同时删除 N 个子分类及全部挂接关系。`
- 确认后级联删除（见 §3.1 说明）

## 5. 查询示例

**给定分类节点 C，列出其下（含子孙）全部页面**：

```sql
SELECT DISTINCT e.*
FROM entity_category_links l
JOIN category_nodes c ON c.id = l.category_node_id
JOIN pages e ON e.id = l.entity_id AND e.deleted_at IS NULL
WHERE l.business_system_id = :bs
  AND l.entity_type = 'page'
  AND c.id IN (SELECT id FROM category_nodes WHERE deleted_at IS NULL)
  AND (l.category_node_id = :C
       OR l.category_node_id IN (SELECT id FROM category_nodes WHERE parent_id = :C ... 递归子孙))
```

> 实现说明：递归子集在 MySQL 8 用 `WITH RECURSIVE`，V1 阶段可在应用层按 `parent_id` 树遍历展开，数据量级下两者等价。

**给定实体 E，反查其全部分类**：

```sql
SELECT c.*
FROM entity_category_links l
JOIN category_nodes c ON c.id = l.category_node_id AND c.deleted_at IS NULL
WHERE l.business_system_id = :bs AND l.entity_type = :type AND l.entity_id = :E;
```

## 6. 落地文档清单

1. `specs/2026-08-02-panorama-platform-schema-simplified-v1.md` — 新增两表定义、表清单总览、索引
2. `prototype/entity-library.html` — 左侧分类树导航 + 实体详情分类编辑 + 删除级联确认
3. `docs/业务全景平台系统架构文档.md` — 模块 5 实体库章节更新 + 版本号 V1.22
