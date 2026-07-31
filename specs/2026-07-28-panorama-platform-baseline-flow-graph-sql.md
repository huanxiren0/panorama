# 业务全景平台 — Flow 基线版本图谱 SQL 设计说明

> 基于：`2026-07-21-panorama-platform-schema-v1.2.md`  
> 主题：查询所有 Flow 基线版本的步骤节点，并生成可共享节点的关系图谱（节点 + 边）

---

## 1. 关系表是否支持快照？

**支持。**

三张关系表（`page_relations` / `action_relations` / `api_relations`）在 schema V1.3 中均设计了版本 ID 字段，引用版本表主键：

- `subject_version_id`：主体实体版本 ID，引用主体对应版本表主键（`page_relations`→`page_versions.id`、`action_relations`→`action_versions.id`、`api_relations`→`api_versions.id`）
- `object_version_id`：客体实体版本 ID，按 `object_entity_type` 多态引用对应版本表主键（`page`→`page_versions.id`、`action`→`action_versions.id`、`api`→`api_versions.id`）

设计目的：

1. **记录关系建立时的版本上下文**：关系是在某个具体版本观察/推导出来的，例如 `page_versions.id = 42`（对应 `page v1.0`）的 `hosts` 关系可能和 `page_versions.id = 55`（对应 `page v1.1`）不同。
2. **支持历史关系回放**：查询旧版 Flow 基线时，可以用关系表中对应版本 ID 的行还原当时的拓扑。
3. **当前关系过滤**：查询当前图谱时，只需 `subject_version_id = actions.current_version_id`（直接匹配版本表主键）。

例如：

```sql
-- 查询 action 当前版本触发了哪些 api
SELECT a.action_key, api.api_key
FROM action_relations ar
JOIN actions a ON a.id = ar.action_id
JOIN action_versions av ON av.id = a.current_version_id
JOIN apis api ON api.id = ar.object_entity_id
WHERE ar.relation_type = 'triggers'
  AND ar.object_entity_type = 'api'
  AND ar.subject_version_id = a.current_version_id;
```

### 1.1 关系快照的两种粒度（关键）

关系表不仅支持"关系本身的存在"，还支持**可回放的关系快照**，由两组字段 + 一种写入策略共同实现：

| 机制 | 字段 | 作用 |
|------|------|------|
| **实体版本快照** | `subject_version_id` + `object_version_id` | 记录关系建立时主体/客体各自对应的版本表主键 ID，通过 JOIN 版本表可还原版本号。同一实体不同版本可拥有不同关系拓扑（如 `page v1.0` 与 `page v1.1` 的 `hosts` 关系可能不同）。 |
| **Flow 版本来源快照** | `source_flow_version_id` | 记录该关系是由哪个 Flow 版本推导/标注出来的。**要还原某个 Flow 基线版本"当时的实体间关系拓扑"，只需 `WHERE source_flow_version_id = :baseline_version_id`**。这是把关系快照绑定到 Flow 版本的钥匙。 |
| **追加不删旧行** | `UNIQUE KEY uk_*_versioned (主体, subject_version_id, relation_type, object_entity_type, object_entity_id, source_flow_version_id)` | 不同 Flow 版本观测到同一关系各存一行，保留观测来源追溯。旧版本关系行不删除，保证任意历史 Flow 版本都能回放关系快照，用于回滚与审计。 |

> **校正（与早期 V2.x 设计差异）**：早期设计曾设想在 `flow_versions` 上增加 `relations` JSON 列来存一份关系快照，但 schema V1.3 **已不采用**该方案。最终用"关系表版本 ID 字段（`subject_version_id`/`object_version_id`）+ `source_flow_version_id`"实现可回放快照。
>
> 因此，**一个 Flow 版本的完整快照 = 三部分**：
> 1. `flow_versions`（版本元数据，不可变）；
> 2. `flow_step_entities`（该版本的步骤序列，按 `flow_version_id` 查询，见下文方案 A/B）；
> 3. 关系表中 `source_flow_version_id = 该版本 id` 的全部关系行（实体间关系快照，见下文方案 C）。

