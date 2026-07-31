# run.py
"""启动脚本 — 在 uvicorn 之前设置 Windows 事件循环策略，确保 Playwright 可启动子进程。"""

import asyncio
import sys

# Windows 上 Playwright 依赖 ProactorEventLoop 来管理浏览器 driver 子进程的管道。
# 若强制使用 SelectorEventLoop，会出现 "Connection closed while reading from the driver"
# （driver 子进程管道被中断），导致浏览器无法启动、录制无反应。
# 必须在 uvicorn 创建事件循环之前设置。
if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsProactorEventLoopPolicy())

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("app.main:app", host="0.0.0.0", port=8000, reload=False)