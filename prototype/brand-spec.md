# Panorama 业务全景知识库平台 · 主题 Spec

## 设计方向

**Tech / Utility** — 以 Datadog、GitHub、Linear 为代表的开发者工具美学：深色底、高信息密度、清晰的层级关系、克制的色彩使用。

---

## 色彩系统 (OKLCh)

### 核心色板

| Token | Hex | 用途 |
|-------|-----|------|
| `--bg` | `#0c0f14` | 页面背景，非纯黑以避免振动 |
| `--surface` | `#141920` | 卡片、侧边栏、顶栏背景 |
| `--surface-2` | `#1a2028` | 表头、悬浮态、次级表面 |
| `--surface-3` | `#222a34` | 已完成标签、禁用态 |
| `--fg` | `#e8ecf1` | 主文字，非纯白以降低刺眼 |
| `--fg-2` | `#a0aab8` | 次级文字、描述文本 |
| `--muted` | `#5c6a7a` | 辅助文字、时间戳、标签 |
| `--border` | `rgba(255,255,255,0.06)` | 默认分割线 |
| `--border-2` | `rgba(255,255,255,0.10)` | 强调分割线、悬浮边框 |

### 语义色

| Token | Hex | 用途 |
|-------|-----|------|
| `--accent` | `#2dd4a8` | 主强调色（青绿），用于活跃导航、CTA、进度指示 |
| `--accent-dim` | `rgba(45,212,168,0.12)` | 强调色背景（标签、hover） |
| `--accent-2` | `#38bdf8` | 辅助强调色（天蓝），用于 Page 类型、链接 |
| `--accent-2-dim` | `rgba(56,189,248,0.10)` | 辅助强调色背景 |
| `--success` | `#22c55e` | 成功/运行中/正向指标 |
| `--success-dim` | `rgba(34,197,94,0.12)` | 成功标签背景 |
| `--warn` | `#f59e0b` | 警告/待处理/Api 类型 |
| `--warn-dim` | `rgba(245,158,11,0.12)` | 警告标签背景 |
| `--danger` | `#ef4444` | 错误/危险/影响面 |
| `--danger-dim` | `rgba(239,68,68,0.12)` | 危险标签背景 |

### 色彩使用规则

- **每屏最多 2 处 `--accent` 使用**：典型组合为一个导航高亮 + 一个 CTA，或一个标签 + 一个图标
- 语义色（success/warn/danger）仅用于状态指示，不作为装饰
- 文字颜色层级：`--fg`（主标题/数值）→ `--fg-2`（正文/描述）→ `--muted`（辅助/时间戳）
- 暗色主题下避免纯黑 `#000` 和纯白 `#fff`

---

## 字体系统

### 字体栈

| 角色 | 字体栈 |
|------|--------|
| Display / 标题 | `"Inter", "SF Pro Display", -apple-system, BlinkMacSystemFont, sans-serif` |
| Body / 正文 | `"Inter", "SF Pro Text", -apple-system, BlinkMacSystemFont, sans-serif` |
| Mono / 代码 | `"JetBrains Mono", "Fira Code", "SF Mono", monospace` |

### 字号阶梯 (1.25x 比例)

| 角色 | 字号 | 行高 | 字重 | 字距 |
|------|------|------|------|------|
| Display | 48-72px | 1.0-1.2 | 700 | -0.02em ~ -0.03em |
| H1 | 32-48px | 1.0-1.2 | 600 | -0.01em ~ -0.02em |
| H2 | 24-32px | 1.2-1.3 | 600 | -0.01em |
| H3 | 20-24px | 1.3 | 600 | 0 |
| Body | 15px | 1.55 | 400 | 0 |
| Small | 13px | 1.5 | 500 | 0.01em |
| Caption | 11px | 1.5 | 600 | 0.02em ~ 0.04em |

### 字重系统 (三级)

| 角色 | 字重 | 用途 |
|------|------|------|
| Read | 400 | 正文、描述文本 |
| Emphasize | 500-600 | UI 标签、导航、按钮、表头 |
| Announce | 600-700 | 标题、KPI 数值、关键数据 |

- 700 仅用于 KPI 大数值和品牌 logo
- 一般不使用 300 或更轻的字重

---

## 圆角系统

| Token | 值 | 用途 |
|-------|-----|------|
| `--r-sm` | 6px | 按钮、标签、小卡片、输入框 |
| `--r-md` | 10px | 卡片、表格容器、模态框 |
| `--r-lg` | 14px | 大面板、侧边栏（较少使用） |

---

