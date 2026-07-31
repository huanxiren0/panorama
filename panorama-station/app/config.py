# app/config.py
"""Application settings for Browser Use Recorder."""

from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Pydantic settings loaded from environment variables and .env file."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Application
    app_name: str = "Browser Use Recorder API"
    app_version: str = "1.0.0"
    log_level: str = "INFO"
    cors_origins: List[str] = ["*"]

    # LLM Provider API Keys & Endpoints
    # pydantic-settings maps OPENAI_API_KEY in .env to openai_api_key (case-insensitive)
    openai_api_key: str = ""
    openai_base_url: str = ""
    anthropic_api_key: str = ""
    google_api_key: str = ""
    aws_region: str = "us-east-1"
    ollama_endpoint: str = "http://localhost:11434"

    # LLM 默认配置（前端不再传这些参数）
    llm_provider: str = "openai"
    llm_model: str = "gpt-4o"
    llm_temperature: float = 0.6
    use_vision: bool = True
    max_steps: int = 100
    headless: bool = True
    user_data_dir: str = ""

    # 代理/thinking 兼容开关：部分 litellm 代理（如 kimi-k2.7）强制开启
    # extended thinking，会在请求中注入 tool_choice，但 browser-use 以 raw 模式
    # 调用时不带 tools，导致 "tool calling without tools" 的 400。
    # 开启后会给每个请求附加一个占位 tools 并把 tool_choice 设为 {"type":"none"}，
    # 让模型仍以纯文本返回 JSON（raw 模式由 browser-use 解析）。
    llm_proxy_thinking_workaround: bool = True

    # 输出 token 上限。kimi-k2.7 等开启 extended thinking 的模型，推理 token 会占用
    # 输出预算；默认 4096 太小，推理一多就会把 content 挤空并触发 finish_reason=length
    # 导致 browser-use 解析失败（"Failed to parse model output"）。这里调大以留出推理空间。
    llm_max_tokens: int = 8192

    # Browser
    browser_path: str = ""


settings = Settings()