---

## 2. Flow 基线版本图谱的 SQL 设计思路

目标：把所有 Flow 的**基线版本**（`flows.baseline_version_id`）取出来，把它们的步骤节点统一成图，**相同实体（type + key + version）只出现一次**。

图谱由两类基本元素构成：

| 元素 | 说明 | 来源 |
|------|------|------|
| **节点（node）** | `action` / `page` / `api` / `flow` 实体 | `flow_step_entities` 中的 `entity_type` + `entity_key` + `entity_version` 去重 |
| **边（edge）** | 步骤流转关系 | 同一 Flow 版本内相邻 `step_order` 之间的连接 |

可选增强边：

- **包含边（contains）**：从 Flow 节点指向它的直接步骤实体（适合画分层图）。
- **下一步边（next）**：从步骤 `i` 指向步骤 `i+1`（适合画执行时序图）。

下面给出两种 SQL，分别对应两种视图需求：

- **方案 A：分层视图**（推荐，节点少、可读性好，composite flow 子流作为独立节点保留）。
- **方案 B：扁平视图**（把 composite flow 的子流递归展开成叶子节点序列，适合执行路径分析）。

---

## 3. 方案 A：分层 Flow 图谱（含 composite 子流节点）

### 3.1 SQL

```sql
WITH baseline_flows AS (
    -- 1. 取出所有设置了基线版本的 Flow，并关联到对应版本行
    SELECT
        f.id          AS flow_id,
        f.flow_key    AS flow_key,
        f.name        AS flow_name,
        f.biz_code,
        f.baseline_version_id,
        fv.version    AS baseline_version,
        fv.source_instance_id
    FROM flows f
    JOIN flow_versions fv ON fv.id = f.baseline_version_id
    WHERE f.baseline_version_id IS NOT NULL
),

baseline_steps AS (
    -- 2. 取出每个基线版本的所有步骤
    SELECT
        bf.flow_id,
        bf.flow_key,
        bf.flow_name,
        bf.baseline_version,
        fse.id            AS step_id,
        fse.step_order,
        fse.entity_type,        -- action / page / api / flow
        fse.entity_id,
        fse.entity_key,
        fse.entity_version,
        fse.source_node_id
    FROM baseline_flows bf
    JOIN flow_step_entities fse ON fse.flow_version_id = bf.baseline_version_id
),

entity_nodes AS (
    -- 3. 节点去重：同一 entity_type + entity_key + entity_version 只保留一行
    SELECT DISTINCT
        bs.entity_type,
        bs.entity_id,
        bs.entity_key,
        bs.entity_version,
        COALESCE(a.name, p.name, api.name, fl.name, bs.entity_key) AS node_name,
        COALESCE(a.biz_code, p.biz_code, api.biz_code, fl.biz_code) AS biz_code
    FROM baseline_steps bs
    LEFT JOIN actions a   ON bs.entity_type = 'action' AND a.id = bs.entity_id
    LEFT JOIN pages p   ON bs.entity_type = 'page'   AND p.id = bs.entity_id
    LEFT JOIN apis api  ON bs.entity_type = 'api'    AND api.id = bs.entity_id
    LEFT JOIN flows fl  ON bs.entity_type = 'flow'  AND fl.id = bs.entity_id
),

flow_nodes AS (
    -- 4. Flow 本身也是节点（便于画分层图）
    SELECT
        'flow'        AS entity_type,
        f.id          AS entity_id,
        f.flow_key    AS entity_key,
        fv.version    AS entity_version,
        f.name        AS node_name,
        f.biz_code
    FROM baseline_flows f
    JOIN flow_versions fv ON fv.id = f.baseline_version_id
),

nodes AS (
    -- 5. 合并所有节点
    SELECT * FROM flow_nodes
    UNION
    SELECT * FROM entity_nodes
),

contains_edges AS (
    -- 6. 包含边：Flow → 它的直接步骤实体
    SELECT
        bs.flow_key,
        bs.baseline_version,
        CONCAT('flow:', bs.flow_key, ':', bs.baseline_version) AS from_node_id,
        CONCAT(bs.entity_type, ':', bs.entity_key, ':', bs.entity_version) AS to_node_id,
        'contains' AS edge_type,
        bs.step_order AS sequence
    FROM baseline_steps bs
),

next_edges AS (
    -- 7. 下一步边：同一 Flow 版本内相邻 step 之间
    SELECT
        s1.flow_key,
        s1.baseline_version,
        CONCAT(s1.entity_type, ':', s1.entity_key, ':', s1.entity_version) AS from_node_id,
        CONCAT(s2.entity_type, ':', s2.entity_key, ':', s2.entity_version) AS to_node_id,
        'next' AS edge_type,
        s1.step_order AS sequence
    FROM baseline_steps s1
    JOIN baseline_steps s2
        ON s1.flow_id = s2.flow_id
       AND s1.step_order + 1 = s2.step_order
)

-- 8. 最终输出：节点 + 边，统一用 record_type 区分
SELECT
    'node'          AS record_type,
    n.entity_type,
    n.entity_id,
    n.entity_key,
    n.entity_version,
    n.node_name,
    n.biz_code,
    NULL            AS from_node_id,
    NULL            AS to_node_id,
    NULL            AS edge_type,
    NULL            AS sequence
FROM nodes n

UNION ALL

SELECT
    'edge'          AS record_type,
    NULL            AS entity_type,
    NULL            AS entity_id,
    NULL            AS entity_key,
    NULL            AS entity_version,
    NULL            AS node_name,
    NULL            AS biz_code,
    e.from_node_id,
    e.to_node_id,
    e.edge_type,
    e.sequence
FROM (
    SELECT * FROM contains_edges
    UNION ALL
    SELECT * FROM next_edges
) e

ORDER BY record_type, flow_key, sequence;
```

