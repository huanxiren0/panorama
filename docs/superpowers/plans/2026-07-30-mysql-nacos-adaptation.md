# Panorama 后端适配清单：MySQL + Nacos（替代 PostgreSQL + .env）

> 版本：V1.0-adapt
> 基于 `2026-07-29-panorama-implementation-roadmap.md` §2.1 / §2.7 / §2.8 改造
> 决策背景：放弃 PostgreSQL 与异步驱动，改用 **MySQL 8.0+（同步栈）** + **Nacos 配置中心**

---

## 0. 一句话改造原则

- **数据库**：PostgreSQL → **MySQL 8.0+**；ORM 由异步改为**同步**（顺带消除异步复杂度，见 §4）。
- **配置**：`.env` / `pydantic-settings` 保留做本地兜底，**生产关键配置改由 Nacos 下发**。
- **删除**：所有 PG 专属特性与异步相关依赖 / 方言 SQL。

---

## 1. 数据库选型与驱动替换

| 项 | 原方案 | 新方案 | 动作 |
|---|---|---|---|
| 数据库 | PostgreSQL 15+ | **MySQL 8.0+**（必须 8.0；5.7 无窗口函数 / 递归 CTE） | Docker 镜像改 `mysql:8.0` |
| 异步驱动 | asyncpg 0.29+ | **PyMySQL 1.1+**（同步） | 删除 asyncpg |
| ORM | SQLAlchemy 2.0 异步 | SQLAlchemy 2.0 **同步** | 引擎串改 `mysql+pymysql://` |
| 连接池 | asyncpg 内置 | SQLAlchemy `QueuePool`（默认 10） | 同步下即用默认 |
| 迁移 | Alembic（async env） | Alembic（sync env） | `env.py` 改同步引擎，去掉 `asyncio.run` |
| 测试容器 | testcontainers[postgres] | testcontainers[mysql] | 改依赖 |
| 异步文件 | aiofiles | 标准 `open()` / `shutil` | 删除 aiofiles（同步栈不需要） |

SQLAlchemy 连接串示例（同步）：

```python
SQLALCHEMY_DATABASE_URI = "mysql+pymysql://pano:***@mysql:3306/pano?charset=utf8mb4"
```

---

## 2. §2.7 数据库特性逐条适配（关键）

| 原 PG 特性 | MySQL 适配做法 | 注意 |
|---|---|---|
| **JSONB 字段**（`entry_rules` / `*_schema` / `locator_candidates` / `tags` 等） | 改用 `JSON` 类型（SQLAlchemy `JSON`）。索引用**生成列 + 二级索引**；包含判断用 `JSON_CONTAINS()` | 无 GIN / `@>`；大数组检索效率低于 JSONB，0-1 规模可接受 |
| **递归 CTE**（子流展开 / 影响面 / 变更传播） | `WITH RECURSIVE` MySQL 8.0 支持；**手写环检测**：用 `path` 列记录已访问节点，遇到重复即停（替代 PG 的 `CYCLE` 子句） | 递归深度仍限 ≤10 |
| **窗口函数**（`ROW_NUMBER` / `LAG`） | 同写法直接用 | 需 MySQL 8.0 |
| **STRING_AGG** | 改用 `GROUP_CONCAT` | **默认长度上限 1024 字节**，路径覆盖聚合可能截断 → 启动时设 `group_concat_max_len` 调大（如 1MB） |
| **UNION ALL** 多表合并 | 不变 | — |
| **事务 + 外键** | InnoDB 原生 | 表引擎必须 InnoDB |
| **字符集 / 排序** | 指定 `utf8mb4` / `utf8mb4_0900_ai_ci` | 中文 + 表情符正常；建库显式指定 |
| **标识符长度** | 64 字符上限 | 长约束名注意别超长（`flow_step_entities` 等长名安全） |

---

## 3. 配置管理改造：Nacos 接入

保留 `pydantic-settings` 作本地 / 开发兜底；生产由 Nacos 覆盖关键项。

### 3.1 接入方式

