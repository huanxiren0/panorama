"""Playback, replay, and timeline reporting for recorded task runs."""

import argparse
import asyncio
from pathlib import Path
from typing import Any

from jinja2 import Template
from playwright.async_api import async_playwright

from pano_agent.models import StepRecord
from pano_agent.storage import LocalStorage

TIMELINE_TEMPLATE = """
<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Recording Timeline - {{ task_id }}</title>
    <style>
        :root { --bg: #f6f8fa; --card: #ffffff; --border: #d0d7de; --text: #24292f; --muted: #57606a; --accent: #0969da; --success: #1a7f37; --danger: #cf222e; }
        body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; background: var(--bg); color: var(--text); margin: 0; padding: 24px; }
        h1 { margin: 0 0 8px; font-size: 24px; }
        .meta { color: var(--muted); margin-bottom: 24px; font-size: 14px; }
        .summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 16px; margin-bottom: 24px; }
        .metric { background: var(--card); border: 1px solid var(--border); border-radius: 8px; padding: 16px; }
        .metric .value { font-size: 20px; font-weight: 600; color: var(--accent); }
        .metric .label { font-size: 12px; color: var(--muted); margin-top: 4px; }
        .step { background: var(--card); border: 1px solid var(--border); border-radius: 8px; margin-bottom: 16px; overflow: hidden; }
        .step-header { padding: 12px 16px; border-bottom: 1px solid var(--border); display: flex; justify-content: space-between; align-items: center; cursor: pointer; }
        .step-header:hover { background: #f3f4f6; }
        .step-title { font-weight: 600; font-size: 14px; }
        .step-badge { font-size: 12px; padding: 2px 8px; border-radius: 12px; background: #ddf4ff; color: var(--accent); }
        .step-body { padding: 16px; font-size: 13px; }
        .field { margin-bottom: 8px; }
        .field-label { color: var(--muted); font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; }
        .field-value { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; white-space: pre-wrap; word-break: break-word; }
        .screenshot { max-width: 100%; border: 1px solid var(--border); border-radius: 4px; margin-top: 8px; }
        .status-success { color: var(--success); }
        .status-failed { color: var(--danger); }
        .status-running { color: var(--accent); }
        .network { max-height: 160px; overflow: auto; background: #f6f8fa; border-radius: 4px; padding: 8px; }
        .network-item { font-family: monospace; font-size: 12px; padding: 2px 0; border-bottom: 1px solid #eef1f4; }
    </style>
</head>
<body>
    <h1>Recording Timeline</h1>
    <div class="meta">
        Task ID: <code>{{ task_id }}</code> &nbsp;|&nbsp;
        Status: <span class="status-{{ status }}">{{ status }}</span> &nbsp;|&nbsp;
        Started: {{ start_time }} &nbsp;|&nbsp;
        Ended: {{ end_time or "N/A" }}
    </div>

    <div class="summary">
        <div class="metric"><div class="value">{{ total_steps }}</div><div class="label">Total Steps</div></div>
        <div class="metric"><div class="value">{{ network_count }}</div><div class="label">Network Events</div></div>
        <div class="metric"><div class="value">{{ screenshot_count }}</div><div class="label">Screenshots</div></div>
    </div>

    {% for step in steps %}
    <div class="step">
        <div class="step-header" onclick="this.nextElementSibling.classList.toggle('hidden')">
            <div>
                <span class="step-title">#{{ step.step_index }} {{ step.action_name or "Observation" }}</span>
                {% if step.page_title %}<span style="color: var(--muted); margin-left: 8px;">{{ step.page_title }}</span>{% endif %}
            </div>
            <span class="step-badge">{{ step.source }}</span>
        </div>
        <div class="step-body">
            {% if step.timestamp %}<div class="field"><div class="field-label">Timestamp</div><div class="field-value">{{ step.timestamp }}</div></div>{% endif %}
            {% if step.url %}<div class="field"><div class="field-label">URL</div><div class="field-value"><a href="{{ step.url }}" target="_blank">{{ step.url }}</a></div></div>{% endif %}
            {% if step.thought %}<div class="field"><div class="field-label">Thought</div><div class="field-value">{{ step.thought }}</div></div>{% endif %}
            {% if step.result %}<div class="field"><div class="field-label">Result</div><div class="field-value">{{ step.result }}</div></div>{% endif %}
            {% if step.action_params %}<div class="field"><div class="field-label">Action Params</div><div class="field-value">{{ step.action_params }}</div></div>{% endif %}
            {% if step.screenshot_path %}<div class="field"><div class="field-label">Screenshot</div><img class="screenshot" src="{{ step.screenshot_path }}" alt="screenshot"></div>{% endif %}
        </div>
    </div>
    {% endfor %}

    {% if network_events %}
    <h2>Network Events</h2>
    <div class="network">
        {% for event in network_events[:50] %}
        <div class="network-item">[{{ event.method }}] {{ event.status or "--" }} {{ event.url }}</div>
        {% endfor %}
    </div>
    {% endif %}

    <script>
        document.querySelectorAll('.step-body').forEach(el => el.classList.add('hidden'));
        document.querySelectorAll('.step-body').forEach(el => el.style.display = 'none');
        document.querySelectorAll('.step-header').forEach(h => {
            h.addEventListener('click', () => {
                const body = h.nextElementSibling;
                body.style.display = body.style.display === 'none' ? 'block' : 'none';
            });
        });
    </script>
</body>
</html>
"""