### 3.2 输出格式示例

| record_type | entity_type | entity_key | entity_version | node_name | from_node_id | to_node_id | edge_type | sequence |
|-------------|-------------|------------|----------------|-----------|--------------|------------|-----------|----------|
| node | action | click-login | V1.0 | 点击登录 | NULL | NULL | NULL | NULL |
| node | flow | composite-query | V1.0 | 查询组合流 | NULL | NULL | NULL | NULL |
| edge | NULL | NULL | NULL | NULL | flow:login-flow:V1.0 | action:click-login:V1.0 | contains | 1 |
| edge | NULL | NULL | NULL | NULL | action:click-login:V1.0 | action:input-username:V1.0 | next | 1 |

---

## 4. 方案 B：扁平化 Flow 图谱（递归展开 composite 子流）

当需要把 composite flow 的子流全部展开成叶子节点（action/page/api），再用连续边串起来时，使用递归 CTE。

### 4.1 SQL

```sql
WITH RECURSIVE expanded_steps AS (
    -- 1. 锚点：所有 Flow 基线版本的顶层步骤
    SELECT
        f.id          AS root_flow_id,
        f.flow_key    AS root_flow_key,
        fse.id        AS step_id,
        fse.step_order,
        fse.entity_type,
        fse.entity_id,
        fse.entity_key,
        fse.entity_version,
        fse.source_node_id,
        1             AS depth,
        CAST(CONCAT(f.id, ':', LPAD(fse.step_order, 8, '0')) AS CHAR(1024)) AS sort_path
    FROM flows f
    JOIN flow_versions fv ON fv.id = f.baseline_version_id
    JOIN flow_step_entities fse ON fse.flow_version_id = f.baseline_version_id
    WHERE f.baseline_version_id IS NOT NULL

    UNION ALL

    -- 2. 递归：当步骤是 flow 时，展开该子流的基线版本步骤
    SELECT
        es.root_flow_id,
        es.root_flow_key,
        child_fse.id        AS step_id,
        child_fse.step_order,
        child_fse.entity_type,
        child_fse.entity_id,
        child_fse.entity_key,
        child_fse.entity_version,
        child_fse.source_node_id,
        es.depth + 1        AS depth,
        CONCAT(es.sort_path, '.', child_f.id, ':', LPAD(child_fse.step_order, 8, '0')) AS sort_path
    FROM expanded_steps es
    JOIN flows child_f ON child_f.id = es.entity_id AND es.entity_type = 'flow'
    JOIN flow_versions child_fv ON child_fv.id = child_f.baseline_version_id
    JOIN flow_step_entities child_fse ON child_fse.flow_version_id = child_f.baseline_version_id
    WHERE es.depth < 10
      -- 简单环检测：避免同一条 root 路径里重复进入同一个 flow
      AND es.sort_path NOT LIKE CONCAT('%', child_f.id, ':%')
),

leaf_steps AS (
    -- 3. 递归结果中，entity_type != 'flow' 的就是叶子步骤
    SELECT
        root_flow_id,
        root_flow_key,
        step_id,
        step_order,
        entity_type,
        entity_id,
        entity_key,
        entity_version,
        source_node_id,
        depth,
        sort_path
    FROM expanded_steps
    WHERE entity_type != 'flow'
),

ranked_leaves AS (
    -- 4. 给每个 root flow 的叶子步骤按展开顺序编号，用于生成 next 边
    SELECT
        *,
        ROW_NUMBER() OVER (PARTITION BY root_flow_id ORDER BY sort_path) AS leaf_seq
    FROM leaf_steps
),

nodes AS (
    -- 5. 共享节点去重
    SELECT DISTINCT
        rl.entity_type,
        rl.entity_id,
        rl.entity_key,
        rl.entity_version,
        COALESCE(a.name, p.name, api.name, rl.entity_key) AS node_name,
        COALESCE(a.biz_code, p.biz_code, api.biz_code) AS biz_code
    FROM ranked_leaves rl
    LEFT JOIN actions a   ON rl.entity_type = 'action' AND a.id = rl.entity_id
    LEFT JOIN pages p     ON rl.entity_type = 'page'   AND p.id = rl.entity_id
    LEFT JOIN apis api    ON rl.entity_type = 'api'    AND api.id = rl.entity_id
),

next_edges AS (
    -- 6. 同一 root flow 内相邻叶子步骤之间生成 next 边
    SELECT
        l1.root_flow_key,
        CONCAT(l1.entity_type, ':', l1.entity_key, ':', l1.entity_version) AS from_node_id,
        CONCAT(l2.entity_type, ':', l2.entity_key, ':', l2.entity_version) AS to_node_id,
        'next' AS edge_type,
        l1.leaf_seq AS sequence
    FROM ranked_leaves l1
    JOIN ranked_leaves l2
        ON l1.root_flow_id = l2.root_flow_id
       AND l1.leaf_seq + 1 = l2.leaf_seq
)

SELECT
    'node' AS record_type,
    n.entity_type,
    n.entity_id,
    n.entity_key,
    n.entity_version,
    n.node_name,
    n.biz_code,
    NULL AS from_node_id,
    NULL AS to_node_id,
    NULL AS edge_type,
    NULL AS sequence
FROM nodes n

UNION ALL

SELECT
    'edge' AS record_type,
    NULL, NULL, NULL, NULL, NULL, NULL,
    e.from_node_id,
    e.to_node_id,
    e.edge_type,
    e.sequence
FROM next_edges e

ORDER BY record_type, root_flow_key, sequence;
```

