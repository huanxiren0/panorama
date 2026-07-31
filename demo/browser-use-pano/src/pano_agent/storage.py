"""Local file-system storage for recordings."""

import csv
import json
from pathlib import Path
from typing import Any

from pano_agent.models import StepRecord, TaskRun


class LocalStorage:
    """Store recording data as JSON, CSV, screenshots, and HAR files locally."""

    def __init__(self, recordings_dir: Path) -> None:
        self.recordings_dir = Path(recordings_dir).expanduser().resolve()
        self.recordings_dir.mkdir(parents=True, exist_ok=True)

    def create_run(self, task_id: str) -> Path:
        """Create a dedicated directory for a new task run."""
        run_dir = self.recordings_dir / task_id
        run_dir.mkdir(parents=True, exist_ok=True)
        (run_dir / "screenshots").mkdir(parents=True, exist_ok=True)
        (run_dir / "har").mkdir(parents=True, exist_ok=True)
        return run_dir

    def run_dir(self, task_id: str) -> Path:
        """Return the directory for a task run."""
        return self.recordings_dir / task_id

    def save_task_run(self, task_run: TaskRun) -> None:
        """Persist a complete task run to disk."""
        run_dir = self.run_dir(task_run.task_id)
        run_dir.mkdir(parents=True, exist_ok=True)

        # Main structured data
        self._write_json(run_dir / "summary.json", task_run.model_dump_for_storage())
        self._write_json(run_dir / "steps.json", [step.model_dump(mode="json") for step in task_run.steps])
        self._write_json(
            run_dir / "network.json",
            [event.model_dump(mode="json") for event in task_run.network_events],
        )

        # CSV export for steps
        self._write_csv(run_dir / "steps.csv", task_run.steps)

    def load_task_run(self, task_id: str) -> TaskRun:
        """Load a task run from disk."""
        run_dir = self.run_dir(task_id)
        summary_path = run_dir / "summary.json"
        if not summary_path.exists():
            raise FileNotFoundError(f"No recording found for task_id={task_id} at {run_dir}")

        with open(summary_path, encoding="utf-8") as f:
            data = json.load(f)
        return TaskRun.model_validate(data)

    def list_runs(self) -> list[str]:
        """Return a list of all recorded task ids."""
        if not self.recordings_dir.exists():
            return []
        return sorted(
            [p.name for p in self.recordings_dir.iterdir() if p.is_dir() and (p / "summary.json").exists()]
        )

    def _write_json(self, path: Path, data: Any) -> None:
        with open(path, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2, default=str)

    def _write_csv(self, path: Path, steps: list[StepRecord]) -> None:
        if not steps:
            with open(path, "w", encoding="utf-8", newline="") as f:
                writer = csv.writer(f)
                writer.writerow(["step_index", "timestamp", "url", "page_title", "action_name", "result"])
            return

        fieldnames = list(StepRecord.model_fields.keys())
        with open(path, "w", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=fieldnames)
            writer.writeheader()
            for step in steps:
                writer.writerow(step.model_dump(mode="json"))

    def relative_to_recordings(self, absolute_path: Path) -> str:
        """Return a path relative to the recordings directory for portability."""
        try:
            return str(absolute_path.relative_to(self.recordings_dir))
        except ValueError:
            return str(absolute_path)

    def absolute_path(self, relative_path: str) -> Path:
        """Resolve a relative path under the recordings directory."""
        return self.recordings_dir / relative_path
