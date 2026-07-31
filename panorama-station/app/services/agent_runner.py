# app/services/agent_runner.py
"""Agent execution logic — runs BrowserUseAgent and streams results via WebSocket."""

import logging

from browser_use.browser.browser import BrowserConfig
from browser_use.browser.context import BrowserContextConfig

from app.config import settings
from app.core.utils.llm_provider import get_llm_model
from app.services.session_manager import AgentSession
from app.schemas import AgentConfig

logger = logging.getLogger(__name__)


async def run_agent(session: AgentSession, config: AgentConfig):
    """
    Initialize and run BrowserUseAgent, streaming results via WebSocket.

    LLM, browser, and agent config is server-side only via .env;
    config.task is the only field from the frontend.

    Args:
        session: AgentSession with WebSocket connection
        config: Agent configuration from frontend (task only)
    """
    # Deferred imports avoid loading browser-use extensions until a session starts.
    # This keeps the FastAPI app importable even if the installed browser-use version
    # differs from the one the custom extensions were originally written for.
    from app.core.agent.browser_use.browser_use_agent import BrowserUseAgent
    from app.core.browser.custom_browser import CustomBrowser
    from app.core.controller.custom_controller import CustomController

    try:
        # 1. Initialize LLM (config from .env only)
        logger.info(
            f"Initializing LLM: provider={settings.llm_provider}, model={settings.llm_model}"
        )
        llm = get_llm_model(
            provider=settings.llm_provider,
            model_name=settings.llm_model,
            temperature=settings.llm_temperature,
        )

        # 2. Initialize browser
        logger.info(f"Initializing browser: headless={settings.headless}")
        extra_args = []
        if settings.user_data_dir:
            extra_args += [f"--user-data-dir={settings.user_data_dir}"]
        browser_binary_path = settings.browser_path or None

        session.browser = CustomBrowser(
            config=BrowserConfig(
                headless=settings.headless,
                browser_binary_path=browser_binary_path,
                extra_browser_args=extra_args,
            )
        )

        # 3. Initialize browser context
        session.browser_context = await session.browser.new_context(
            config=BrowserContextConfig(
                window_width=1280,
                window_height=1100,
            )
        )

        # 4. Initialize controller with human-in-the-loop callback
        session.controller = CustomController(
            ask_assistant_callback=lambda query, ctx: session.wait_for_help(query)
        )

        # 5. Create and run agent
        logger.info(f"Starting agent task: {config.task[:50]}...")
        session.agent = BrowserUseAgent(
            task=config.task,
            llm=llm,
            browser=session.browser,
            browser_context=session.browser_context,
            controller=session.controller,
            use_vision=settings.use_vision,
            # 'raw' disables forced tool_choice: the proxy serves reasoning models
            # (e.g. kimi-k2.7) with extended thinking enabled, and Anthropic rejects a
            # forced tool_choice while thinking is on. 'raw' lets the model emit the
            # action JSON as plain text, which browser-use parses via
            # extract_json_from_model_output (handles code-fenced JSON).
            tool_calling_method='raw',
            # 关键指导：目标站点是 SPA，很多可点击元素（如基金列表行 / 卡片 / 底部固定栏按钮）是
            # <div @click> 形式，没有 <a>/<button> 也没有 role，browser-use 不会给它
            # 分配交互 index（extract_content 能看到文字，但 click_element 没有 index 可点）。
            # 此时必须改用 click_element_by_text(文本) 直接按可见文字点击（点击会冒泡到
            # 框架的 JS 点击事件），而不是去猜 URL、extract_content 或键盘导航。
            extend_system_message=(
                "目标站点通常是单页应用(SPA)。很多可点击元素（如基金搜索结果行、基金卡片、页面底部固定栏按钮）"
                "其实是 <div> 上加了 JavaScript 点击事件（Vue/React 的 @click），它们没有 <a>/"
                "<button> 标签，也没有 role 属性，因此 browser-use 不会给它们分配可点击的 index。"
                "你可能会在 extract_content 的返回里看到这些元素的文字，但 click_element(index=...) "
                "却找不到对应序号——这是正常的。\n"
                "必须遵守以下规则：\n"
                "1. 只要目标元素在页面上可见，就不要用 extract_content 去查 HTML 结构，"
                "不要用键盘导航（Tab/Enter/Arrow），也不要拼接/猜测 URL。"
                "直接按可见文字点击：click_element_by_text(text='目标文字')。例如：\n"
                "   - 搜索结果里的基金行：click_element_by_text(text='东方红欣和积极3个月持有混合（FOF）A') 或 click_element_by_text(text='018511')\n"
                "   - 基金详情页底部固定栏：click_element_by_text(text='申购')\n"
                "点击会冒泡到框架的 JS 点击事件完成跳转。\n"
                "2. 如果 click_element_by_text 一次没生效，它会自动走 JS 兜底；"
                "你也可以用 click_element_by_xpath(xpath='精确的XPath')，但不要编造 XPath，"
                "尽量先用 click_element_by_text。\n"
                "3. extract_content 仅用于真正需要抽取页面文本/数据的场景；调用时只传 goal 即可。"
            ),
            register_new_step_callback=session.on_step,
            register_done_callback=session.on_done,
        )

        await session.agent.run(max_steps=settings.max_steps)
        logger.info("Agent task completed.")

    except Exception as e:
        logger.error(f"Agent execution error: {e}", exc_info=True)
        try:
            await session.websocket.send_json({
                "type": "error",
                "data": {"message": f"{type(e).__name__}: {str(e)}"}
            })
        except Exception:
            logger.warning("Failed to send error message to frontend.")
    # 资源清理统一在 ws.py 的 finally（连接生命周期）中执行，避免重复关闭导致 double-close