### 4.2 输出格式示例

| record_type | entity_type | entity_key | entity_version | node_name | from_node_id | to_node_id | edge_type | sequence |
|-------------|-------------|------------|----------------|-----------|--------------|------------|-----------|----------|
| node | page | login-page | V1.0 | 登录页 | NULL | NULL | NULL | NULL |
| edge | NULL | NULL | NULL | NULL | page:login-page:V1.0 | action:click-login:V1.0 | next | 1 |
| edge | NULL | NULL | NULL | NULL | action:click-login:V1.0 | page:dashboard-page:V1.0 | next | 2 |

---

## 5. SQL 逐段详细说明

### 5.1 `baseline_flows`

- 从 `flows` 表过滤 `baseline_version_id IS NOT NULL` 的 Flow。
- 通过 `JOIN flow_versions` 拿到基线版本号 `version`，以及来源录制实例 `source_instance_id`。
- 这一步保证只分析“已确认用于执行/回归”的基线版本，而非草稿或当前版本。

### 5.2 `baseline_steps`

- 用 `baseline_version_id` 关联 `flow_step_entities`，取出该版本的所有步骤。
- 保留 `step_order`、`entity_type`、`entity_key`、`entity_version` 等核心字段。
- 注意：`entity_key` + `entity_version` 是业务上稳定识别一个实体的关键，但 `entity_id` 是数据库内主键，用于 JOIN 取名称等。

