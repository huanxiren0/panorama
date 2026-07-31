# app/schemas.py
from pydantic import BaseModel
from typing import Optional


class AgentConfig(BaseModel):
    """Agent execution configuration from frontend.
    LLM config is server-side only via .env; frontend only sends the task.
    """
    task: str


class OptimizeRequest(BaseModel):
    """Prompt optimization request.
    LLM config is server-side only via .env; frontend only sends the prompt.
    """
    prompt: str


class OptimizeResponse(BaseModel):
    """Prompt optimization response."""
    optimizedPrompt: str


class WSMessage(BaseModel):
    """WebSocket message."""
    type: str
    data: Optional[dict] = None