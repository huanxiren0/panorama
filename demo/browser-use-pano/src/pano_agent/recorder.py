"""Real-time recording of browser agent steps and network events."""

import asyncio
import contextlib
from pathlib import Path
from typing import Any

from playwright.async_api import Page, Request, Response

from pano_agent.models import NetworkRecord, StepRecord, TaskRun, now_iso
from pano_agent.utils import truncate_text


class StepRecorder:
    """Record browser actions, page states, and network events during a task run."""

    def __init__(self, task_run: TaskRun, run_dir: Path, screenshots_enabled: bool = True) -> None:
        self.task_run = task_run
        self.run_dir = Path(run_dir)
        self.screenshots_dir = self.run_dir / "screenshots"
        self.screenshots_enabled = screenshots_enabled
        self._screenshot_counter = 0
        self._page: Page | None = None

    def attach_to_page(self, page: Page) -> None:
        """Attach Playwright event listeners to a page."""
        self._page = page
        page.on("framenavigated", self._on_frame_navigated)
        page.on("request", self._on_request)
        page.on("response", self._on_response)
        page.on("console", self._on_console)
        page.on("dialog", self._on_dialog)

    async def record_step(
        self,
        thought: str | None = None,
        action_name: str | None = None,
        action_params: dict[str, Any] | None = None,
        result: str | None = None,
        url: str | None = None,
        page_title: str | None = None,
        source: str = "event",
    ) -> StepRecord:
        """Record a single step with current page state and optional screenshot."""
        page = self._page
        screenshot_path = None

        # Prefer explicitly provided values, then fall back to the live page.
        if url is None and page is not None:
            with contextlib.suppress(Exception):
                url = page.url
        if page_title is None and page is not None:
            with contextlib.suppress(Exception):
                page_title = await page.title()
        if self.screenshots_enabled and page is not None:
            screenshot_path = await self._take_screenshot()

        self._screenshot_counter += 1
        step = StepRecord(
            step_index=self._screenshot_counter - 1,
            timestamp=now_iso(),
            url=url or "",
            page_title=page_title or "",
            thought=thought,
            action_name=action_name,
            action_params=action_params,
            result=result,
            screenshot_path=str(screenshot_path.relative_to(self.run_dir)) if screenshot_path else None,
            source=source,
        )
        self.task_run.steps.append(step)
        return step

    async def record_page_state(self, reason: str = "state_check") -> StepRecord | None:
        """Convenience method to record the current page state."""
        return await self.record_step(thought=reason, action_name="state_check", source="tool")

    def add_network_event(self, event: NetworkRecord) -> None:
        """Add a captured network event to the task run."""
        self.task_run.network_events.append(event)

    async def _take_screenshot(self) -> Path | None:
        """Capture a screenshot of the current page."""
        if self._page is None or self._page.is_closed():
            return None
        try:
            path = self.screenshots_dir / f"step_{self._screenshot_counter:04d}.png"
            await self._page.screenshot(path=str(path), full_page=False)
            return path
        except Exception as exc:
            # Don't let screenshot failures break the agent execution.
            print(f"[recorder] Screenshot failed: {exc}")
            return None

    def _on_frame_navigated(self, frame: Any) -> None:
        """Handle Playwright frame navigation event."""
        if self._page is None or frame != self._page.main_frame:
            return
        asyncio.create_task(self._record_navigation_async())

    async def _record_navigation_async(self) -> None:
        """Record a navigation step after a short wait for title to settle."""
        await asyncio.sleep(0.3)
        await self.record_step(
            thought="Page navigated",
            action_name="navigate",
            action_params={"url": self._page.url if self._page else ""},
            source="event",
        )

    def _on_request(self, request: Request) -> None:
        """Handle Playwright request event."""
        # Defer body reading to response handler to avoid blocking.
        asyncio.create_task(self._capture_request(request))

    async def _capture_request(self, request: Request) -> None:
        """Capture request details and store a lightweight summary."""
        try:
            post_data = request.post_data
            body_summary = truncate_text(str(post_data), 500) if post_data else None

            event = NetworkRecord(
                timestamp=now_iso(),
                method=request.method,
                url=request.url,
                status=None,
                request_body=body_summary,
                response_body=None,
            )
            self.task_run.network_events.append(event)
        except Exception:
            pass

    def _on_response(self, response: Response) -> None:
        """Handle Playwright response event."""
        asyncio.create_task(self._capture_response(response))

    async def _capture_response(self, response: Response) -> None:
        """Capture response details and update the matching request summary."""
        try:
            # Try to read a small response body for API-like requests.
            body_summary = None
            content_type = response.headers.get("content-type", "")
            if "json" in content_type or "text" in content_type:
                try:
                    body = await response.body()
                    text = body.decode("utf-8", errors="replace")
                    body_summary = truncate_text(text, 500)
                except Exception:
                    pass

            event = NetworkRecord(
                timestamp=now_iso(),
                method=response.request.method,
                url=response.url,
                status=response.status,
                request_body=None,
                response_body=body_summary,
            )
            self.task_run.network_events.append(event)
        except Exception:
            pass

    def _on_console(self, msg: Any) -> None:
        """Capture severe console messages as lightweight network-like events."""
        try:
            if msg.type in ("error", "warning"):
                event = NetworkRecord(
                    timestamp=now_iso(),
                    method="CONSOLE",
                    url="",
                    status=None,
                    request_body=None,
                    response_body=f"[{msg.type}] {msg.text}",
                )
                self.task_run.network_events.append(event)
        except Exception:
            pass

    def _on_dialog(self, dialog: Any) -> None:
        """Handle dialog events by accepting alerts and recording them."""
        asyncio.create_task(self._accept_dialog(dialog))

    async def _accept_dialog(self, dialog: Any) -> None:
        """Auto-accept dialogs and record the event."""
        try:
            await dialog.accept()
            await self.record_step(
                thought="Dialog accepted",
                action_name="dialog",
                action_params={"type": dialog.type, "message": dialog.message},
                source="event",
            )
        except Exception:
            pass

    def get_page(self) -> Page | None:
        """Return the attached page, if any."""
        return self._page