### 5.3 `entity_nodes` / `nodes`

- `SELECT DISTINCT` 按 `entity_type + entity_key + entity_version` 去重，确保同一个实体在多条 Flow 中只出现一次节点。
- 通过 `LEFT JOIN` 分别查 `actions` / `pages` / `apis` / `flows` 取 `name` 和 `biz_code`。
- 用 `COALESCE(..., entity_key)` 兜底，防止关联表一时没数据导致节点名缺失。
- 方案 A 中额外把 Flow 自身也加入节点表，生成 `flow:xxx` 的节点，便于分层展示。

### 5.4 节点 ID 设计

节点统一 ID 格式：

```text
<entity_type>:<entity_key>:<entity_version>
```

例如：`action:click-login:V1.0`。

这样无论这个实体出现在多少个 Flow 中，图谱库里都是同一个节点，满足“共用相同节点”的要求。

### 5.5 `contains_edges`

- 从 `baseline_steps` 直接生成：每个 Flow 的基线版本都向它包含的每个步骤实体连一条 `contains` 边。
- 边起点是 `flow:flow_key:baseline_version`，终点是步骤实体自身的节点 ID。
- 这种边适合在力导向图或分层图中展示 Flow 的层级结构。

### 5.6 `next_edges`

- `self-JOIN`：`baseline_steps s1 JOIN baseline_steps s2 ON s1.step_order + 1 = s2.step_order`。
- 只连接同一 Flow 的同一版本，即 `s1.flow_id = s2.flow_id`。
- 生成执行时序边：从步骤 `i` 指向步骤 `i+1`。
- 注意：这是“直接相邻”的边，不是跨 Flow 的边。如果两个 Flow 共享同一个 action 节点，那个 action 节点会自然成为两个 Flow 的公共节点。

### 5.7 方案 B 递归展开关键点

- `expanded_steps` 递归 CTE：
  - 锚点：所有 Flow 基线版本的顶层步骤。
  - 递归步：当某步骤 `entity_type = 'flow'` 时，通过 `JOIN flows` 找到该子 Flow，再 JOIN 其基线版本的 `flow_step_entities`，把子步骤带出来。
- `sort_path` 字段：
  - 用 `flow_id:step_order` 拼接，并用 `LPAD(..., 8, '0')` 对齐数字，确保字符串排序等价于数字层级排序。
  - 例如：`root:00000001.123:00000002` 表示 root flow 第 1 步进入子流 123 的第 2 步。
- 环检测：
  - `es.sort_path NOT LIKE CONCAT('%', child_f.id, ':%')`：避免同一条 root 路径里重复进入同一个 flow。
  - `depth < 10`：兜底，防止异常递归过深。