## 阴影系统

| Token | 值 | 用途 |
|-------|-----|------|
| `--shadow-sm` | `0 1px 2px rgba(0,0,0,0.3)` | 微弱抬升（hover 态） |
| `--shadow-md` | `0 4px 12px rgba(0,0,0,0.4)` | 卡片悬浮、下拉菜单 |
| `--shadow-lg` | `0 8px 24px rgba(0,0,0,0.5)` | 模态框、弹出层 |

---

## 间距系统

| 场景 | 值 |
|------|-----|
| 页面内容区 padding | 28px |
| 卡片内 padding | 18-20px |
| 卡片间距 | 14-16px |
| 表格单元格 padding | 10px 16px |
| 导航项 padding | 7px 10px |
| 顶栏高度 | 52px |
| 侧边栏宽度 | 240px |

---

## 布局规则

### 网格

- KPI 行：4 列等分 `grid-template-columns: repeat(4, 1fr)`
- 模块网格：3 列等分 `grid-template-columns: repeat(3, 1fr)`
- 双栏布局：主内容 1fr + 侧栏 380px

### 响应式断点

| 断点 | 调整 |
|------|------|
| ≤1200px | 双栏变单栏，模块网格 3→2 列 |
| ≤900px | KPI 4→2 列，模块 2→1 列，隐藏侧边栏 |

---

## 组件规范

### KPI 卡片

- 背景 `--surface`，边框 `--border`
- 图标容器 36×36px，圆角 `--r-sm`，使用语义色 dim 背景
- 数值 28px / 700 / `--fg`，字体等宽 `tabular-nums`
- 标签 12px / `--muted`
- 变化指示 11px / `--success`（正向）或 `--danger`（负向）

### 模块卡片

- 背景 `--surface`，边框 `--border`，圆角 `--r-md`
- Hover 态：边框变 `--accent`，微弱上移 1px + 阴影
- 图标 34×34px，使用对应语义色 dim 背景
- 标签（badge）10px，圆角 20px，使用 tag 样式

### 表格

- 表头：11px / 600 / `--muted`，大写，字距 0.04em，背景 `--surface-2`
- 行悬浮：背景 `--surface-2`
- 分割线：`--border`

### 状态标签 (Tag)

- 内联 flex，2px 8px padding，20px 圆角
- AI 标签：`--accent-dim` 背景 + `--accent` 文字
- 手动标签：`--accent-2-dim` 背景 + `--accent-2` 文字
- 运行中：`--success-dim` + `--success`
- 已完成：`--surface-3` + `--fg-2`
- 待处理：`--warn-dim` + `--warn`

### 导航项

- 13px / 500 / `--fg-2`
- Hover：背景 `--surface-2`，文字 `--fg`
- Active：背景 `--accent-dim`，文字 `--accent`
- 图标 18×18px，opacity 0.6（默认）/ 1（active）

---

## 图标规范

- 所有图标使用 SVG，`currentColor` 继承
- 线条粗细 1.5-2px
- 尺寸：导航图标 18px，模块图标 16px，KPI 图标 18px
- 不使用 emoji 作为功能图标

---

## Flow 可视化

- Page 节点：天蓝色边框 `rgba(56,189,248,0.3)` + `--accent-2` 文字
- Action 节点：青绿色边框 `rgba(45,212,168,0.3)` + `--accent` 文字
- Api 节点：琥珀色边框 `rgba(245,158,11,0.3)` + `--warn` 文字
- 箭头：`--muted`，宽度 28px
- 节点尺寸：64×44px，圆角 `--r-sm`

---

## 交互规范

- 过渡动画：`0.15s`（导航悬浮）、`0.2s`（卡片悬浮）
- 焦点态：边框变 `--accent`
- 搜索框 focus：边框 `--accent`，文字 `--fg`
- 按钮 hover：边框 `--accent`，文字 `--accent`

---

## 反 AI-Slop 检查清单

- [x] 无默认 Tailwind indigo `#6366f1` 作为强调色
- [x] 无紫蓝渐变 hero 区
- [x] 无 emoji 作为功能图标
- [x] 无 Inter/Roboto 在 display 文字上混用（统一使用 Inter）
- [x] 无圆角卡片 + 左侧彩色边框的 AI dashboard 样式
- [x] 无虚构数据（KPI 使用占位数值，标签标注"本月新增"等）
- [x] 无 filler copy（所有文案均为真实业务场景）
- [x] `--accent` 每屏使用不超过 2 处
- [x] 所有元素有 `data-od-id` 标识