class PlaybackReporter:
    """Generate HTML timeline reports from stored recordings."""

    def __init__(self, storage: LocalStorage) -> None:
        self.storage = storage

    def generate_timeline(self, task_id: str) -> Path:
        """Generate a timeline HTML file for a task run."""
        task_run = self.storage.load_task_run(task_id)
        run_dir = self.storage.run_dir(task_id)
        output_path = run_dir / "timeline.html"

        template = Template(TIMELINE_TEMPLATE)
        html_content = template.render(
            task_id=task_run.task_id,
            status=task_run.status,
            start_time=task_run.start_time,
            end_time=task_run.end_time if task_run.end_time else None,
            task_description=task_run.task_description,
            total_steps=task_run.total_steps,
            network_count=len(task_run.network_events),
            screenshot_count=sum(1 for s in task_run.steps if s.screenshot_path),
            steps=[self._prepare_step(s, run_dir) for s in task_run.steps],
            network_events=[e.model_dump(mode="json") for e in task_run.network_events[:100]],
        )

        output_path.write_text(html_content, encoding="utf-8")
        return output_path

    def _prepare_step(self, step: StepRecord, run_dir: Path) -> dict[str, Any]:
        """Prepare a step for rendering, resolving screenshot paths."""
        data = step.model_dump(mode="json")
        if step.screenshot_path:
            screenshot_abs = run_dir / step.screenshot_path
            if screenshot_abs.exists():
                data["screenshot_path"] = str(Path(step.screenshot_path).as_posix())
            else:
                data["screenshot_path"] = None
        return data


