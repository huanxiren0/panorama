"""Data models for Pano Agent recordings."""

from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field


class StepRecord(BaseModel):
    """A single recorded step during task execution."""

    step_index: int = Field(..., description="Zero-based step index")
    timestamp: str = Field(..., description="ISO 8601 timestamp when the step was recorded")
    url: str = Field(default="", description="Current page URL")
    page_title: str = Field(default="", description="Current page title")
    thought: str | None = Field(default=None, description="Agent thought or reasoning text")
    action_name: str | None = Field(default=None, description="Normalized action name, e.g. click-all-funds")
    action_params: dict[str, Any] | None = Field(default=None, description="Action parameters")
    result: str | None = Field(default=None, description="Action result or extracted content")
    screenshot_path: str | None = Field(default=None, description="Relative path to the screenshot file")
    duration_ms: int | None = Field(default=None, description="Step duration in milliseconds")
    source: str = Field(default="history", description="Where this step came from: history, event, tool")


class NetworkRecord(BaseModel):
    """A network request/response captured during execution."""

    timestamp: str = Field(..., description="ISO 8601 timestamp")
    method: str = Field(..., description="HTTP method")
    url: str = Field(..., description="Request URL")
    status: int | None = Field(default=None, description="HTTP response status code")
    request_body: Any | None = Field(default=None, description="Request body or params summary")
    response_body: Any | None = Field(default=None, description="Truncated response body summary")


class TaskRun(BaseModel):
    """Container for a complete task execution recording."""

    task_id: str = Field(..., description="Unique task run identifier")
    task_description: str = Field(..., description="Original natural language task")
    status: str = Field(default="running", description="running / success / failed")
    start_time: str = Field(..., description="ISO 8601 start time")
    end_time: str | None = Field(default=None, description="ISO 8601 end time")
    total_steps: int = Field(default=0, description="Total number of recorded steps")
    steps: list[StepRecord] = Field(default_factory=list, description="Recorded step sequence")
    network_events: list[NetworkRecord] = Field(default_factory=list, description="Captured network events")
    har_path: str | None = Field(default=None, description="Relative path to the HAR file")
    timeline_html_path: str | None = Field(default=None, description="Relative path to the HTML timeline report")

    def mark_ended(self, status: str) -> None:
        """Finalize the task run with a status and end time."""
        self.status = status
        self.end_time = datetime.now().isoformat()
        self.total_steps = len(self.steps)

    def model_dump_for_storage(self) -> dict[str, Any]:
        """Dump the model as a JSON-serializable dict."""
        return self.model_dump(mode="json", exclude_none=False)


def make_task_id() -> str:
    """Generate a unique task id based on timestamp and random suffix."""
    import secrets

    return f"{datetime.now().strftime('%Y%m%d-%H%M%S')}-{secrets.token_hex(4)}"


def now_iso() -> str:
    """Return current ISO 8601 timestamp."""
    return datetime.now().isoformat()
