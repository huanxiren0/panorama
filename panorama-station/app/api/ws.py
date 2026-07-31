# app/api/ws.py
"""WebSocket endpoint for real-time agent streaming."""

import asyncio
import logging
import json

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.services.session_manager import AgentSession, cleanup_session
from app.services.agent_runner import run_agent
from app.schemas import AgentConfig

logger = logging.getLogger(__name__)
router = APIRouter()


@router.websocket("/ws/agent")
async def agent_websocket(websocket: WebSocket):
    """
    WebSocket endpoint for agent recording session.

        Message flow:
        client -> server: { type: "start", data: { task } }
            (LLM 配置由服务端 .env 提供，前端仅发送 task)
        client -> server: { type: "stop" }
        client -> server: { type: "pause" }
        client -> server: { type: "resume" }
        client -> server: { type: "help_response", data: { response } }

        server -> client: { type: "step", data: { stepNum, screenshot, ... } }
        server -> client: { type: "done", data: { duration, tokens, ... } }
        server -> client: { type: "error", data: { message } }
        server -> client: { type: "asking_help", data: { query } }
    """
    await websocket.accept()
    logger.info("WebSocket connection accepted")

    session = AgentSession(websocket)
    agent_task: asyncio.Task | None = None

    try:
        while True:
            raw = await websocket.receive_text()
            msg = json.loads(raw)
            msg_type = msg.get("type")
            msg_data = msg.get("data", {})

            if msg_type == "start":
                # 若已有运行中的任务，先取消并清理，避免重复 start 拉起多个浏览器/孤儿任务
                if agent_task is not None and not agent_task.done():
                    logger.warning("Agent already running, cancelling previous task before restart")
                    agent_task.cancel()
                    try:
                        await agent_task
                    except (asyncio.CancelledError, Exception):
                        pass
                    await cleanup_session(session)
                config = AgentConfig(**msg_data)
                agent_task = asyncio.create_task(run_agent(session, config))

            elif msg_type == "stop":
                if session.agent:
                    session.agent.state.stopped = True
                    logger.info("Agent stop requested")

            elif msg_type == "pause":
                if session.agent:
                    session.agent.pause()
                    logger.info("Agent paused")

            elif msg_type == "resume":
                if session.agent:
                    session.agent.resume()
                    logger.info("Agent resumed")

            elif msg_type == "help_response":
                session.respond_help(msg_data.get("response", ""))
                logger.info("User help response received")

    except WebSocketDisconnect:
        logger.info("WebSocket disconnected")
    except Exception as e:
        logger.error(f"WebSocket error: {e}", exc_info=True)
    finally:
        if agent_task and not agent_task.done():
            agent_task.cancel()
            try:
                await agent_task
            except asyncio.CancelledError:
                pass
        await cleanup_session(session)
        logger.info("WebSocket session closed")