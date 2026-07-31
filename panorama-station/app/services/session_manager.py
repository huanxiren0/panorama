# app/services/session_manager.py
"""Session manager for WebSocket-based agent recording sessions."""

import asyncio
import logging
from typing import Optional

from fastapi import WebSocket

logger = logging.getLogger(__name__)


class HelpRequest:
    """Represents a pending help request from the agent to the user."""

    def __init__(self, query: str):
        self.query = query
        self.response: Optional[str] = None


class AgentSession:
    """
    Manages one recording session = one WebSocket connection.

    Holds agent, browser, controller, and browser_context instances.
    Provides callbacks for step updates, completion, and human-in-the-loop.
    """

    def __init__(self, websocket: WebSocket):
        self.websocket = websocket
        self.agent = None
        self.browser = None
        self.browser_context = None
        self.controller = None
        self._help_request: Optional[HelpRequest] = None
        self._help_event: Optional[asyncio.Event] = None
        self._help_response: Optional[str] = None

    @staticmethod
    def _ensure_data_url(screenshot: Optional[str]) -> Optional[str]:
        """Ensure a base64 screenshot is a renderable data URL."""
        if not screenshot:
            return screenshot
        if screenshot.startswith("data:"):
            return screenshot
        return f"data:image/png;base64,{screenshot}"

    async def on_step(self, state, output, step_num: int):
        """Step callback — push screenshot and action to frontend via WebSocket."""
        try:
            action_dump = [
                a.model_dump(exclude_none=True) for a in output.action
            ] if output.action else []
            state_dump = output.current_state.model_dump(
                exclude_none=True
            ) if output.current_state else {}

            # 取截图/URL/Title：
            # 优先用回调首参（不同 browser-use 版本首参可能是 BrowserState 或 AgentState），
            # 若缺截图/URL，兜底从 browser_context 显式获取，确保实时截图真正生效。
            screenshot = getattr(state, "screenshot", None)
            url = getattr(state, "url", "")
            title = getattr(state, "title", "")
            if (not screenshot or not url) and self.browser_context is not None:
                try:
                    screenshot = await self.browser_context.take_screenshot()
                    page = await self.browser_context.get_current_page()
                    url = page.url
                    title = await page.title()
                except Exception as cap_err:
                    logger.warning(f"Fallback screenshot capture failed: {cap_err}")

            await self.websocket.send_json({
                "type": "step",
                "data": {
                    "stepNum": step_num - 1,
                    "screenshot": self._ensure_data_url(screenshot),
                    "url": url or "",
                    "title": title or "",
                    "currentState": state_dump,
                    "action": action_dump,
                }
            })
        except Exception as e:
            logger.error(f"Failed to send step update: {e}")

    async def on_done(self, history):
        """Completion callback — push result to frontend."""
        try:
            await self.websocket.send_json({
                "type": "done",
                "data": {
                    "duration": history.total_duration_seconds(),
                    "totalInputTokens": history.total_input_tokens(),
                    "finalResult": history.final_result(),
                    "errors": history.errors(),
                    "history": history.model_dump()
                    if hasattr(history, "model_dump") else str(history),
                }
            })
        except Exception as e:
            logger.error(f"Failed to send done update: {e}")

    async def wait_for_help(self, query: str) -> str:
        """
        Agent asks for help — send query to frontend, wait for user response.
        Called from CustomController.ask_assistant_callback.
        """
        self._help_request = HelpRequest(query=query)
        self._help_event = asyncio.Event()
        self._help_response = None
        try:
            await self.websocket.send_json({
                "type": "asking_help",
                "data": {"query": query}
            })
            # 用 Event 等待用户响应（最多 1 小时），避免忙等轮询
            try:
                await asyncio.wait_for(self._help_event.wait(), timeout=3600)
            except asyncio.TimeoutError:
                return "Timeout: User did not respond."
            return self._help_response or "Timeout: User did not respond."
        finally:
            self._help_request = None
            self._help_event = None

    def respond_help(self, response: str):
        """User responded — unblock wait_for_help."""
        self._help_response = response
        if self._help_event is not None:
            self._help_event.set()


async def cleanup_session(session: AgentSession):
    """Clean up all resources held by a session."""
    logger.info("Cleaning up session resources...")
    if session.browser_context:
        try:
            await session.browser_context.close()
        except Exception as e:
            logger.warning(f"Error closing browser context: {e}")
    if session.browser:
        try:
            await session.browser.close()
        except Exception as e:
            logger.warning(f"Error closing browser: {e}")
    if session.controller:
        try:
            await session.controller.close_mcp_client()
        except Exception as e:
            logger.warning(f"Error closing MCP client: {e}")
    session.agent = None
    session.browser = None
    session.browser_context = None
    session.controller = None
    logger.info("Session cleanup done.")