- **SDK**：`nacos-sdk-python`（接入前先确认其维护状态 / 版本兼容；若不稳，退路是用 Nacos OpenAPI 自封装 HTTP 拉取）。
- **启动流程**：应用启动先读 `.env` → 再连 Nacos 拉取 `dataId=pano-backend, group=DEFAULT_GROUP, namespace=<环境>` → 用 Nacos 值覆盖同名配置。
- **热更新**（可选，V1 可先不做）：对"功能开关 / 连接池大小"等注册监听，配置变更无需重启。

### 3.2 放入 Nacos 的关键配置项（建议）

| 配置项 | 说明 | 是否敏感 |
|---|---|---|
| `DB_URL` | MySQL 连接串 | ✅ 密钥，Nacos 需开鉴权 |
| `REDIS_URL` | V2 预留 | ✅ |
| `LLM_BASE_URL` / `LLM_API_KEY` | AI 录制（第 4 批） | ✅ |
| `FEATURE_AI_AGENT` | 功能开关 | ❌ |
| `CORS_ORIGINS` | 前端域名白名单 | ❌ |
| `LOG_LEVEL` | 日志级别 | ❌ |
| `UPLOAD_PATH` | 媒体文件目录 | ❌ |

> 构建期 / 非敏感配置（端口、环境名）继续走 `.env`，不必进 Nacos。

### 3.3 Nacos 自身安全（重要）

- **必须开启鉴权**，禁用默认 `nacos/nacos` 账号；用 `accessKey/secretKey` 或服务端 token。
- Nacos 端口（8848）仅内网可达，勿公网暴露。
- 敏感值（DB 密码、LLM Key）放 Nacos 且开鉴权；或仍走 Docker / K8s Secret，Nacos 只存非密配置。

### 3.4 Docker / DevOps 调整

- `docker-compose.yml`：PostgreSQL 服务 → `mysql:8.0` 服务（挂载数据卷 + 初始化 SQL + `group_concat_max_len` 参数）。
- 可选新增 `nacos` 服务（或连公司现有 Nacos）；生产建议连独立部署的 Nacos 而非容器。

---

## 4. 同步栈带来的变化（顺带消除异步难度）

为满足"不需要 PG 异步特性"，默认改为**同步** SQLAlchemy：

- 路由层可用普通 `def`（FastAPI 自动丢线程池），`Depends` 注入照旧。
- 删除 `async` / `await`、`asyncpg`、`aiofiles` 相关代码与依赖。
- **代价**：单机并发上限低于异步，但对 **V1 内部工具量级足够**；若未来要高并发，再换 `aiomysql` 异步（清单其余不变）。
- 验收更简单：测试用同步 pytest，不必 `pytest-asyncio`，`testcontainers[mysql]` 起真实 MySQL 即可。

---

## 5. requirements.txt 差异

**删除**：`asyncpg`、`aiofiles`、`testcontainers[postgres]`
**新增 / 替换**：`pymysql`、`testcontainers[mysql]`、`nacos-sdk-python`
**保留**：fastapi、uvicorn、sqlalchemy(2.0)、alembic、pydantic、pydantic-settings、python-multipart、httpx、pytest、ruff、mypy、pre-commit

---

## 6. 适配后验收清单

- [ ] `docker-compose up` 起 MySQL 8.0，后端可访问 `/docs`（生产再关）
- [ ] `alembic upgrade head` 在 MySQL 上建全表 + 外键 + InnoDB
- [ ] 递归 CTE 查询在含环数据上正确截断（`path` 防环生效）
- [ ] JSON 字段写入 / 读取 + `JSON_CONTAINS` 过滤正确
- [ ] `GROUP_CONCAT` 长路径未被截断（已调 `group_concat_max_len`）
- [ ] Nacos 拉取配置覆盖 `.env` 默认值成功
- [ ] Nacos 已开鉴权、端口不对外
- [ ] 同步接口 CRUD + 批量节点写入跑通

---

## 7. 残留风险提醒

- 🟡 Python 版 Nacos SDK 成熟度低于 Java 版，接入前先验证；不稳就退 OpenAPI 自封装。
- 🟡 MySQL `JSON` 比 `JSONB` 检索弱，若后期 `tags` / 定位符查询变重，需加生成列索引或回退部分字段到关系表。
- 🟢 同步栈牺牲部分并发，V1 内部工具可接受。