class PlaybackReplayer:
    """Replay a recorded task run using Playwright."""

    def __init__(self, storage: LocalStorage) -> None:
        self.storage = storage

    async def replay(self, task_id: str, headless: bool = False) -> dict[str, Any]:
        """Replay steps from a stored recording and report success/failure stats."""
        task_run = self.storage.load_task_run(task_id)
        steps = [s for s in task_run.steps if s.action_name and s.url]

        stats = {
            "task_id": task_id,
            "total_steps": len(steps),
            "passed": 0,
            "failed": 0,
            "skipped": 0,
            "details": [],
        }

        async with async_playwright() as p:
            browser = await p.chromium.launch(headless=headless)
            context = await browser.new_context(
                viewport={"width": 1280, "height": 720},
            )
            page = await context.new_page()

            for step in steps:
                detail = await self._replay_step(page, step)
                stats["details"].append(detail)
                if detail["status"] == "passed":
                    stats["passed"] += 1
                elif detail["status"] == "failed":
                    stats["failed"] += 1
                else:
                    stats["skipped"] += 1

            await context.close()
            await browser.close()

        return stats

    async def _replay_step(self, page: Any, step: StepRecord) -> dict[str, Any]:
        """Replay a single step and return its status."""
        action_name = step.action_name or ""
        params = step.action_params or {}
        detail = {
            "step_index": step.step_index,
            "action": action_name,
            "url": step.url,
            "status": "skipped",
            "message": "",
        }

        try:
            # Always navigate to the recorded URL first to ensure state.
            if step.url and page.url != step.url:
                await page.goto(step.url, wait_until="domcontentloaded", timeout=30000)
                await page.wait_for_timeout(500)

            if action_name in ("navigate", "state_check", "dialog"):
                detail["status"] = "passed"
                detail["message"] = "Navigated to recorded URL"
                return detail

            if action_name in ("click", "click-all-funds", "click-fund-row", "click-fund-manager"):
                text = params.get("text") or params.get("label") or step.result
                selector = params.get("selector")
                if selector:
                    await page.locator(selector).first.click(timeout=5000)
                elif text:
                    await page.get_by_text(text, exact=False).first.click(timeout=5000)
                else:
                    detail["status"] = "skipped"
                    detail["message"] = "No text or selector provided for click"
                    return detail
                detail["status"] = "passed"
                detail["message"] = f"Clicked element with text/selector: {text or selector}"
                return detail

            if action_name in ("type", "input", "input-username", "input-password", "input-asset-code"):
                text = params.get("text") or params.get("value") or ""
                selector = params.get("selector")
                label = params.get("label")
                if selector:
                    await page.locator(selector).first.fill(text, timeout=5000)
                elif label:
                    await page.get_by_label(label).first.fill(text, timeout=5000)
                else:
                    detail["status"] = "skipped"
                    detail["message"] = "No selector or label provided for input"
                    return detail
                detail["status"] = "passed"
                detail["message"] = f"Filled input with: {text}"
                return detail

            if action_name in ("select", "select-asset-status"):
                selector = params.get("selector")
                value = params.get("value") or ""
                if selector:
                    await page.locator(selector).first.select_option(value=value, timeout=5000)
                else:
                    detail["status"] = "skipped"
                    detail["message"] = "No selector provided for select"
                    return detail
                detail["status"] = "passed"
                detail["message"] = f"Selected option: {value}"
                return detail

            detail["status"] = "skipped"
            detail["message"] = f"Unsupported action: {action_name}"

        except Exception as exc:
            detail["status"] = "failed"
            detail["message"] = f"Error: {exc}"

        return detail


def main() -> None:
    """CLI entry point for replaying a recording."""
    parser = argparse.ArgumentParser(description="Replay a recorded Pano Agent task")
    parser.add_argument("--task-id", required=True, help="Task ID to replay")
    parser.add_argument("--headless", action="store_true", help="Run replay in headless mode")
    parser.add_argument("--recordings-dir", default="recordings", help="Recordings directory")
    args = parser.parse_args()

    storage = LocalStorage(Path(args.recordings_dir))
    replayer = PlaybackReplayer(storage)
    stats = asyncio.run(replayer.replay(args.task_id, headless=args.headless))

    print("\n=== Replay Report ===")
    print(f"Task ID:     {stats['task_id']}")
    print(f"Total:       {stats['total_steps']}")
    print(f"Passed:      {stats['passed']}")
    print(f"Failed:      {stats['failed']}")
    print(f"Skipped:     {stats['skipped']}")
    print("\nDetails:")
    for detail in stats["details"]:
        print(f"  #{detail['step_index']} [{detail['status']}] {detail['action']}: {detail['message']}")


if __name__ == "__main__":
    main()
