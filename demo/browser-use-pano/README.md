# PanoTestPlatform Browser-Use Demo

基于 [browser-use](https://github.com/browser-use/browser-use) 的浏览器 Agent 录制与回放 Demo，用于验证 PanoTestPlatform 中“自然语言任务 → 执行 → 记录 → 回放”的完整数据流。

## 功能

1. **任务解析与执行**：接收自然语言任务，驱动 browser-use Agent 完成网页操作。
2. **实时记录**：通过 Playwright 页面事件监听和自定义工具记录每一步操作、页面状态、网络请求与截图。
3. **本地存储**：将结构化数据（JSON/CSV）、非结构化数据（截图、HAR）持久化到 `recordings/{task_id}/`。
4. **回放与分析**：加载录制记录，生成 HTML 时间线报告，并支持基于 Playwright 的可交互重放。

## 安装

```bash
cd demo/browser-use-pano
python -m venv .venv
source .venv/bin/activate  # Windows: .venv\Scripts\activate
pip install -e .
playwright install chromium
```

## 配置

复制环境变量示例并填入你的 Anthropic API Key：

```bash
cp .env.example .env
```

编辑 `.env`：

```env
ANTHROPIC_API_KEY=sk-ant-...
ANTHROPIC_MODEL=claude-3-5-sonnet-20241022
BROWSER_HEADLESS=false
```

## 运行示例

录制一个基金查询流程：

```bash
python examples/run_fund_flow.py
```

运行结束后会输出：

```text
录制完成：{task_id}
报告：recordings/{task_id}/timeline.html
```

## 回放录制

```bash
python examples/replay_task.py --task-id {task_id}
```

## 项目结构

```
demo/browser-use-pano/
├── src/pano_agent/     # 核心模块
├── examples/           # 可运行示例
├── recordings/         # 运行时生成的录制数据
├── pyproject.toml
├── .env.example
└── README.md
```

## 与 PanoTestPlatform 架构的关系

- `recordings/{task_id}/steps.json` 等价于 Chrome 插件原始录制数据，但更结构化，包含 thought/action/screenshot/HAR。
- 后续可由 PanoTestPlatform 的归一化层清洗为标准的 `Flow / Page / Action / Api` 对象。
- 可交互重放验证记录动作的可执行性，与后续 Robot Framework 消费标准 Flow 的目标一致。

## 注意事项

- Demo 使用真实浏览器（默认非 headless），首次运行需下载 Chromium。
- 可交互重放依赖页面结构稳定，动态内容或列表顺序变化可能导致某些步骤重放失败，会被标记为“需人工确认”。
- 录制数据可能包含敏感信息，请勿将 `recordings/` 提交到仓库。
