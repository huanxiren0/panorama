"""Utility helpers for defensive parsing and serialization."""

import json
from typing import Any

from pano_agent.models import StepRecord


def parse_agent_history(history: Any) -> list[StepRecord]:
    """Defensively parse browser-use Agent history into StepRecords.

    browser-use history structure varies across versions. This function tries
    several common shapes and falls back to a minimal representation.
    """
    steps: list[StepRecord] = []
    if history is None:
        return steps

    # Try to unwrap the history object
    raw_items: list[Any] = []
    if isinstance(history, list):
        raw_items = history
    elif hasattr(history, "history") and isinstance(history.history, list):
        raw_items = history.history
    elif hasattr(history, "steps") and isinstance(history.steps, list):
        raw_items = history.steps
    else:
        raw_items = [history]

    for idx, item in enumerate(raw_items):
        if item is None:
            continue
        step = _parse_history_item(idx, item)
        if step is not None:
            steps.append(step)
    return steps


def _parse_history_item(index: int, item: Any) -> StepRecord | None:
    """Parse a single history item into a StepRecord."""
    # If it's already a dict or model-like dict, extract fields
    data: dict[str, Any] = {}
    if isinstance(item, dict):
        data = item
    elif hasattr(item, "model_dump"):
        data = item.model_dump()
    elif hasattr(item, "__dict__"):
        data = item.__dict__
    else:
        # Minimal fallback: treat the whole item as the result text
        return StepRecord(
            step_index=index,
            timestamp="",
            result=_stringify(item),
            source="history",
        )

    thought = _extract_text(data, ["thought", "reasoning", "plan", "summary"])
    action = _extract_text(data, ["action", "action_name", "tool", "tool_name", "name"])
    result = _extract_text(data, ["result", "output", "extracted_content", "answer", "content"])
    url = _extract_text(data, ["url", "page_url", "current_url"]) or ""
    title = _extract_text(data, ["title", "page_title", "pageName"]) or ""

    params: dict[str, Any] | None = None
    for key in ["action_params", "params", "parameters", "args", "kwargs"]:
        if key in data and data[key] is not None:
            candidate = data[key]
            if isinstance(candidate, dict):
                params = candidate
            break

    return StepRecord(
        step_index=index,
        timestamp="",
        url=url,
        page_title=title,
        thought=thought,
        action_name=action,
        action_params=params,
        result=result,
        source="history",
    )


def _extract_text(data: dict[str, Any], keys: list[str]) -> str | None:
    """Extract the first non-empty string value from a list of candidate keys."""
    for key in keys:
        if key in data and data[key] is not None:
            value = data[key]
            if isinstance(value, str):
                return value.strip() or None
            return _stringify(value)
    return None


def _stringify(value: Any) -> str | None:
    """Convert an arbitrary value to a concise string."""
    if value is None:
        return None
    if isinstance(value, str):
        return value
    try:
        text = json.dumps(value, ensure_ascii=False, default=str)
        # Keep summaries short
        if len(text) > 1000:
            text = text[:997] + "..."
        return text
    except Exception:
        return str(value)[:1000]


def truncate_text(text: str | None, max_length: int = 500) -> str | None:
    """Truncate text to a maximum length."""
    if text is None:
        return None
    if len(text) <= max_length:
        return text
    return text[: max_length - 3] + "..."


def safe_json_loads(text: str | bytes | None) -> Any | None:
    """Safely parse JSON, returning None on failure."""
    if text is None:
        return None
    try:
        return json.loads(text)
    except Exception:
        return None


def sanitize_filename(name: str) -> str:
    """Replace unsafe characters in a filename."""
    keep_characters = (" ", ".", "_", "-")
    return "".join(c for c in name if c.isalnum() or c in keep_characters).rstrip()