- `leaf_steps`：只保留 `entity_type != 'flow'` 的叶子节点，用于生成扁平执行路径。
- `ROW_NUMBER()`：按 `sort_path` 给每个 root flow 的叶子步骤编号，相邻编号之间生成 `next` 边。

---

## 6. 如何消费这张结果用于图谱绘制

### 6.1 数据拆分

把查询结果按 `record_type` 拆成两行数据集：

- `record_type = 'node'`：节点表，包含 `entity_type / entity_key / entity_version / node_name / biz_code`。
- `record_type = 'edge'`：边表，包含 `from_node_id / to_node_id / edge_type / flow_key / sequence`。

### 6.2 推荐图库映射

| 图库 | 节点字段 | 边字段 |
|------|----------|--------|
| G6 / AntV | `id = entity_type:entity_key:entity_version`，`label = node_name`，`type = entity_type`（可映射不同颜色） | `source = from_node_id`，`target = to_node_id`，`label = edge_type` |
| Cytoscape.js | `data.id` | `data.source / data.target` |
| Neo4j 导入 | `MERGE (n:Action {key:..., version:...})` | `MERGE (a)-[:NEXT]->(b)` |
| D3 / force-graph | 同上 | 同上 |

### 6.3 可视化建议

- **节点颜色**：按 `entity_type` 分色（action=蓝、page=绿、api=橙、flow=紫）。
- **边样式**：`contains` 边用虚线或浅灰，`next` 边用实线箭头。
- **公共节点**：因为多个 Flow 会指向同一个 `action:click-login:V1.0` 节点，力导向图会自动把它拉向多个 Flow 之间，清晰体现复用。
- **复合流**：方案 A 保留子流节点，适合看“这个 composite flow 由哪些子流和原子动作组成”；方案 B 适合看“真正执行时的动作序列”。

---

## 7. 注意事项与边界

1. **基线版本必须存在**：`WHERE f.baseline_version_id IS NOT NULL` 过滤没有基线的 Flow。
2. **子流基线版本**：方案 B 假设被引用的子 Flow 也有 `baseline_version_id`。如果子流没有基线，则 `JOIN flow_versions` 会失败，子流步骤不会展开。
3. **同一实体多版本**：如果 `click-login` 有 `V1.0` 和 `V1.1`，它们会被当作**两个不同节点**（因为节点 ID 包含版本号）。这符合 schema V1.2 的版本中心设计，也避免版本变更污染旧基线 Flow 的拓扑。
4. **环检测**：方案 B 在 SQL 里做了简单环检测，但生产环境建议在保存 Flow 版本时就完成环检测，SQL 仅作为兜底。
5. **性能**：
   - 方案 A 是简单 JOIN，性能取决于 Flow 和步骤数量。
   - 方案 B 用递归 CTE，如果存在大量嵌套 composite flow，建议加索引 `flow_step_entities(flow_version_id, step_order)` 和 `flows(baseline_version_id)`。
6. **与关系表（page_relations / action_relations / api_relations）的区别**：
   - 本 SQL 画的是 **Flow 步骤级别的执行图**（基于 `flow_step_entities`）。
   - 关系表画的是 **实体间语义关联图**（page hosts action、action triggers api 等）。
   - 两者可以叠加：把本 SQL 生成的 `next` 边与关系表生成的 `hosts` / `triggers` 边合并，得到更完整的业务图谱。

---

## 8. 附录：单独查询“基线版本步骤序列”的最小 SQL

如果你只想看某个 Flow 的基线步骤序列，不需要画全图谱，可用：

```sql
SELECT
    f.flow_key,
    fv.version AS baseline_version,
    fse.step_order,
    fse.entity_type,
    fse.entity_key,
    fse.entity_version,
    fse.source_node_id
FROM flows f
JOIN flow_versions fv ON fv.id = f.baseline_version_id
JOIN flow_step_entities fse ON fse.flow_version_id = f.baseline_version_id
WHERE f.flow_key = 'your-flow-key'
ORDER BY fse.step_order;
```

