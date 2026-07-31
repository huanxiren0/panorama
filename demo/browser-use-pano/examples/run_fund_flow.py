"""Example: record a fund browsing flow via natural language.

This example aligns with the sample Chrome-extension recording in
PanoTestPlatform data/ directory. It demonstrates how a natural-language task
can be executed by browser-use and recorded for later normalization into the
PanoTestPlatform graph (Flow / Page / Action / Api).
"""

import asyncio

from pano_agent.executor import TaskExecutor


async def main() -> None:
    """Run the demo task and print the recording artifacts."""
    # The task is described in Chinese to match the original business scenario.
    task = (
        "打开基金产品首页，点击“全部基金”，进入基金列表页后点击第一只基金，"
        "进入基金详情页，然后点击基金经理入口。"
    )

    executor = TaskExecutor()
    task_run = await executor.run(task)

    print("\n=== Recording Finished ===")
    print(f"Task ID:      {task_run.task_id}")
    print(f"Status:       {task_run.status}")
    print(f"Steps:        {task_run.total_steps}")
    print(f"Network:      {len(task_run.network_events)} events")
    print(f"Timeline:     {task_run.timeline_html_path}")
    print("\nNext, replay with:")
    print(f"  python examples/replay_task.py --task-id {task_run.task_id}")


if __name__ == "__main__":
    asyncio.run(main())
