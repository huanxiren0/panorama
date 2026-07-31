# 全景测试工作台 (Panorama Test Platform)

通过 Chrome 插件录制业务操作，清洗归并为可复用的业务 Flow 数据，服务 Robot Framework 进行 UI 自动化和 API 自动化测试。

## 项目结构

```
├── data/                # 录制原始数据样本
├── demo/                # 浏览器自动化 Demo (browser-use)
├── docs/                # 项目文档
├── panorama-station/    # 全景测试平台主服务
│   ├── app/             # FastAPI 后端
│   └── frontend/        # React 前端
├── prototype/           # 原型页面
└── specs/               # 设计文档
```