---

## 9. 方案 C：叠加关系表快照边（实体间语义关系，呼应"关系快照"）

方案 A/B 画的是 **Flow 步骤执行图**（基于 `flow_step_entities` 的 `contains` / `next` 边）。若想把 §1.1 提到的**关系快照**也画进同一张图，让图谱同时呈现 `hosts` / `triggers` / `enters_page` / `initiates` / `api_redirect` 这类实体间语义关系，用下面这段 SQL：它取所有 Flow 基线版本推导出来的关系行（`source_flow_version_id IN (基线版本 id)`），把主体/客体都映射成与方案 A/B **完全相同的节点 ID 格式**（`type:key:version`），因此这些边会自动挂接到同一批共享节点上。

### 9.1 SQL

```sql
WITH baseline_version_ids AS (
    -- 1. 所有 Flow 基线版本 id（关系快照边复用此集合）
    SELECT baseline_version_id AS flow_version_id
    FROM flows
    WHERE baseline_version_id IS NOT NULL
),

relation_snapshot_edges AS (
    -- 2. page 主体：hosts(action) / initiates(api)
    SELECT
        CONCAT('page:', p.page_key, ':', pv.version) AS from_node_id,
        CONCAT(pr.object_entity_type, ':',
               CASE pr.object_entity_type
                   WHEN 'action' THEN a.action_key
                   WHEN 'page'   THEN p2.page_key
                   WHEN 'api'    THEN api.api_key
               END, ':',
               CASE pr.object_entity_type
                   WHEN 'action' THEN av.version
                   WHEN 'page'   THEN pv2.version
                   WHEN 'api'    THEN apiv.version
               END) AS to_node_id,
        pr.relation_type     AS edge_type,
        'relation_snapshot'  AS edge_source,
        pr.source_flow_version_id
    FROM page_relations pr
    JOIN pages p ON p.id = pr.page_id
    JOIN page_versions pv ON pv.id = pr.subject_version_id
    LEFT JOIN actions a  ON pr.object_entity_type = 'action' AND a.id  = pr.object_entity_id
    LEFT JOIN action_versions av ON av.id = pr.object_version_id AND pr.object_entity_type = 'action'
    LEFT JOIN pages   p2 ON pr.object_entity_type = 'page'   AND p2.id = pr.object_entity_id
    LEFT JOIN page_versions pv2 ON pv2.id = pr.object_version_id AND pr.object_entity_type = 'page'
    LEFT JOIN apis    api ON pr.object_entity_type = 'api'    AND api.id = pr.object_entity_id
    LEFT JOIN api_versions apiv ON apiv.id = pr.object_version_id AND pr.object_entity_type = 'api'
    WHERE pr.source_flow_version_id IN (SELECT flow_version_id FROM baseline_version_ids)

    UNION ALL

    -- 3. action 主体：enters_page(page) / triggers(api)
    SELECT
        CONCAT('action:', act.action_key, ':', av_sub.version),
        CONCAT(ar.object_entity_type, ':',
               CASE ar.object_entity_type
                   WHEN 'action' THEN a2.action_key
                   WHEN 'page'   THEN p.page_key
                   WHEN 'api'    THEN api.api_key
               END, ':',
               CASE ar.object_entity_type
                   WHEN 'action' THEN av2.version
                   WHEN 'page'   THEN pv.version
                   WHEN 'api'    THEN apiv.version
               END),
        ar.relation_type,
        'relation_snapshot',
        ar.source_flow_version_id
    FROM action_relations ar
    JOIN actions act ON act.id = ar.action_id
    JOIN action_versions av_sub ON av_sub.id = ar.subject_version_id
    LEFT JOIN actions a2  ON ar.object_entity_type = 'action' AND a2.id  = ar.object_entity_id
    LEFT JOIN action_versions av2 ON av2.id = ar.object_version_id AND ar.object_entity_type = 'action'
    LEFT JOIN pages   p   ON ar.object_entity_type = 'page'   AND p.id  = ar.object_entity_id
    LEFT JOIN page_versions pv ON pv.id = ar.object_version_id AND ar.object_entity_type = 'page'
    LEFT JOIN apis    api ON ar.object_entity_type = 'api'    AND api.id = ar.object_entity_id
    LEFT JOIN api_versions apiv ON apiv.id = ar.object_version_id AND ar.object_entity_type = 'api'
    WHERE ar.source_flow_version_id IN (SELECT flow_version_id FROM baseline_version_ids)

    UNION ALL

    -- 4. api 主体：api_redirect(page)
    SELECT
        CONCAT('api:', api0.api_key, ':', apiv_sub.version),
        CONCAT(apr.object_entity_type, ':',
               CASE apr.object_entity_type
                   WHEN 'page' THEN p.page_key
               END, ':',
               CASE apr.object_entity_type
                   WHEN 'page' THEN pv.version
               END),
        apr.relation_type,
        'relation_snapshot',
        apr.source_flow_version_id
    FROM api_relations apr
    JOIN apis api0 ON api0.id = apr.api_id
    JOIN api_versions apiv_sub ON apiv_sub.id = apr.subject_version_id
    LEFT JOIN pages p ON apr.object_entity_type = 'page' AND p.id = apr.object_entity_id
    LEFT JOIN page_versions pv ON pv.id = apr.object_version_id AND apr.object_entity_type = 'page'
    WHERE apr.source_flow_version_id IN (SELECT flow_version_id FROM baseline_version_ids)
)

-- 5. 输出关系快照边（与方案 A/B 的节点共用同一 ID 体系）
SELECT
    'edge'              AS record_type,
    from_node_id,
    to_node_id,
    edge_type,
    edge_source,
    source_flow_version_id
FROM relation_snapshot_edges
ORDER BY source_flow_version_id, edge_type;
```

