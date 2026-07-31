"""Task execution orchestration using browser-use Agent."""

from pathlib import Path
from typing import Any

# browser-use imports; version is pinned in pyproject.toml to reduce API drift.
from browser_use import Agent, Browser, BrowserConfig
from langchain_anthropic import ChatAnthropic

from pano_agent.config import PanoAgentConfig
from pano_agent.models import StepRecord, TaskRun, make_task_id, now_iso
from pano_agent.recorder import StepRecorder
from pano_agent.storage import LocalStorage
from pano_agent.utils import parse_agent_history


def _build_llm(config: PanoAgentConfig) -> ChatAnthropic:
    """Create a ChatAnthropic model from configuration."""
    if not config.anthropic_api_key:
        raise ValueError("ANTHROPIC_API_KEY is required. Please set it in your .env file.")
    return ChatAnthropic(
        model=config.anthropic_model,
        api_key=config.anthropic_api_key,
        base_url=config.anthropic_api_url or None,
        temperature=0.0,
        timeout=120,
    )


class TaskExecutor:
    """Execute a natural-language task via browser-use and record the trace."""

    def __init__(self, config: PanoAgentConfig | None = None) -> None:
        self.config = config or PanoAgentConfig()
        self.config.ensure_dirs()
        self.storage = LocalStorage(self.config.recordings_dir)
        self._browser: Browser | None = None

    async def run(self, task_description: str) -> TaskRun:
        """Run a natural-language task and return a recorded TaskRun."""
        task_id = make_task_id()
        run_dir = self.storage.create_run(task_id)
        har_path = run_dir / "har" / "trace.har"

        task_run = TaskRun(
            task_id=task_id,
            task_description=task_description,
            status="running",
            start_time=now_iso(),
            har_path=self.storage.relative_to_recordings(har_path),
        )

        recorder = StepRecorder(
            task_run=task_run,
            run_dir=run_dir,
            screenshots_enabled=self.config.screenshot_enabled,
        )

        try:
            # Initialize browser-use Browser. BrowserConfig supports HAR recording
            # directly via record_har_path, so we pass the demo output path here.
            browser_config = self._build_browser_config(har_path)
            self._browser = Browser(config=browser_config)
            await self._browser.start()

            # Attach recorder to the current page so we can listen to Playwright
            # events and capture screenshots during the agent run.
            page = await self._browser.get_current_page()
            if page is not None:
                recorder.attach_to_page(page)

            # Create and run the agent with a per-step callback for real-time recording.
            llm = _build_llm(self.config)
            agent = Agent(
                task=task_description,
                llm=llm,
                browser=self._browser,
                use_vision=self.config.browser_use_vision,
                register_new_step_callback=self._make_step_callback(recorder),
                # generate_gif is intentionally disabled; we capture PNG screenshots instead.
            )

            history = await agent.run()

            # If the agent history is richer than the callback steps, merge it in.
            history_steps = parse_agent_history(history)
            task_run.steps = self._merge_history_steps(history_steps, recorder.task_run.steps)
            task_run.status = "success"

        except Exception as exc:
            task_run.status = "failed"
            task_run.steps.append(
                StepRecord(
                    step_index=len(task_run.steps),
                    timestamp=now_iso(),
                    result=f"Task failed with error: {exc}",
                    source="error",
                )
            )

        finally:
            task_run.mark_ended(task_run.status)
            await self._close_browser()
            self._save_run(task_run, run_dir)

        return task_run

    def _build_browser_config(self, har_path: Path) -> BrowserConfig:
        """Build BrowserConfig for browser-use with HAR recording enabled."""
        # Note: browser-use 0.5.x validates the viewport carefully; we rely on
        # defaults here and only override headless and HAR recording.
        return BrowserConfig(
            headless=not self.config.browser_headless,
            record_har_path=str(har_path),
            record_har_url_filter="*",
        )

    def _make_step_callback(self, recorder: StepRecorder):
        """Create a callback for browser-use's register_new_step_callback.

        The callback is invoked after every agent step with the current browser
        state and the agent's planned action/output. We translate it into a
        StepRecord for downstream storage and analysis.
        """

        async def _on_new_step(state, output, step_number: int) -> None:
            # Extract the first planned action (browser-use usually batches a few).
            action_name = None
            action_params = None
            if output.action:
                action = output.action[0]
                action_data = action.model_dump(exclude_unset=True)
                for name, params in action_data.items():
                    if params is not None:
                        action_name = name
                        action_params = params if isinstance(params, dict) else {"value": str(params)}
                        break

            # Combine the agent's reasoning fields into a single thought text.
            thought_parts = [
                output.thinking,
                output.evaluation_previous_goal,
                output.next_goal,
                output.memory,
            ]
            thought = " | ".join([p for p in thought_parts if p])

            await recorder.record_step(
                thought=thought,
                action_name=action_name,
                action_params=action_params,
                url=state.url if state else None,
                page_title=state.title if state else None,
                source="agent_step",
            )

        return _on_new_step

    async def _get_current_page(self, browser: Browser) -> Any | None:
        """Attempt to obtain the current Playwright page from browser-use Browser."""
        try:
            # Common browser-use internals (may vary by version).
            if hasattr(browser, "context") and browser.context is not None:
                context = browser.context
                if hasattr(context, "pages") and context.pages:
                    return context.pages[-1]
            if hasattr(browser, "get_current_page"):
                return await browser.get_current_page()
            if hasattr(browser, "page") and browser.page is not None:
                return browser.page
            if hasattr(browser, "browser_context") and browser.browser_context is not None and hasattr(browser.browser_context, "pages") and browser.browser_context.pages:
                return browser.browser_context.pages[-1]
        except Exception:
            pass
        return None

    async def _close_browser(self) -> None:
        """Close the browser instance."""
        if self._browser is None:
            return
        try:
            await self._browser.close()
        except Exception:
            pass
        finally:
            self._browser = None

    def _merge_history_steps(self, history_steps: list[StepRecord], event_steps: list[StepRecord]) -> list[StepRecord]:
        """Merge agent history steps with event-driven steps.

        History steps provide thought/action, while event steps provide timestamps,
        URLs, and screenshots. We try to enrich history steps with event data.
        """
        if not history_steps:
            return event_steps

        # If event steps are mostly empty, just return history steps.
        if not event_steps:
            return history_steps

        merged: list[StepRecord] = []
        # Use timestamps from event steps to enrich history steps.
        # Simple heuristic: pair history steps with event steps by order.
        max_len = max(len(history_steps), len(event_steps))
        for i in range(max_len):
            hist = history_steps[i] if i < len(history_steps) else None
            ev = event_steps[i] if i < len(event_steps) else None
            if hist is not None and ev is not None:
                merged.append(
                    StepRecord(
                        step_index=i,
                        timestamp=ev.timestamp or hist.timestamp or now_iso(),
                        url=ev.url or hist.url or "",
                        page_title=ev.page_title or hist.page_title or "",
                        thought=hist.thought or ev.thought,
                        action_name=hist.action_name or ev.action_name,
                        action_params=hist.action_params or ev.action_params,
                        result=hist.result or ev.result,
                        screenshot_path=ev.screenshot_path or hist.screenshot_path,
                        duration_ms=hist.duration_ms or ev.duration_ms,
                        source="merged",
                    )
                )
            elif hist is not None:
                merged.append(hist.model_copy(update={"step_index": i}))
            elif ev is not None:
                merged.append(ev.model_copy(update={"step_index": i}))

        return merged

    def _save_run(self, task_run: TaskRun, run_dir: Path) -> None:
        """Persist the task run to local storage and generate the HTML report."""
        # Avoid importing playback at module level to prevent circular imports.
        from pano_agent.playback import PlaybackReporter

        self.storage.save_task_run(task_run)
        reporter = PlaybackReporter(self.storage)
        timeline_path = reporter.generate_timeline(task_run.task_id)
        task_run.timeline_html_path = self.storage.relative_to_recordings(timeline_path)
        # Re-save with the timeline path.
        self.storage.save_task_run(task_run)


class RecordingTool:
    """Optional custom tool to let the agent explicitly record its state.

    This tool is not registered by default because browser-use Tool API varies
    across versions. It is provided as a building block for advanced usage.
    """

    def __init__(self, recorder: StepRecorder) -> None:
        self.recorder = recorder

    async def record_state(self, note: str = "state recorded") -> str:
        """Record the current page state and return a confirmation."""
        await self.recorder.record_page_state(reason=note)
        return note