### 9.2 说明

- **与方案 A/B 的衔接**：方案 A/B 产出的节点 ID 形如 `action:click-login:V1.0`；本段 SQL 的 `from_node_id` / `to_node_id` 用同样的 `type:key:version` 格式生成。把方案 A/B 的节点结果 + 本段的边结果喂给同一个图库，关系快照边会自动连到已存在的共享节点上，无需额外对齐。
- **只取基线版本的关系**：`WHERE source_flow_version_id IN (SELECT ... baseline_version_id ...)` 确保只还原"被设为基线的 Flow 版本"当时推导出的关系，避免把草稿/未采用版本的关系混入图谱。
- **节点可能悬空**：关系边引用的实体（如某 `page` 只是 `hosts` 动作的容器、自身不是任何 Flow 的步骤）可能在方案 A/B 的节点集里不存在，导致该边的一端悬空。若要图谱完全连通，可把本段 SQL 的 `from_node_id`/`to_node_id` 解析出的 `type/key/version` 也并入方案 A/B 的 `nodes` 集合（用 `UNION` + 一次实体主表反查补 `name`）。
- **版本绑定**：因为 `subject_version_id` / `object_version_id` 一并写入边（通过 JOIN 版本表得到版本号字符串），跨版本复用同一实体（如 `click-login` 的 `V1.0` 与 `V1.1`）在关系快照里是**两条不同边**，不会污染历史基线 Flow 的拓扑。

### 9.3 端到端：把"步骤图 + 关系快照"合并为一张完整图谱

把方案 A 的节点/边结果、方案 B（按需）、方案 C 的关系快照边结果在三处 `UNION ALL` 后统一输出即可：节点来自方案 A 的 `nodes` CTE，边来自方案 A 的 `contains_edges` + `next_edges` + 方案 C 的 `relation_snapshot_edges`。三者节点 ID 同构，图谱天然共用相同节点。


